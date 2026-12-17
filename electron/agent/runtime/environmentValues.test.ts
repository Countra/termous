import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import { externalToolSource, type ToolSource } from '../contracts/toolSources.ts'
import { encodeMCPToolName } from '../contracts/toolNameCodec.ts'
import { mapMCPTools } from '../tools/mcpClientAdapter.ts'
import { compactionTestAssistant, compactionTestHistory, createCompactionTestHarness } from '../test-support/runtimeCompactionTestFixture.ts'
import { environmentHistory, environmentRead } from './commandToolProjection.ts'
import { RuntimeEnvironmentValues } from './environmentValues.ts'

function readTool(response: Record<string, unknown>, source?: ToolSource) {
  return mapMCPTools([{ name: environmentRead, inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }],
    async () => ({ content: [{ type: 'text', text: JSON.stringify(response) }], structuredContent: response }), source).tools[0]!
}

test('变量原值只投影到紧接的一次模型请求，不修改原始消息和历史', async () => {
  const values = new RuntimeEnvironmentValues()
  const raw = { env: { Flag: 'private-value' }, path_entries: ['/private-path'] }
  const tool = values.bind(readTool(raw))
  const args = { names: ['FLAG'], include_path_entries: true }
  const result = await tool.execute('call', args)
  assert.doesNotMatch(JSON.stringify(result), /private-/u)
  const history: AgentMessage[] = [{ role: 'toolResult', toolCallId: 'call', toolName: tool.name,
    timestamp: 1, isError: false, ...result }]
  assert.ok(values.retains(history[0]!))
  assert.throws(() => values.project([]), /AGENT_ENVIRONMENT_RESULT_MISSING/u)
  const estimated = values.project(history)
  const sent = values.project(history)
  assert.deepEqual(estimated, sent)
  assert.match(JSON.stringify(sent), /private-value/u)
  assert.match(JSON.stringify(sent), /private-path/u)
  assert.ok(values.consume())
  assert.equal(values.project(history), history)
  assert.doesNotMatch(JSON.stringify(history), /private-/u)
  assert.equal(values.consume(), false)
  await assert.rejects(tool.execute('call', args), /AGENT_ENVIRONMENT_CALL_REUSED/u)
})

test('读值后发生上下文压缩时保留完整工具组，摘要和检查点均不携带变量值', async () => {
  const values = new RuntimeEnvironmentValues()
  const tool = values.bind(readTool({ env: { FLAG: 'private-value' } }))
  const args = { names: ['FLAG'] }
  const result = await tool.execute('call', args)
  const history: AgentMessage[] = [...compactionTestHistory(),
    { ...compactionTestAssistant('', 7000), stopReason: 'toolUse',
      content: [{ type: 'toolCall', name: tool.name, id: 'call', arguments: args }] },
    { role: 'toolResult', toolCallId: 'call', toolName: tool.name, timestamp: 1, isError: false, ...result }]
  const harness = createCompactionTestHarness({
    projectRequest: messages => values.project(messages),
    retainMessage: message => values.retains(message),
  })
  const request = await harness.controller.transformContext(history)
  harness.controller.beforeProviderRequest()
  assert.equal(harness.commits.length, 1)
  assert.ok(harness.requests.length)
  assert.doesNotMatch(JSON.stringify([harness.commits, harness.requests]), /private-value/u)
  assert.ok(request.some(message => message.role === 'assistant'
    && message.content.some(part => part.type === 'toolCall' && part.id === 'call')))
  assert.match(JSON.stringify(request), /private-value/u)
  assert.ok(values.consume())
  assert.doesNotMatch(JSON.stringify(harness.controller.rebase(history)), /private-value/u)
})

test('读取失败、额外变量及未经请求的路径不进入模型或错误消息', async () => {
  for (const item of [{ error: { code: 'DENIED', detail: 'private-value' } }, { env: { EXTRA: 'private-value' } },
    { env: { Flag: 'private-value', FLAG: 'private-value' } },
    { env: { FLAG: 'private-value' }, path_entries: ['private-path'] }]) {
    const values = new RuntimeEnvironmentValues()
    const tool = values.bind(readTool(item))
    const result = await tool.execute('call', { names: ['FLAG'] })
    assert.doesNotMatch(JSON.stringify(result), /private-/u)
    assert.equal(values.consume(), false)
  }
  const external = readTool({}, externalToolSource('other'))
  assert.equal(new RuntimeEnvironmentValues().bind(external), external)
})

test('单独读取附加路径时区分空列表和缺少回执', async () => {
  const values = new RuntimeEnvironmentValues()
  const args = { include_path_entries: true }
  const missing = await values.bind(readTool({ env: {} })).execute('missing', args)
  assert.match(JSON.stringify(missing), /AGENT_ENVIRONMENT_READ_FAILED/u)
  assert.equal(values.consume(), false)
  const empty = await values.bind(readTool({ env: {}, path_entries: [] })).execute('empty', args)
  assert.match(JSON.stringify(empty), /succeeded/u)
  assert.equal(values.consume(), true)
})

test('压缩前移除写入参数和失败正文，保留原请求给实际执行器', () => {
  const name = encodeMCPToolName('termous.environments.templates.update')
  const message: AgentMessage = { ...compactionTestAssistant('', 1), content: [{ type: 'toolCall',
    id: 'call', name, arguments: { id: 'template', env_set: { Flag: 'private-value' }, path_entries: ['/private-path'] },
    argumentsError: 'invalid private-value' }] }
  const failure: AgentMessage = { role: 'toolResult', toolCallId: 'call', toolName: name, timestamp: 1, isError: true,
    content: [{ type: 'text', text: 'failed private-value' }], details: { message: 'private-value' } }
  const safe = [message, failure].map(environmentHistory)
  assert.doesNotMatch(JSON.stringify(safe), /private-/u)
  assert.match(JSON.stringify(safe), /Flag/u)
  assert.match(JSON.stringify(message), /private-value/u)
})
