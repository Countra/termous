export const agentRuntimeProtocolVersion = '23' as const

export const agentToolInterruptedCode = 'AGENT_TOOL_INTERRUPTED'
export const agentToolInterruptedText = '该工具调用已被中断，Termous 未自动重放。'

export function isInterruptedAgentToolResult(isError: boolean, content: unknown): boolean {
  if (!isError || !Array.isArray(content) || content.length !== 1) return false
  const block: unknown = content[0]
  // 历史中只保存结果正文。严格匹配 Termous 的恢复占位及 Pi 1.6 的中止占位。
  return block !== null && typeof block === 'object' && 'type' in block && block.type === 'text'
    && 'text' in block && (block.text === agentToolInterruptedText || block.text === 'Operation aborted')
}

export type AgentSkillsBundleState =
  | 'ready'
  | 'missing'
  | 'outdated'
  | 'unavailable'

export interface AgentSkillsBundleStatus {
  status: AgentSkillsBundleState
  fingerprint: string
  skill_count: number
  resource_count: number
  error_category?: string
}

export type AgentRuntimeState = 'offline' | 'ready'

export interface AgentRuntimeWorkerStatus {
  state: 'starting' | 'running' | 'stopping'
  run_id: string
  generation: number
  session_id: string
  error_code?: string
}

export interface AgentRuntimeStatus {
  state: AgentRuntimeState
  capacity?: number
  occupied_slots?: number
  workers?: AgentRuntimeWorkerStatus[]
  error_code?: string
}

export interface AgentRuntimeRunRef {
  run_id: string
  generation: number
}

export interface AgentRuntimeSteerRequest extends AgentRuntimeRunRef {
  message: string
}

export interface AgentQueuedTurnSteerRequest extends AgentRuntimeRunRef {
  queued_turn_id: string
  expected_revision: number
  expected_run_revision: number
}

export interface AgentRuntimeCommandResult {
  accepted: boolean
  status: AgentRuntimeStatus
  error_code?: string
}
