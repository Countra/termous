import assert from 'node:assert/strict'
import test from 'node:test'
import { agentRuntimeProtocolVersion } from '#common/contracts'
import type { RuntimeEventInput } from '../contracts/runtimeEvents.ts'
import { runtimeBootstrap, runtimeUserMessage } from '../test-support/runtimeBootstrapTestFixture.ts'
import { withToolDiscovery } from '../test-support/runtimeDiscoveryTestFixture.ts'
import { testAgentSkillBundle } from '../test-support/skillBundleTestFixture.ts'
import { mapMCPTools } from '../tools/mcpClientAdapter.ts'
import { environmentRead } from './commandToolProjection.ts'
import { createPiAgent } from './piAgentAdapter.ts'
import { RuntimeEventWriter } from './runtimeEventWriter.ts'

test('模拟模型经真实 Agent 工具轮读取环境变量，只有下一次请求带原值', async () => {
  const bootstrap = runtimeBootstrap()
  bootstrap.model.snapshot.api_mode = 'chat_completions'
  bootstrap.model.snapshot.context_window_tokens = 128000
  bootstrap.messages = [runtimeUserMessage([], { text: '检查运行参数' })]
  const events: RuntimeEventInput[] = []
  const skills = testAgentSkillBundle()
  const commitCheckpoint = async () => { throw new Error('短上下文不应压缩') }
  const writer = new RuntimeEventWriter({
    start: { type: 'start', protocol_version: agentRuntimeProtocolVersion,
      core_base_url: 'http://127.0.0.1:8122', ticket: 't'.repeat(48), run_id: bootstrap.run.id, generation: 1, skills },
    runtimeBearer: bootstrap.runtime_bearer, initialSequence: 1,
    onFailure: error => { throw error },
    core: {
      bootstrap: async () => bootstrap, appendAuditEvents: async () => {},
      appendEvents: async (_start, _bearer, batch) => {
        events.push(...batch)
        return batch[batch.length - 1]!.sequence
      },
      appendSteer: async () => { throw new Error('不应保存追加指令') }, commitCheckpoint,
    },
  })
  const string = { type: 'string' }
  const argsRead: Record<string, unknown>[] = []
  const mapped = mapMCPTools([
    { name: 'termous.environments.get', inputSchema: { type: 'object', properties: { id: string }, required: ['id'] },
      annotations: { readOnlyHint: true } },
    { name: environmentRead, inputSchema: { type: 'object', properties: { id: string, client_request_id: string,
      expected_revision: { type: 'integer' }, names: { type: 'array', items: string } },
      required: ['id', 'client_request_id', 'expected_revision'] }, annotations: { readOnlyHint: true } },
  ], async (tool, args) => {
    if (tool.name === environmentRead) argsRead.push(args)
    const structuredContent = tool.name === environmentRead ? { env: { FLAG: 'private-value' } }
      : { item: { id: 'preset', revision: 7, variable_names: ['FLAG'] } }
    return { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent }
  })
  const requests: string[] = []
  const agent = createPiAgent({
    bootstrap, events: writer, skills, commitCheckpoint, lookupPreparedCall: async () => undefined,
    mcp: { tools: mapped.tools, originalName: name => mapped.originalNames.get(name) ?? null,
      readOnly: () => true, close: async () => {} },
    fetch: withToolDiscovery(async (_input, init) => {
      requests.push(String(init?.body))
      const turn = requests.length
      const tool = turn < 4 ? mapped.tools[turn === 2 ? 1 : 0] : undefined
      const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${turn}`, type: 'function',
        function: { name: tool.name, arguments: JSON.stringify(turn === 2 ? { id: 'preset', names: ['FLAG'] } : { id: 'preset' }) } }] }
        : { role: 'assistant', content: '已核对' }
      const chunk = { id: `chat_${turn}`, object: 'chat.completion.chunk', created: 1, model: 'test-model',
        choices: [{ index: 0, delta, finish_reason: tool ? 'tool_calls' : 'stop' }] }
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })
    }, mapped.tools.map(tool => tool.name)),
  })
  try {
    assert.equal(await agent.continue(), 'completed')
    await writer.flush()
    assert.equal(argsRead.length, 1)
    assert.equal(argsRead[0]?.expected_revision, 7)
    assert.match(String(argsRead[0]?.client_request_id), /^agt_[a-f0-9]{48}$/u)
    assert.deepEqual(requests.map(request => request.includes('private-value')), [false, false, true, false])
    assert.doesNotMatch(JSON.stringify(events), /private-value/u)
  } finally {
    agent.close()
    await writer.close()
  }
})
