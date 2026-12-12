import type { Session } from './types.ts'

// 平台扩展沿用各自的快照字段，界面统一读取型号与网络，也兼容不包含它们的旧快照。
export function sessionInventoryDetails(session: Pick<Session, 'linux_system_info' | 'windows_system_info'>) {
  const details = session.linux_system_info ?? session.windows_system_info
  return { cpuModel: details?.cpu_model, network: details?.network }
}

// 旧版 Core 没有观测修订号。请求防护和页面错误提示共用同一份状态签名。
export function sessionInventorySignature(session: Partial<Session> | null) {
  if (session?.observation_revision !== undefined) return String(session.observation_revision)
  return [
    session?.inventory_status ?? 'idle',
    session?.inventory_message ?? '',
    session?.system_info?.collected_at ?? '',
    session?.linux_system_info?.collected_at ?? '',
    session?.windows_system_info?.collected_at ?? '',
    session?.ssh_runtime?.status ?? '',
    session?.ssh_runtime?.platform ?? '',
  ].join('\u0000')
}

// 采集开始、失败时省略的旧结果需要清除，不能沿用对象合并前的字段。
function observationOf(session: Partial<Session>) {
  return {
    observation_revision: session.observation_revision,
    ssh_runtime: session.ssh_runtime,
    inventory_status: session.inventory_status,
    inventory_message: session.inventory_message,
    system_info: session.system_info,
    linux_system_info: session.linux_system_info,
    windows_system_info: session.windows_system_info,
  }
}

function staleObservation(current: Session, next: Partial<Session>) {
  return current.observation_revision !== undefined &&
    (next.observation_revision === undefined || next.observation_revision < current.observation_revision)
}

function restoresEndedSession(current: Session, next: Partial<Session>) {
  return (current.status === 'disconnected' || current.status === 'failed') &&
    next.status !== undefined && next.status !== 'disconnected' && next.status !== 'failed'
}

export function mergeSessionSnapshot(current: Session | undefined, next: Session): Session {
  if (!current || current.id !== next.id || current.started_at !== next.started_at) return next
  if (restoresEndedSession(current, next)) return current
  if (!staleObservation(current, next)) return next
  return { ...next, ...observationOf(current) }
}

export function mergeTerminalState(current: Session, patch: Partial<Session>): Session {
  if ((patch.id && patch.id !== current.id) || (patch.started_at && patch.started_at !== current.started_at)) return current
  if (restoresEndedSession(current, patch)) return current
  const next = { ...current, ...patch }
  if (current.observation_revision !== undefined &&
      (staleObservation(current, patch) || current.observation_revision === patch.observation_revision)) {
    return { ...next, ...observationOf(current) }
  }
  if (patch.observation_revision !== undefined) return { ...next, ...observationOf(patch) }
  return next
}

export function mergeInventoryResponse(current: Session, result: Session): Session {
  if (current.id !== result.id || current.started_at !== result.started_at ||
      current.status !== 'connected' || result.status !== 'connected' || staleObservation(current, result)) return current
  return { ...current, ...observationOf(result) }
}
