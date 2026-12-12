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

export interface ObservabilityGateway {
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
  terminateSessionProcess(
    sessionId: string,
    pid: number,
    signal?: RemoteProcessTerminateSignal,
    options?: ObservabilityRequestOptions,
  ): Promise<RemoteProcessTerminateResult>
}

export interface ObservabilitySessionContext {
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
