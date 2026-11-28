import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeAgentRunEvent } from './agentRuntimeProtocol.ts'
import { decodeAgentNavigationPreview } from './agentNavigationProtocol.ts'
import { applyAgentWorkspaceEvent, createAgentWorkspaceState, replaceAgentMessages, replaceAgentRun } from './agentWorkspaceState.ts'
import { agentFixtureTime, agentMessageFixture, agentRunFixture } from './agentRuntimeTestFixtures.ts'

test('公开回复事件保留水位并拒绝私有元数据、重复片段和非法阶段', () => {
  const response = { id: 'response', assistant_message_id: 'assistant', stop_reason: 'stop', parts: [{ part_id: 'part', kind: 'text', phase: 'final_answer' }] }
  const event = (value: unknown) => ({ id: 'event', run_id: 'run', generation: 1, sequence: 3, kind: 'assistant_response', created_at: '2026-11-14T00:00:00Z', payload: { assistant_response: value } })
  assert.equal(decodeAgentRunEvent(event(response)).sequence, 3)
  for (const value of [{ ...response, text_signature: 'secret' }, { ...response, parts: [...response.parts, ...response.parts] },
    { ...response, parts: [{ ...response.parts[0], kind: 'reasoning' }] }, { ...response, stop_reason: 'pending' },
    { ...response, stop_reason: ['stop'] }, { ...response, parts: [{ part_id: 'p', kind: ['text'] }] },
    { ...response, parts: [{ part_id: 'p', kind: 'text', phase: ['final_answer'] }] }]) assert.throws(() => decodeAgentRunEvent(event(value)))
})

test('模型截断不复用导航内容裁剪标记，旧预览仍可读取', () => {
  const preview = { session_id: 's', message_id: 'm', status: 'completed', revision: 2, applied: true, answer: '部分回答', truncated: false }
  assert.deepEqual(decodeAgentNavigationPreview(preview, 's', 'm').answer, '部分回答')
  const decoded = decodeAgentNavigationPreview({ ...preview, response_id: 'r', response_stop_reason: 'length' }, 's', 'm')
  assert.equal(decoded.response_stop_reason, 'length')
  assert.equal(decoded.truncated, false)
  assert.throws(() => decodeAgentNavigationPreview({ ...preview, response_stop_reason: 'length' }, 's', 'm'))
})

test('回复完成事件推进水位但不重复缓存归属，也不改变聊天展示', () => {
  const run = agentRunFixture()
  let state = replaceAgentMessages(replaceAgentRun(createAgentWorkspaceState(), run), run.session_id, [agentMessageFixture()])
  const messages = state.messages
  const response = { id: 'response', assistant_message_id: run.assistant_message_id, stop_reason: 'stop', parts: [] }
  const event = decodeAgentRunEvent({ id: 'event', run_id: run.id, generation: run.generation, sequence: 1,
    kind: 'assistant_response', created_at: agentFixtureTime, payload: { assistant_response: response } })
  const result = applyAgentWorkspaceEvent(state, { type: 'upsert', revision: 1, run_event: event })
  assert.equal(result.reconcile_run, undefined)
  state = result.state
  assert.equal(state.run_event_sequences[run.id], 1)
  assert.equal(state.messages, messages)
  assert.deepEqual(state.run_events[run.id] ?? [], [])
  const invalid = decodeAgentRunEvent({ ...event, id: 'foreign', sequence: 2,
    payload: { assistant_response: { ...response, assistant_message_id: 'other-assistant' } } })
  const rejected = applyAgentWorkspaceEvent(state, { type: 'upsert', revision: 2, run_event: invalid })
  assert.equal(rejected.state.run_event_sequences[run.id], 1)
  assert.deepEqual(rejected.reconcile_run, { id: run.id, generation: run.generation })
})
