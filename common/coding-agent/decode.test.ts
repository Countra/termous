import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeCodingAgentEvent, decodeCodingAgentHistory, decodeCodingAgentQueue, decodeCodingAgentSnapshot, decodeCodingAgentSession } from './decode.ts'

test('原生设置是可选只读字段，空强度与缺省严格区分', () => {
  const session = { id: 'thread', title: '', preview: '', directory: '', status: 'idle', loaded: true, created_at: 1, updated_at: 1 }
  const settings = { model: 'native-model', effort: '', mode: 'plan', sandbox: 'external-sandbox', approval: 'custom' }
  assert.equal(decodeCodingAgentSession(session).execution_settings, undefined)
  assert.deepEqual(decodeCodingAgentSession({ ...session, execution_settings: settings }).execution_settings, settings)
  const event = { type: 'settings', source_id: 'source', generation: 'one', sequence: 3, session_id: 'thread', execution_settings: settings }
  assert.deepEqual(decodeCodingAgentEvent(event).execution_settings, settings)
  for (const invalid of [undefined, null, { effort: null }, { model: 42 }, { approval: {} }]) {
    assert.throws(() => decodeCodingAgentEvent({ ...event, execution_settings: invalid }))
  }
  assert.throws(() => decodeCodingAgentEvent({ ...event, session_id: undefined }))
})

test('新增展示类型保留占位，已知合同损坏不能进入状态', () => {
  const page = { items: [{ id: 'item', turn_id: 'turn', kind: 'future-type', text: '' }], mode: 'items', truncated: false }
  assert.equal(decodeCodingAgentHistory(page).items[0].kind, 'future-type')
  assert.throws(() => decodeCodingAgentHistory({ ...page, items: [{ ...page.items[0], text: {} }] }))
  assert.throws(() => decodeCodingAgentQueue({ items: [{ id: 'q', text: '', status: 'queued' }] }))
})
test('连接水位、能力声明和用量必须类型明确', () => {
  assert.throws(() => decodeCodingAgentSnapshot({ connection: { state: 'connected', source_id: 'a', generation: 'b', capabilities: { plan: { implemented: true, available: 'yes' } } }, sequence: 1, sessions: [], interactions: [], closing: false }))
  assert.throws(() => decodeCodingAgentEvent({ source_id: 'a', generation: 'b', sequence: -1, type: 'usage' }))
  const event = { source_id: 'a', generation: 'b', session_id: 'thread', sequence: 1, type: 'usage', usage: { input_tokens: null, output_tokens: 2, cached_input_tokens: null, total_tokens: null, context_window: null } }
  assert.equal(decodeCodingAgentEvent(event).usage?.input_tokens, null)
  assert.throws(() => decodeCodingAgentEvent({ ...event, session_id: undefined }))
  assert.throws(() => decodeCodingAgentEvent({ source_id: 'a', generation: 'b', sequence: 1, type: 'item', session_id: 'thread', turn_id: 'turn' }))
})

test('轮次失败保留 HTTP 原因和重试状态，拒绝损坏的错误合同', () => {
  const failure = { turn_id: 'turn', message: 'Provider denied this client', code: 'httpConnectionFailed', http_status: 403, will_retry: false }
  const event = { source_id: 'source', generation: 'one', sequence: 2, session_id: 'thread', turn_id: 'turn', type: 'error', failure }
  assert.deepEqual(decodeCodingAgentEvent(event).failure, failure)
  assert.throws(() => decodeCodingAgentEvent({ ...event, failure: { ...failure, http_status: 99 } }))
  assert.throws(() => decodeCodingAgentEvent({ ...event, failure: { ...failure, will_retry: 'false' } }))
  const session = { id: 'thread', title: '', preview: '', directory: '', status: 'notLoaded', loaded: false, created_at: 1, updated_at: 1, failure }
  assert.deepEqual(decodeCodingAgentSession(session).failure, failure)
  assert.throws(() => decodeCodingAgentSession({ ...session, failure: { ...failure, message: {} } }))
})
