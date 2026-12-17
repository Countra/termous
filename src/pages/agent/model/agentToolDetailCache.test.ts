import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentMessagePart } from '#entities/agent'
import { AgentToolDetailCache } from './agentToolDetailCache.ts'

test('命令详情仅从可信任务的实际目标提取环境，忽略审批、外部同名及旧版结果', () => {
  const cache = new AgentToolDetailCache()
  const targets = [
    { session_id: 'one', session_name: '开发', environment: { name: '项目', revision: 3, env: { FLAG: 'private' } } },
    { session_id: 'two', environment: { cwd: '/app', context_id: 'private' } },
  ]
  function result(name: string, data: unknown): Extract<AgentMessagePart, { kind: 'tool_result' }> {
    return { id: 'part', message_id: 'msg', sequence: 1, revision: 1, created_at: '', updated_at: '', kind: 'tool_result',
      tool_result: { tool_call_id: 'call', tool_name: name, is_error: false, content: [{ type: 'text', text: JSON.stringify(data) }] } }
  }
  const command = 'termous.commands.dispatch'
  const part = result(command, { task: { targets } })
  const items = cache.commandEnvironments(part)
  assert.equal(items, cache.commandEnvironments(part))
  assert.deepEqual(items?.map(({ session, environment }) => [session, environment.revision, environment.cwd]),
    [['开发', 3, undefined], ['two', undefined, '/app']])
  assert.doesNotMatch(JSON.stringify(items), /private/u)
  assert.equal(cache.commandEnvironments(result(command, { approval: { targets } })), undefined)
  assert.equal(cache.commandEnvironments(result('external::' + command, { task: { targets } })), undefined)
  assert.equal(cache.commandEnvironments(result(command, { task: { targets: [{ session_id: 'ssh' }] } })), undefined)
})

test('流式更新复用已完成工具详情，结果变化后重新脱敏且不保留旧正文', () => {
  let reads = 0
  const call: Extract<AgentMessagePart, { kind: 'tool_call' }> = {
    id: 'call', message_id: 'message', sequence: 1, revision: 1, created_at: '', updated_at: '',
    kind: 'tool_call', tool_call: { tool_call_id: 'tool', tool_name: 'observe',
      arguments: { get query() { reads++; return 'observe' }, password: 'private' } },
  }
  const result: Extract<AgentMessagePart, { kind: 'tool_result' }> = {
    ...call, id: 'result', sequence: 2, kind: 'tool_result', response_failure: undefined,
    tool_result: { tool_call_id: 'tool', tool_name: 'observe', content: [{ type: 'text', text: 'first' }], is_error: false },
  }
  const cache = new AgentToolDetailCache()
  const first = cache.detail(call, result)
  for (let index = 0; index < 1000; index++) assert.equal(cache.detail(call, result), first)
  assert.equal(reads, 1)
  assert.ok(!first.includes('private'))
  const updated = { ...result, revision: 2, tool_result: { ...result.tool_result, content: [{ type: 'text', text: 'second' }] } }
  const next = cache.detail(call, updated)
  assert.equal(reads, 2)
  assert.ok(next.includes('second'))
  assert.ok(!next.includes('first'))
  assert.ok(cache.detail(undefined, updated).includes('second'))
})
