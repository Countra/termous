import assert from 'node:assert/strict'
import test from 'node:test'
import type { Tool } from '@modelcontextprotocol/client'
import { agentRuntimeProtocolVersion } from '#common/contracts'
import { createPiAgent } from '../runtime/piAgentAdapter.ts'
import { RuntimeEventWriter } from '../runtime/runtimeEventWriter.ts'
import { runtimeBootstrap, runtimeUserMessage } from '../test-support/runtimeBootstrapTestFixture.ts'
import { testAgentSkillBundle } from '../test-support/skillBundleTestFixture.ts'
import { runtimeToolResponse } from '../test-support/runtimeToolResponseFixture.ts'
import { mapMCPTools } from './mcpClientAdapter.ts'

const scrollName = 'termous.desktops.pointer.scroll'
const executeName = 'termous.desktops.execute'
const scrollProperties = {
  x: { type: 'integer', minimum: 0, description: '目标滚动区域横坐标' },
  y: { type: 'integer', minimum: 0, description: '目标滚动区域纵坐标' },
  delta: { type: 'integer', minimum: -1200, maximum: 1200, not: { const: 0 }, description: '120 为一格而非像素；正值向下／右，负值向上／左' },
  horizontal: { type: 'boolean', description: '省略为纵向，true 为横向，不自动点击或改变焦点' },
}

for (const api of ['responses', 'chat_completions'] as const) {
  test(`${api} 的真实受管模型请求保留滚动语义、批次嵌套说明及键盘选择空间`, async () => {
    const bootstrap = runtimeBootstrap()
    bootstrap.model.snapshot.api_mode = api
    bootstrap.model.snapshot.context_window_tokens = 65536
    bootstrap.messages = [runtimeUserMessage([], { text: '查看列表下方的内容。' })]
    bootstrap.session.resource_bindings = [{ kind: 'desktop_profile', desktop_profile_id: 'profile', desktop_profile_name: 'Desktop', host_id: 'host', host_name: 'Host', protocol: 'rdp', bound_at: '2026-11-15T00:00:00Z' }]
    const managed = { attachment_id: { type: 'string' }, grant_id: { type: 'string' }, client_request_id: { type: 'string' }, screenshot_id: { type: 'string' } }
    const definitions: Tool[] = [
      { name: scrollName, description: '向目标区域滚动。其他说明由受管适配提供。', inputSchema: { type: 'object', properties: { ...managed, ...scrollProperties }, required: [...Object.keys(managed), 'x', 'y', 'delta'] } },
      { name: executeName, description: '执行桌面动作。', inputSchema: { type: 'object', properties: { ...managed, actions: { type: 'array', items: { oneOf: [
        { type: 'object', properties: { kind: { type: 'string', const: 'pointer.scroll' }, ...scrollProperties }, required: ['kind', 'x', 'y', 'delta'] },
        { type: 'object', properties: { kind: { type: 'string', const: 'keyboard.key' }, code: { type: 'string' } }, required: ['kind', 'code'] },
      ] } } }, required: ['attachment_id', 'grant_id', 'client_request_id', 'actions'] } },
    ]
    const mapped = mapMCPTools(definitions, async () => { throw new Error('只检查声明，不执行桌面输入') })
    const skills = testAgentSkillBundle()
    const writer = new RuntimeEventWriter({ start: { type: 'start', protocol_version: agentRuntimeProtocolVersion,
      core_base_url: 'http://127.0.0.1:8122', ticket: 't'.repeat(48), run_id: bootstrap.run.id, generation: 1, skills },
      runtimeBearer: bootstrap.runtime_bearer, initialSequence: 0, onFailure: error => { throw error },
      core: { bootstrap: async () => bootstrap, appendAuditEvents: async () => {}, appendEvents: async (_start, _bearer, batch) => batch[batch.length - 1]!.sequence,
        appendSteer: async () => { throw new Error('不追加指令') }, commitCheckpoint: async () => { throw new Error('不应压缩') } },
    })
    let requests = 0
    let requestFailure: unknown
    const agent = createPiAgent({ bootstrap, events: writer, skills, lookupPreparedCall: async () => undefined,
      commitCheckpoint: async () => { throw new Error('不应压缩') },
      mcp: { tools: mapped.tools, originalName: name => mapped.originalNames.get(name) ?? null, close: async () => {} },
      fetch: async (_url, init) => {
        requests++
        try {
          const body = JSON.parse(String(init?.body))
          const tools = (body.tools as Array<Record<string, unknown>>).map(tool => (tool.function ?? tool) as { name: string; description: string; parameters: Record<string, unknown> })
          const get = (name: string) => tools.find(tool => mapped.originalNames.get(tool.name) === name)!
          const scroll = get(scrollName), execute = get(executeName)
          assert.ok(scroll && execute)
          assert.match(scroll.description, /-1200 to 1200/)
          assert.match(scroll.description, /not pixels/)
          assert.match(scroll.description, /Paging keys or scrollbar dragging/)
          assert.doesNotMatch(scroll.description, /pointer\.click/)
          assert.match(execute.description, /pointer.scroll/)
          assert.match(execute.description, /paging keys or scrollbar dragging/)
          assert.ok(!(scroll.parameters.required as string[]).includes('grant_id'))
          assert.deepEqual((scroll.parameters.properties as Record<string, unknown>).delta, scrollProperties.delta)
          const actions = (execute.parameters.properties as Record<string, { items: { oneOf: Array<{ properties: Record<string, unknown> }> } }>).actions
          assert.deepEqual(actions.items.oneOf[0].properties.delta, scrollProperties.delta)
          assert.deepEqual(actions.items.oneOf[0].properties.horizontal, scrollProperties.horizontal)
          assert.ok(actions.items.oneOf.some(variant => (variant.properties.kind as { const: string }).const === 'keyboard.key'))
        } catch (error) {
          // 在测试边界报告断言失败，避免 Provider 将其当成网络故障重试。
          requestFailure = error
        }
        return runtimeToolResponse(api)
      },
    })
    try {
      assert.equal(await agent.continue(), 'completed')
      await writer.flush()
      if (requestFailure) throw requestFailure
      assert.equal(requests, 1)
    } finally { agent.close(); await writer.close() }
  })
}
