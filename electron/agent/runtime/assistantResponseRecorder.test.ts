import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { createAssistantMessageEventStream, normalizeContext, type AssistantMessage } from '@earendil-works/pi-ai'
import type { AssistantResponse } from '../contracts/assistantResponse.ts'
import { syntheticAssistantResponse, assistantResponsePartMetadata } from '../provider/assistantResponseMetadata.ts'
import { PiEventBridge } from './piEventBridge.ts'
import type { RuntimeEventKind } from '../contracts/runtimeEvents.ts'
import { createRuntimeRetryStreamFunction } from '../provider/runtimeProviderRetry.ts'
import { compactionTestModel } from '../test-support/runtimeCompactionTestFixture.ts'
import { measuredRuntimeStream } from './runtimeRequestMetrics.ts'
import { RuntimeExecutionBudget, defaultExecutionBudget } from '../execution/runtimeExecutionBudget.ts'

function fixture() {
  const events: Array<{ kind: RuntimeEventKind; payload: Record<string, unknown> }> = []
  const writer = { push: (kind: RuntimeEventKind, payload: Record<string, unknown>) => events.push({ kind, payload }) }
  let next = 0
  const bridge = new PiEventBridge({ writer, assistantMessageID: 'assistant', newPartID: () => `part_${++next}`, originalToolName: () => 'tool', providerErrorSecrets: ['fixture-secret'] })
  const message: AssistantMessage = { role: 'assistant', api: 'openai-responses', provider: 'fixture', model: 'model', timestamp: 1, stopReason: 'stop', content: [],
    usage: { input: 4, output: 2, totalTokens: 6, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } }
  return { bridge, events, writer, message }
}

test('回复完成保留片段阶段及独立用量，不打断上下文基准邻接关系', () => {
  const { bridge, events, writer, message } = fixture()
  message.content = [
    { type: 'text', text: '过程正文', textSignature: JSON.stringify({ v: 1, id: 'a', phase: 'commentary' }) },
    { type: 'thinking', thinking: '思考', thinkingSignature: 'opaque-thinking', redacted: true },
    { type: 'text', text: '最终正文', textSignature: JSON.stringify({ v: 1, id: 'b', phase: 'final_answer' }) },
  ]
  bridge.handle({ type: 'message_start', message })
  bridge.handle({ type: 'message_end', message })
  assert.deepEqual(events.slice(-2).map(event => event.kind), ['message_part', 'usage'])
  writer.push('context_usage', { context_usage: {} })
  bridge.completeAssistantResponse()
  bridge.completeAssistantResponse()
  bridge.handle({ type: 'message_end', message })
  assert.deepEqual(events.slice(-4).map(event => event.kind), ['message_part', 'usage', 'context_usage', 'assistant_response'])
  const response = events[events.length - 1]!.payload.assistant_response as AssistantResponse
  assert.deepEqual(response.parts.map(part => [part.part_id, part.phase]), [['part_1', 'commentary'], ['part_2', undefined], ['part_3', 'final_answer']])
  assert.equal(response.parts[1]!.thinking_signature, 'opaque-thinking')
  assert.equal(response.parts[1]!.redacted, true)
  assert.equal(response.usage.total_tokens, 6)
  assert.equal(events.filter(event => event.kind === 'usage').length, 1)
  assert.ok(!JSON.stringify(response).includes('最终正文'))
})

test('失败重试、空回复、截断回复各有独立身份，合成取消不制造额外响应', () => {
  const { bridge, events, message } = fixture()
  bridge.finalizeFailedAttempt({ ...message, stopReason: 'error', errorMessage: '503 fixture-secret', content: [{ type: 'text', text: '部分失败' }] })
  for (const reply of [{ ...message }, { ...message, stopReason: 'length' as const, content: [{ type: 'text' as const, text: '未完成' }] }]) {
    bridge.handle({ type: 'message_start', message: reply })
    bridge.handle({ type: 'message_end', message: reply })
    bridge.completeAssistantResponse()
  }
  const cancelled = syntheticAssistantResponse({ ...message, stopReason: 'aborted' })
  bridge.handle({ type: 'message_start', message: cancelled })
  bridge.handle({ type: 'message_end', message: cancelled })
  bridge.completeAssistantResponse()
  const responses = events.filter(event => event.kind === 'assistant_response').map(event => event.payload.assistant_response as AssistantResponse)
  assert.deepEqual(responses.map(response => response.stop_reason), ['error', 'stop', 'length'])
  assert.equal(new Set(responses.map(response => response.id)).size, 3)
  assert.deepEqual(responses[1]!.parts, [])
  assert.ok(!JSON.stringify(responses).includes('fixture-secret'))
})

