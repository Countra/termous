import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { TermousApiError } from '#shared/api'
import { CodingAgentPendingOperation, submitCodingAgentCommand } from './operation'

const command = { source_id: 'source', generation: 'one', operation_id: 'request-one', input: { text: 'hello' } }
test('回执丢失后按原身份查询，成功时不重复提交', async () => {
  const api = { command: vi.fn().mockRejectedValue(new Error('network')), operation: vi.fn().mockResolvedValue({ id: command.operation_id, state: 'completed' }) }
  const result = await submitCodingAgentCommand(api as unknown as CodingAgentGateway, 'send', 'thread', command)
  expect(result.operation.state).toBe('completed')
  expect(api.command).toHaveBeenCalledTimes(1)
  expect(api.operation).toHaveBeenCalledWith(command, command.operation_id)
})
test('未确认结果保留原操作身份，不转成下一轮或队列', async () => {
  const api = { command: vi.fn().mockRejectedValue(new Error('network')), operation: vi.fn().mockRejectedValue(new Error('offline')) }
  await expect(submitCodingAgentCommand(api as unknown as CodingAgentGateway, 'steer', 'thread', command)).rejects.toMatchObject({ operation: { id: 'request-one', state: 'uncertain' } })
  expect(api.command).toHaveBeenCalledTimes(1)
})
test('明确拒绝不包装为成功或待确认', async () => {
  const error = new TermousApiError('invalid', 'CODING_AGENT_CONFLICT', 409)
  const api = { command: vi.fn().mockRejectedValue(error), operation: vi.fn() }
  await expect(submitCodingAgentCommand(api as unknown as CodingAgentGateway, 'send', 'thread', command)).rejects.toBe(error)
  expect(api.operation).not.toHaveBeenCalled()
})
test('重复请求返回 submitted 时不能清空草稿', async () => {
  const api = { command: vi.fn().mockResolvedValue({ operation: { id: 'request-one', state: 'submitted' } }), operation: vi.fn() }
  await expect(submitCodingAgentCommand(api as unknown as CodingAgentGateway, 'send', 'thread', command)).rejects.toBeInstanceOf(CodingAgentPendingOperation)
})
