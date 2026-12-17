import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentOperation, CodingAgentResult } from '#common/coding-agent'
import { decodeCodingAgentDiagnostic } from '#common/coding-agent'
import { TermousApiError } from '#shared/api'

export class CodingAgentPendingOperation extends Error {
  constructor(readonly operation: CodingAgentOperation) {
    super('CODING_AGENT_UNCERTAIN')
  }
}

export class CodingAgentOperationStore {
  private readonly records = new Map<string, CodingAgentOperation>()
  private readonly listeners = new Set<() => void>()
  private snapshot: CodingAgentOperation[] = []

  list = () => this.snapshot

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  get(id: string) { return this.records.get(id) }

  remember(operation: CodingAgentOperation) {
    this.records.delete(operation.id)
    this.records.set(operation.id, operation)
    if (this.records.size > 20) {
      const oldest = [...this.records.values()].find(receipt => receipt !== operation && ['completed', 'failed'].includes(receipt.state))
      this.records.delete(oldest?.id ?? this.records.keys().next().value!)
    }
    this.snapshot = [...this.records.values()]
    for (const listener of this.listeners) listener()
  }
}

export function matchesCodingAgentOperation(receipt: CodingAgentOperation, expected: Pick<CodingAgentOperation, 'id' | 'source_id' | 'generation' | 'action' | 'session_id'>): boolean {
  return receipt.id === expected.id && receipt.source_id === expected.source_id && receipt.generation === expected.generation && receipt.action === expected.action &&
    (expected.action === 'start' || expected.action === 'fork' || receipt.session_id === expected.session_id)
}

// 请求回执丢失时只查询已保存的操作身份，绝不重发原生变更。
export async function submitCodingAgentCommand(api: CodingAgentGateway, action: CodingAgentAction, session: string, command: CodingAgentCommand, submit = () => api.command(action, session, command)): Promise<CodingAgentResult> {
  const expected = { id: command.operation_id, source_id: command.source_id, generation: command.generation, action, session_id: session || undefined }
  let result: CodingAgentResult
  try {
    result = await submit()
    if (action === 'delete' && !matchesCodingAgentOperation(result.operation, expected)) {
      throw new Error('CODING_AGENT_CONTRACT_INVALID')
    }
  } catch (error) {
    if (error instanceof CodingAgentPendingOperation) throw error
    if (error instanceof TermousApiError && error.code !== 'CODING_AGENT_UNCERTAIN') {
      const rejected = error.status >= 400 && error.status < 500
      const coreFailure = error.code === 'CODING_AGENT_UNAVAILABLE' ||
        (error.code.startsWith('CODING_AGENT_') && decodeCodingAgentDiagnostic(error.details))
      if (rejected || coreFailure) throw error
    }
    let operation: CodingAgentOperation | undefined
    try { operation = await api.operation(command, command.operation_id) }
    catch { /* 本轮无法取得权威回执，保留原操作供后续查询。 */ }
    if (!operation || !matchesCodingAgentOperation(operation, expected)) {
      throw new CodingAgentPendingOperation({ ...expected, state: 'uncertain', created_at: new Date().toISOString() })
    }
    result = { operation }
  }
  // 已收到的终态是权威回执，后续查询失败不能把它改成待确认。
  const { operation } = result
  if (operation.state === 'failed') throw new Error(operation.error || 'CODING_AGENT_ERROR')
  if (operation.state !== 'completed') throw new CodingAgentPendingOperation(operation)
  return result
}
