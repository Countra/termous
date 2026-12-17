import type {
  MonitorListener,
  MonitorSubscription,
  RemoteProcessDetail,
  RemoteProcessListResult,
  RemoteProcessQuery,
  RemoteProcessTerminateResult,
  RemoteProcessTerminateSignal,
} from '#entities/observability'
import type { Session } from '#entities/session'

interface ObservabilityRequestOptions {
  signal?: AbortSignal
}

export interface ObservabilityReader extends Partial<ProcessActions> {
  subscribeMonitor(sessionId: string, listener: MonitorListener): MonitorSubscription
  sessionProcesses(
    sessionId: string,
    query?: RemoteProcessQuery,
    options?: ObservabilityRequestOptions,
  ): Promise<RemoteProcessListResult>
  sessionProcessDetail(
    sessionId: string,
    pid: number,
    options?: ObservabilityRequestOptions,
  ): Promise<RemoteProcessDetail>
}

export type ObservabilityGateway = ObservabilityReader & ProcessActions

interface ProcessActions {
  terminateSessionProcess(
    sessionId: string,
    pid: number,
    signal?: RemoteProcessTerminateSignal,
    options?: ObservabilityRequestOptions,
  ): Promise<RemoteProcessTerminateResult>
}

export interface ObservabilitySessionContext {
  started_at?: Session['started_at']
  ssh_runtime?: Session['ssh_runtime']
  system_info?: Session['system_info']
  windows_system_info?: Session['windows_system_info']
  id: string
  kind: 'ssh' | 'local'
  status: string
  inventory_status?: string
  inventory_message?: string
  linux_system_info?: {
    cpu_cores?: number
    cpu_frequency_mhz?: number
  }
}

// 同一 ID 在 Core 重启或会话重建后可能对应新的实例，观测数据和操作回调不能跨实例复用。
export function observationSessionKey(session: ObservabilitySessionContext) {
  return `${session.id}\u0000${session.started_at ?? ''}`
}