test('仅已知 Responses 格式解释 phase，其他签名和工具元数据保持原样', () => {
  const text = { type: 'text' as const, text: '正文', textSignature: JSON.stringify({ v: 1, id: 'a', phase: 'final_answer' }) }
  assert.equal(assistantResponsePartMetadata('p', text, 'google-generative-ai').phase, undefined)
  assert.equal(assistantResponsePartMetadata('p', text, 'google-generative-ai').text_signature, text.textSignature)
  assert.equal(assistantResponsePartMetadata('p', { ...text, textSignature: '{invalid' }, 'openai-responses').phase, undefined)
  assert.deepEqual(assistantResponsePartMetadata('p', { type: 'toolCall', id: 'call', name: 'tool', arguments: {}, thoughtSignature: 'private', namespace: 'space' }, 'google-generative-ai'),
    { part_id: 'p', kind: 'tool_call', thought_signature: 'private', namespace: 'space' })
})

test('失败响应在消费屏障取消时保存原始身份和原因，合成取消不新增回复', async () => {
  const { bridge, events, message } = fixture()
  const abort = new AbortController()
  const failed: AssistantMessage = { ...message, stopReason: 'error', errorMessage: '503 fixture-secret', content: [{ type: 'text', text: '已生成部分' }] }
  let archived = false
  const streamFn = createRuntimeRetryStreamFunction(() => {
    const source = createAssistantMessageEventStream()
    source.push({ type: 'text_delta', contentIndex: 0, delta: '已生成部分', partial: failed })
    source.end(failed)
    return source
  }, { onFailedAttempt: () => { archived = true } })
  const stream = await streamFn(compactionTestModel, normalizeContext({ messages: [] }), { signal: abort.signal })
  const iterator = stream[Symbol.asyncIterator]()
  const first = await iterator.next()
  assert.equal(first.done, false)
  if (!first.done) bridge.handle({ type: 'message_update', message: failed, assistantMessageEvent: first.value })
  // 暂不拉取下一项，确保失败请求仍在等待增量消费屏障。
  await setImmediate()
  abort.abort()
  const result = await stream.result()
  while (!(await iterator.next()).done) { /* 排空既有终态通知。 */ }
  assert.equal(archived, false)
  assert.equal(result.stopReason, 'aborted')
  bridge.handle({ type: 'message_end', message: result })
  bridge.completeAssistantResponse()
  const responses = events.filter(event => event.kind === 'assistant_response').map(event => event.payload.assistant_response as AssistantResponse)
  assert.equal(bridge.outcome(), 'cancelled')
  assert.equal(responses.length, 1)
  assert.equal(responses[0]!.stop_reason, 'error')
  assert.equal(responses[0]!.parts.length, 1)
  assert.equal(responses[0]!.usage.total_tokens, 6)
  assert.match(responses[0]!.error_message!, /503/u)
  assert.doesNotMatch(responses[0]!.error_message!, /fixture-secret/u)
})

test('请求计量入口的本地取消及预算拒绝不会产生 Provider 回复记录', async () => {
  for (const blocked of [false, true]) {
    const { bridge, events, writer } = fixture()
    const budget = new RuntimeExecutionBudget({ enabled: true, limits: { ...defaultExecutionBudget.limits, model_requests: 1 } })
    if (blocked) budget.usage.beginRequest()
    const wrapped = measuredRuntimeStream(() => assert.fail('本地终态不应触达 Provider'), budget, {
      push: (kind, payload) => {
        writer.push(kind, payload)
        return { event_id: 'event', generation: 1, sequence: events.length, kind, payload }
      },
    }, true, 'response')
    const stream = await wrapped(compactionTestModel, normalizeContext({ messages: [] }), { signal: blocked ? undefined : AbortSignal.abort() })
    const message = await stream.result()
    bridge.handle({ type: 'message_end', message })
    bridge.completeAssistantResponse()
    assert.equal(message.stopReason, blocked ? 'error' : 'aborted')
    assert.equal(events.some(event => event.kind === 'request_usage' || event.kind === 'assistant_response'), false)
  }
})
