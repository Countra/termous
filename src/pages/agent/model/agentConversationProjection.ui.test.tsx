import { describe, expect, it } from 'vitest'
import { agentToolImageReference } from '#common/contracts'
import type { AgentConversationPage, AgentMessagePart, AgentRequestUsage } from '#entities/agent'
import { AgentConversationReader } from '#features/agent-runtime'
import { agentMessageFixture, agentRunFixture, agentTextPartFixture } from '../../../features/agent-runtime/model/agentRuntimeTestFixtures.ts'
import { projectConversationMessages } from './agentConversationProjection.ts'
import { projectAgentMessages } from './agentWorkspaceProjection.ts'

const run = agentRunFixture({ status: 'completed', revision: 2, usage: { input_tokens: 100, output_tokens: 20,
  cache_read_tokens: 0, cache_write_tokens: 0, reasoning_tokens: 0, total_tokens: 120, estimated: false } })
const final = agentTextPartFixture({ id: 'final', sequence: 3, text: '最终回答' })
function page(parts: AgentMessagePart[], process = false): AgentConversationPage {
  return { items: [{ message: agentMessageFixture({ status: 'completed', parts }), content: {
    version: 1, scope: process ? 'process' : 'final_answer', run_id: run.id, generation: run.generation,
    run_revision: run.revision, response_id: 'response', stop_reason: 'stop', has_process: true,
  } }], has_older: false, has_newer: false }
}
function usage(request_index: number): AgentRequestUsage {
  return { request_index, purpose: 'response', tool_count: 0, schema_bytes: 0, schema_tokens_estimate: 0,
    images: [], usage: run.usage, duration_ms: 10, outcome: 'completed' }
}
const project = (reader: AgentConversationReader, current = run, raw = [] as ReturnType<typeof agentMessageFixture>[]) =>
  projectConversationMessages(reader, run.session_id, raw, { [current.id]: current }, messages => projectAgentMessages(messages, current, []))[0]!

describe('会话最终回答与独立过程投影', () => {
  it('过程未读取时仍保留最终正文引用的图片来源', async () => {
    const value = page([final])
    const image = { reference: agentToolImageReference('capture', 1)!, session_id: run.session_id,
      message_id: run.assistant_message_id, part_id: 'result', content_index: 1, revision: 1, mime_type: 'image/png', size_bytes: 100 }
    value.items[0]!.message.image_sources = [image]
    const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => value,
      messageProcess: async () => { throw new Error('不应预读过程') } })
    await reader.load(run.session_id)
    const displayed = project(reader)
    expect(displayed.image_sources?.[0]).toMatchObject(image)
    expect(displayed.parts).toEqual([{ id: 'final', kind: 'text', text: '最终回答' }])
    expect(displayed.process).toMatchObject({ loaded: false, finalPartIds: ['final'] })
  })

  it('工具结果跨页归并后只展示一次，最终正文与请求统计不重复累计', async () => {
    let reads = 0
    const call: AgentMessagePart = { ...agentTextPartFixture({ id: 'call', sequence: 1 }), kind: 'tool_call',
      tool_call: { tool_call_id: 'capture', tool_name: 'termous.desktops.capture', arguments: { source: 'screen' } } }
    const result: AgentMessagePart = { ...agentTextPartFixture({ id: 'result', sequence: 2 }), response_failure: undefined, kind: 'tool_result',
      tool_result: { tool_call_id: 'capture', tool_name: 'termous.desktops.capture', content: [{ type: 'text', text: '观察结果' }],
        images: [{ content_index: 1, mime_type: 'image/png', size_bytes: 100 }], is_error: false } }
    const value = page([final]); value.items[0]!.message.request_usage = [usage(2)]
    const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => value,
      messageProcess: async (_session, _message, options) => {
        reads++
        const earlier = options?.direction === 'before', value = page([earlier ? call : result], true)
        value.items[0]!.message.request_usage = earlier ? [usage(1)] : [usage(2)]
        return { ...value, before_cursor: 'earlier', has_older: !earlier }
      } })
    await reader.load(run.session_id)
    await reader.loadProcess(run.session_id, run.assistant_message_id)
    expect(project(reader).parts.filter(part => part.kind === 'tool')).toHaveLength(1)
    await reader.loadProcess(run.session_id, run.assistant_message_id, 'before')
    const displayed = project(reader)
    expect(displayed.parts.filter(part => part.kind === 'tool')).toHaveLength(1)
    expect(displayed.parts[0]).toMatchObject({ kind: 'tool', status: 'completed', images: [{ part_id: 'result' }] })
    expect(displayed.parts.filter(part => part.id === 'final')).toHaveLength(1)
    expect(displayed.request_usage?.map(value => value.request_index)).toEqual([1, 2])
    expect(displayed.usage).toEqual(run.usage)
    expect(value.items[0]!.message.parts).toEqual([final])
    reader.releaseProcess(run.assistant_message_id)
    const collapsed = project(reader)
    expect(collapsed.parts).toEqual([{ id: 'final', kind: 'text', text: '最终回答' }])
    expect(collapsed.process).toMatchObject({ loaded: false, cached: true })
    expect(collapsed.request_usage?.map(value => value.request_index)).toEqual([1, 2])
    expect(reader.process(run.assistant_message_id)!.items[0]!.message.parts).toHaveLength(2)
    await reader.loadProcess(run.session_id, run.assistant_message_id)
    expect(reads).toBe(2)
    expect(project(reader).parts).toEqual(displayed.parts)
  })

  it.each([{ generation: 2 }, { revision: 3 }])('更新的 Run %o 不借用旧回复的折叠身份或旧过程', async change => {
    const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page([final]),
      messageProcess: async () => page([agentTextPartFixture({ id: 'old', text: '旧过程' })], true) })
    await reader.load(run.session_id)
    await reader.loadProcess(run.session_id, run.assistant_message_id)
    const current = { ...run, ...change, status: 'running' as const }
    const raw = agentMessageFixture({ status: 'streaming', parts: [agentTextPartFixture({ id: 'new', text: '当前过程' })] })
    const displayed = project(reader, current, [raw])
    expect(displayed.process).toBeUndefined()
    expect(displayed.parts).toEqual([{ id: 'new', kind: 'text', text: '当前过程' }])
  })
})
