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
test.each(['NETWORK_ERROR', 'REQUEST_TIMEOUT', 'REQUEST_ABORTED'])('%s 不作为明确拒绝，按原身份确认操作', async code => {
  const api = { command: vi.fn().mockRejectedValue(new TermousApiError('transport', code, 0)), operation: vi.fn().mockResolvedValue({ id: command.operation_id, state: 'completed' }) }
  const result = await submitCodingAgentCommand(api as unknown as CodingAgentGateway, 'send', 'thread', command)
  expect(result.operation.state).toBe('completed')
  expect(api.command).toHaveBeenCalledTimes(1)
  expect(api.operation).toHaveBeenCalledExactlyOnceWith(command, command.operation_id)
})

test('项目创建回执与对账同时不可用时保留原操作，不能再次提交', async () => {
  const api = { command: vi.fn(), operation: vi.fn().mockRejectedValue(new TermousApiError('offline', 'NETWORK_ERROR', 0)) }
  const create = vi.fn().mockRejectedValue(new TermousApiError('timeout', 'REQUEST_TIMEOUT', 0))
  await expect(submitCodingAgentCommand(api as unknown as CodingAgentGateway, 'start', '', command, create)).rejects.toMatchObject({ operation: { id: command.operation_id, source_id: command.source_id, generation: command.generation, action: 'start', state: 'uncertain' } })
  expect(create).toHaveBeenCalledTimes(1)
  expect(api.command).not.toHaveBeenCalled()
  expect(api.operation).toHaveBeenCalledExactlyOnceWith(command, command.operation_id)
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
