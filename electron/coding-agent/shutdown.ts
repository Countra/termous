import type { AppConfig, CodingAgentExitActivity } from '#common/contracts'
import { decodeCodingAgentSnapshot, type CodingAgentScope, type CodingAgentSnapshot } from '#common/coding-agent'

export interface CodingAgentShutdownIntent { release(): Promise<void>; renew(): Promise<void> }

interface ShutdownActivity {
  scope: CodingAgentScope
  active: Map<string, string | undefined>
  pending: Set<string>
}

class ShutdownRequestError extends Error {
  readonly status: number

  constructor(status: number) {
    super('CODING_AGENT_SHUTDOWN_PREPARATION_FAILED')
    this.status = status
  }
}

function activityFrom(snapshot: CodingAgentSnapshot): ShutdownActivity {
  const active: ShutdownActivity['active'] = new Map()
  for (const session of snapshot.sessions) {
    const running = session.status === 'inProgress' || session.status === 'active'
    const goal = snapshot.connection.state === 'connected' && session.loaded && session.goal?.value?.status === 'active'
    if (running || session.compacting || goal) {
      active.set(session.id, running && !goal ? session.turn_id : undefined)
    }
  }
  return {
    scope: { source_id: snapshot.connection.source_id, generation: snapshot.connection.generation },
    active,
    pending: new Set(snapshot.interactions.map(({ id }) => id)),
  }
}

function sameScope(left: CodingAgentScope, right: CodingAgentScope) {
  return left.source_id === right.source_id && left.generation === right.generation
}

function hasNewActivity(shown: ShutdownActivity, current: ShutdownActivity) {
  if (!sameScope(shown.scope, current.scope)) return current.active.size > 0 || current.pending.size > 0
  for (const [id, turn] of current.active) {
    const shownTurn = shown.active.get(id)
    if (!shown.active.has(id) || (shownTurn && turn && shownTurn !== turn)) return true
  }
  for (const id of current.pending) {
    if (!shown.pending.has(id)) return true
  }
  return false
}

async function shutdownRequest(config: AppConfig, method: 'GET' | 'POST' | 'DELETE', scope?: CodingAgentScope) {
  const endpoint = method === 'GET' ? '/api/v1/coding-agent' : '/api/v1/coding-agent/shutdown-intent'
  const response = await fetch(new URL(endpoint, config.apiBaseUrl), {
    method,
    headers: { 'X-Termous-Token': config.apiToken ?? '', 'Content-Type': 'application/json' },
    body: scope ? JSON.stringify(scope) : undefined,
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new ShutdownRequestError(response.status)
  return response
}

async function readActivity(config: AppConfig) {
  return activityFrom(decodeCodingAgentSnapshot(await (await shutdownRequest(config, 'GET')).json()))
}

function counts(activity: ShutdownActivity): CodingAgentExitActivity {
  return { active: activity.active.size, pending: activity.pending.size }
}

export async function readCodingAgentExitActivity(config: AppConfig) {
  return counts(await readActivity(config))
}

export async function prepareCodingAgentShutdown(config: AppConfig, options: {
  confirmWhenIdle: boolean
  confirm(activity: CodingAgentExitActivity, changed: boolean): Promise<boolean>
}): Promise<CodingAgentShutdownIntent | null> {
  const release = async () => { await shutdownRequest(config, 'DELETE') }
  let observed = await readActivity(config)
  let shown: ShutdownActivity | undefined

  while (true) {
    const changed = shown ? hasNewActivity(shown, observed) : false
    const needsConfirmation = changed || (!shown && (options.confirmWhenIdle || observed.active.size > 0 || observed.pending.size > 0))
    shown = observed
    if (needsConfirmation) {
      if (!await options.confirm(counts(observed), changed)) return null
      // 对话框可能停留很久，先更新连接范围，再暂停新的 Coding Agent 操作。
      observed = await readActivity(config)
      if (hasNewActivity(shown, observed)) continue
    }

    const scope = observed.scope
    const renew = async () => { await shutdownRequest(config, 'POST', scope) }
    let armed = false
    try {
      await renew()
      armed = true
      // 覆盖重新读取与登记退出意图之间已被 Core 受理的操作。
      observed = await readActivity(config)
      if (!sameScope(scope, observed.scope)) throw new Error('CODING_AGENT_SHUTDOWN_SCOPE_CHANGED')
    } catch (error) {
      if (!armed && error instanceof ShutdownRequestError && error.status < 500) throw error
      // 即使登记的响应丢失，也要尽快恢复服务的可操作状态。
      try {
        await release()
      } catch (releaseError) {
        throw Object.assign(new Error('CODING_AGENT_SHUTDOWN_INTENT_RELEASE_FAILED'), { cause: error, releaseError })
      }
      throw error
    }
    if (!hasNewActivity(shown, observed)) return { renew, release }
    await release()
  }
}
