import { ObservationRequest_Action as Action, type ObservationRequest } from '@termous/remote-protocol/observation'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import type { MonitorControl, MonitorListener, MonitorSubscription, RemoteProcessDetail, RemoteProcessListResult } from '#entities/observability'
import type { Session } from '#entities/session'
import type { ObservabilityReader } from '#features/observability'

export const observationCapability = 'ssh-observation-v1'
export type ObservationSession = Pick<Session, 'id' | 'kind' | 'status' | 'started_at' | 'ssh_runtime' | 'inventory_status' |
  'linux_system_info' | 'windows_system_info' | 'system_info' | 'observation_revision'>
type Message = Parameters<MonitorListener['message']>[0] & { subscription_id: string; revision: number; sequence: number }
type Query = Pick<Partial<ObservationRequest>, 'refresh' | 'action'> & {
  processes?: { text?: string; pid?: number; port?: number; limit?: number; sort?: string }
  monitor?: { subscriptionId: string; paused?: boolean; intervalSeconds?: number; revision?: bigint }
}

async function read<T>(client: RemoteClient, sessionId: string, target: string, query: Query, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const { result } = await client.request({ operation: { case: 'observation', value: { sessionId, target, ...query } } })
  signal?.throwIfAborted()
  if (result.case !== 'observation' || !result.value.target || target && target !== result.value.target) throw new RemoteError('remote_resource_changed')
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(result.value.data))
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new RemoteError('remote_invalid')
  return { data: data as T, target: result.value.target }
}

function validateSession(data: ObservationSession, id: string) {
  const runtime = data.ssh_runtime
  if (data.id !== id || data.kind !== 'ssh' || data.status !== 'connected' || !runtime) throw new RemoteError('remote_invalid')
  const process = runtime.observability?.process
  if (process && (!Array.isArray(process.sort_options) || !process.sort_options.includes(process.default_sort))) throw new RemoteError('remote_invalid')
  return runtime
}

export async function describeObservation(client: RemoteClient, id: string, signal: AbortSignal) {
  const view = await read<ObservationSession>(client, id, '', { action: Action.DESCRIBE }, signal)
  const runtime = validateSession(view.data, id)
  // 描述仅携带被控端的采集状态，控制端仍需单独读取系统信息。
  if (runtime.tools?.inventory) view.data.inventory_status = 'idle'
  return view
}

export function observationReader(client: RemoteClient, id: string, target: string, invalidate: () => void, failure: (error: unknown) => string) {
  const desired: MonitorControl = { paused: false, interval_seconds: 5 }
  function checkAccess(error: unknown) {
    if (error instanceof RemoteError && ['remote_resource_changed', 'remote_resource_forbidden', 'remote_session_identity_changed',
      'remote_policy_changed', 'remote_host_disabled', 'remote_lease_expired', 'remote_permission_expired', 'remote_access_denied',
      'session_not_found', 'remote_observation_unsupported'].includes(error.code)) invalidate()
  }
  async function call<T>(query: Query, signal?: AbortSignal) {
    try { return (await read<T>(client, id, target, query, signal)).data }
    catch (error) {
      if (!signal?.aborted) checkAccess(error)
      throw error
    }
  }
  const reader: ObservabilityReader = {
    async sessionProcesses(_, query, options) {
      try {
        const { query: text, ...params } = query ?? {}
        const list = await call<RemoteProcessListResult>({ action: Action.PROCESS_LIST, processes: { text, ...params } }, options?.signal)
        if (!Array.isArray(list.items)) throw new RemoteError('remote_invalid')
        return list
      } catch (error) { throw Object.assign(new Error(failure(error)), { cause: error }) }
    },
    async sessionProcessDetail(_, pid, options) {
      try {
        const detail = await call<RemoteProcessDetail>({ action: Action.PROCESS_DETAIL, processes: { pid } }, options?.signal)
        if (detail.summary?.pid !== pid) throw new RemoteError('remote_process_unavailable')
        return detail
      } catch (error) { throw Object.assign(new Error(failure(error)), { cause: error }) }
    },
    subscribeMonitor(_, listener) {
      return subscribe(client, id, target, desired, listener, checkAccess, failure)
    },
  }
  async function inventory(refresh: boolean, signal: AbortSignal) {
    const session = await call<ObservationSession>({ action: Action.INVENTORY, refresh }, signal)
    validateSession(session, id)
    return session
  }
  return { reader, inventory }
}

// 只让一个读取在途，变化提示和界面操作合并到下一次读取。重订阅保留用户的控制意图。
function subscribe(client: RemoteClient, id: string, target: string, desired: MonitorControl, listener: MonitorListener,
  checkAccess: (e: unknown) => void, failure: (e: unknown) => string): MonitorSubscription {
  const subscriptionId = crypto.randomUUID()
  let closed = false, running = false, dirty = false, opened = false
  let revision = 1, applied = 0, sequence = -1
  let timer: ReturnType<typeof setTimeout> | undefined
  const off = client.onEvent(event => {
    if (event.value.case !== 'observationChanged') return
    const hint = event.value.value
    if (hint.sessionId === id && hint.subscriptionId === subscriptionId && Number(hint.revision) > sequence) void pump()
  })
  function release() {
    void read(client, id, target, { action: Action.MONITOR_UNSUBSCRIBE, monitor: { subscriptionId } }).catch(() => {
      // 失联时被控端按租约或闲置期限释放，仅允许释放本次订阅。
    })
  }
  function close() {
    if (closed) return
    closed = true
    off()
    clearTimeout(timer)
    if (opened) release()
  }
  async function pump() {
    if (closed) return
    if (running) { dirty = true; return }
    running = true
    clearTimeout(timer)
    try {
      do {
        dirty = false
        const next = revision
        const action = !opened ? Action.MONITOR_SUBSCRIBE : applied !== next ? Action.MONITOR_CONFIGURE : Action.MONITOR_READ
        const monitor = action === Action.MONITOR_READ ? { subscriptionId } :
          { subscriptionId, revision: BigInt(next), paused: desired.paused, intervalSeconds: desired.interval_seconds }
        const { data: message } = await read<Message>(client, id, target, { action, monitor })
        if (closed) { if (!opened) release(); return }
        if (message.subscription_id !== subscriptionId || !message.control || message.revision !== next) throw new RemoteError('remote_invalid')
        if (!opened) { opened = true; listener.open() }
        applied = next
        if (next !== revision) continue
        sequence = message.sequence
        if (message.type === 'error') message.message = failure(new RemoteError(message.code ?? 'remote_monitor_failed'))
        listener.message(message)
      } while (dirty && !closed)
      if (!closed) timer = setTimeout(() => void pump(), desired.paused ? 60000 : desired.interval_seconds * 2000 + 8000)
    } catch (error) {
      if (closed) return
      close()
      checkAccess(error)
      listener.close()
    } finally { running = false }
  }
  void pump()
  return { close, send(command) {
    if (closed) return
    if (command.type === 'configure') desired.interval_seconds = command.interval_seconds
    else desired.paused = command.type === 'pause'
    revision++
    void pump()
  } }
}
