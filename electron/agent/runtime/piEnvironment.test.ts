import assert from 'node:assert/strict'
import test from 'node:test'
import { agentRuntimeProtocolVersion } from '#common/contracts'
import type { RuntimeEventInput } from '../contracts/runtimeEvents.ts'
import { runtimeBootstrap, runtimeUserMessage } from '../test-support/runtimeBootstrapTestFixture.ts'
import { withToolDiscovery } from '../test-support/runtimeDiscoveryTestFixture.ts'
import { runtimeToolResponse } from '../test-support/runtimeToolResponseFixture.ts'
import { testAgentSkillBundle } from '../test-support/skillBundleTestFixture.ts'
import { mapMCPTools } from '../tools/mcpClientAdapter.ts'
import { environmentRead } from './commandToolProjection.ts'
import { createPiAgent } from './piAgentAdapter.ts'
import { RuntimeEventWriter } from './runtimeEventWriter.ts'

for (const api of ['chat_completions', 'responses'] as const) test(`${api} 跨 SDK 分段连续十条命令只查一次预设且只创建一次上下文`, async () => {
  const bootstrap = runtimeBootstrap()
  bootstrap.model.snapshot.api_mode = api
  bootstrap.model.snapshot.context_window_tokens = 128000
  bootstrap.messages = [runtimeUserMessage([], { text: '在同一开发环境核对项目' })]
  const events: RuntimeEventInput[] = []
  const skills = testAgentSkillBundle()
  const commitCheckpoint = async () => { throw new Error('短上下文不应压缩') }
  const writer = new RuntimeEventWriter({
    start: { type: 'start', protocol_version: agentRuntimeProtocolVersion, core_base_url: 'http://127.0.0.1:8122',
      ticket: 't'.repeat(48), run_id: bootstrap.run.id, generation: 1, skills },
    runtimeBearer: bootstrap.runtime_bearer, initialSequence: 1, onFailure: error => { throw error },
    core: {
      bootstrap: async () => bootstrap, appendAuditEvents: async () => {},
      appendEvents: async (_start, _bearer, batch) => { events.push(...batch); return batch[batch.length - 1]!.sequence },
      appendSteer: async () => { throw new Error('不应保存追加指令') }, commitCheckpoint,
    },
  })
  const string = { type: 'string' }
  const list = 'termous.commands.presets.list'
  const create = 'termous.commands.contexts.create'
  const send = 'termous.commands.dispatch'
  const preset = { preset_id: 'preset', revision: 4, name: '开发' }
  const calls: Array<{ name: string; args: Record<string, unknown> }> = []
  const mapped = mapMCPTools([
    { name: list, inputSchema: { type: 'object', properties: { session_id: string }, required: ['session_id'] } },
    { name: send, inputSchema: { type: 'object', properties: { command: string, client_request_id: string, context_id: string,
      session_ids: { type: 'array', items: string } }, required: ['session_ids', 'command', 'client_request_id'] } },
    { name: create, inputSchema: { type: 'object', properties: { session_id: string, client_request_id: string, preset_id: string,
      expected_revision: { type: 'integer' } }, required: ['session_id', 'client_request_id'] } },
    { name: 'termous.sessions.get', inputSchema: { type: 'object', properties: { session_id: string } } },
  ], async (tool, args) => {
    calls.push({ name: tool.name, args })
    const structuredContent = tool.name === list ? { items: [preset] }
      : tool.name === create ? { context: { ...preset, context_id: 'private-ctx', session_id: 'ssh' } }
        : tool.name === send ? { task: { id: 'task-' + calls.length, status: 'completed' } }
          : { session: { id: 'ssh', status: 'connected', phase: 'ready' } }
    return { content: [{ type: 'text', text: JSON.stringify(structuredContent) }], structuredContent,
      _meta: tool.name === list ? { 'termous/recent-preset': preset } : undefined }
  })
  let turn = 0
  const references = new Set<string>()
  const agent = createPiAgent({
    bootstrap, events: writer, skills, commitCheckpoint, lookupPreparedCall: async () => undefined,
    mcp: { tools: mapped.tools, originalName: name => mapped.originalNames.get(name) ?? null,
      readOnly: name => name === list || name === 'termous.sessions.get', close: async () => {} },
    fetch: withToolDiscovery(async (_input, init) => {
      turn++
      if (turn === 1) return runtimeToolResponse(api, mapped.tools[0].name, { session_id: 'ssh' }, String(turn))
      if (turn > 11) return runtimeToolResponse(api)
      const body = String(init?.body).split('\\"').join('"')
      const ref = /"environment_ref":"([^"]+)"/u.exec(body)?.[1]
      if (!ref || !body.includes('"recently_succeeded":true')) return runtimeToolResponse(api)
      references.add(ref)
      return runtimeToolResponse(api, mapped.tools[1].name, { command: 'echo ' + turn, environment_ref: ref }, String(turn))
    }, mapped.tools.map(tool => tool.name)),
  })
  try {
    assert.equal(await agent.continue(), 'completed')
    await writer.flush()
    assert.equal(references.size, 1)
    assert.equal(calls.filter(c => c.name === list).length, 1)
    assert.equal(calls.filter(c => c.name === create).length, 1)
    const sent = calls.filter(c => c.name === send)
    assert.equal(sent.length, 10)
    assert.ok(sent.every(c => c.args.context_id === 'private-ctx' && !('environment_ref' in c.args)))
    const history = JSON.stringify(events)
    assert.ok(!history.includes([...references][0]))
    assert.doesNotMatch(history, /private-ctx|termous\/recent-preset/u)
  } finally { agent.close(); await writer.close() }
})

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
