import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentOperation, CodingAgentResult } from '#common/coding-agent'
import { TermousApiError } from '#shared/api'

export class CodingAgentPendingOperation extends Error {
  constructor(readonly operation: CodingAgentOperation) {
    super('CODING_AGENT_UNCERTAIN')
  }
}

// 请求回执丢失时只查询已保存的操作身份，绝不重发原生变更。
export async function submitCodingAgentCommand(api: CodingAgentGateway, action: CodingAgentAction, session: string, command: CodingAgentCommand, submit = () => api.command(action, session, command)): Promise<CodingAgentResult> {
  try {
    const result = await submit()
    if (result.operation.state === 'submitted' || result.operation.state === 'uncertain') throw new CodingAgentPendingOperation(result.operation)
    if (result.operation.state === 'failed') throw new Error(result.operation.error || 'CODING_AGENT_ERROR')
    return result
  } catch (error) {
    if (error instanceof CodingAgentPendingOperation) throw error
    if (error instanceof TermousApiError && error.status >= 400 && error.status < 500 && error.code !== 'CODING_AGENT_UNCERTAIN') throw error
    let operation: CodingAgentOperation
    try { operation = await api.operation(command, command.operation_id) } catch {
      throw new CodingAgentPendingOperation({ source_id: command.source_id, generation: command.generation, id: command.operation_id, session_id: session, action, state: 'uncertain', created_at: new Date().toISOString() })
    }
    if (operation.state === 'failed') throw error
    if (operation.state !== 'completed') throw new CodingAgentPendingOperation(operation)
    // 操作成功是权威事实；后续展示读取失败不能把已发送消息再次变成待发草稿。
    return { operation }
  }
}
