import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeCodingAgentCatalog, decodeCodingAgentEvent, decodeCodingAgentHistory, decodeCodingAgentInstallations, decodeCodingAgentModels, decodeCodingAgentQueue, decodeCodingAgentSnapshot, decodeCodingAgentSession, decodeCodingAgentSettingsContext, decodeCodingAgentSettings } from './decode.ts'
import { codingAgentEngineId, codingAgentSourceKey } from './identity.ts'

test('目录接受可选的 Skill 文件路径并兼容旧响应', () => {
  const entry = { id: 'fixture', name: 'Fixture', description: '', enabled: true }
  assert.deepEqual(decodeCodingAgentCatalog([entry]), [entry])
  const withPath = { ...entry, path: '/fixture/SKILL.md' }
  assert.deepEqual(decodeCodingAgentCatalog([withPath]), [withPath])
  assert.throws(() => decodeCodingAgentCatalog([{ ...entry, path: 1 }]))
})

test('安装来源支持可选的别名列表并拒绝无效元素', () => {
  const entry = { id: 'app', kind: 'windows-app', path: 'C:/apps/codex.exe', version: 'codex-cli 1.2.0', available: true }
  assert.deepEqual(decodeCodingAgentInstallations([entry]), [entry])
  const withAlias = { ...entry, alias_ids: ['configured'] }
  assert.deepEqual(decodeCodingAgentInstallations([withAlias]), [withAlias])
  assert.throws(() => decodeCodingAgentInstallations([{ ...entry, alias_ids: 'configured' }]))
  assert.throws(() => decodeCodingAgentInstallations([{ ...entry, alias_ids: [42] }]))
})

test('连接显式声明引擎，旧合同保持兼容，不同引擎的相同来源不共享缓存身份', () => {
  const connection = { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }
  const snapshot = { connection, sequence: 1, sessions: [], interactions: [], closing: false }
  assert.equal(codingAgentEngineId(decodeCodingAgentSnapshot(snapshot).connection), 'codex')
  const explicit = { ...snapshot, connection: { ...connection, engine_id: 'fixture' } }
  assert.equal(decodeCodingAgentSnapshot(explicit).connection.engine_id, 'fixture')
  assert.notEqual(codingAgentSourceKey(connection), codingAgentSourceKey(explicit.connection))
  assert.throws(() => decodeCodingAgentSnapshot({ ...snapshot, connection: { ...connection, engine_id: 'invalid.engine' } }))
  const event = { ...connection, type: 'snapshot', engine_id: 'fixture', sequence: 1, snapshot: explicit }
  assert.equal(decodeCodingAgentEvent(event).engine_id, 'fixture')
  assert.throws(() => decodeCodingAgentEvent({ ...event, engine_id: 'codex' }))
})

test('名称失效通知必须绑定会话，未知事件仍可兼容', () => {
  const event = { type: 'session-name', source_id: 'source', generation: 'one', sequence: 1, session_id: 'thread' }
  assert.equal(decodeCodingAgentEvent(event).session_id, 'thread')
  assert.throws(() => decodeCodingAgentEvent({ ...event, session_id: undefined }))
  assert.equal(decodeCodingAgentEvent({ ...event, type: 'future-event', session_id: undefined }).type, 'future-event')
  assert.equal(decodeCodingAgentEvent({ ...event, type: 'invalidate', reason: 'archived' }).reason, 'archived')
  assert.throws(() => decodeCodingAgentEvent({ ...event, type: 'invalidate', reason: 1 }))
})

test('原生目标严格区分清除、未知状态与损坏统计', () => {
  const goal = { available: true, value: { objective: 'fixture', status: 'future-status', token_budget: null, tokens_used: 12, time_used_seconds: 3, created_at: 1, updated_at: 2 } }
  const event = { source_id: 's', generation: 'g', sequence: 1, type: 'goal', session_id: 'thread', goal }
  assert.deepEqual(decodeCodingAgentEvent(event).goal, goal)
  assert.equal(decodeCodingAgentEvent({ ...event, goal: { available: true, value: null } }).goal?.value, null)
  for (const invalid of [undefined, {}, { available: true }, { ...goal, value: {} }, { ...goal, value: { ...goal.value, tokens_used: -1 } }, { ...goal, value: { ...goal.value, token_budget: 0 } }]) assert.throws(() => decodeCodingAgentEvent({ ...event, goal: invalid }))
})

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

test('模型能力可省略，明确声明必须为布尔值', () => {
  const model = { id: 'm', name: 'Model', default: true, default_effort: '', efforts: ['new'] }
  assert.deepEqual(decodeCodingAgentModels([model]), [model])
  assert.equal(decodeCodingAgentModels([{ ...model, supports_persistent: false }])[0].supports_persistent, false)
  assert.throws(() => decodeCodingAgentModels([{ ...model, supports_persistent: 'false' }]))
})

test('异步提问按 UTF-8 字节校验每个选项和问题总量', () => {
  const decode = (async_questions: unknown) => decodeCodingAgentHistory({ mode: 'items', truncated: false,
    items: [{ id: 'i', turn_id: 't', kind: 'agentMessage', text: '', delivery: 'async', async_questions }] })
  const questions = [{ title: '请选择', options: ['甲', '乙'] }]
  assert.deepEqual(decode(questions).items[0].async_questions, questions)
  assert.throws(() => decode([{ title: '请选择', options: ['甲'.repeat(171)] }]))
  assert.throws(() => decode(Array.from({ length: 9 }, () => ({ title: 'a'.repeat(2048) }))))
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

test('上下文配置及细分用量严格解码，不接受字符串和双权限', () => {
  const context = { permissions: [], presets: [], context: { window: 258000 }, compact_scope: 'body_after_prefix', warnings: [], approval_policies: ['on-request'], reviewers: ['user'] }
  assert.equal(decodeCodingAgentSettingsContext(context).context.window, 258000)
  const native_permissions = { sandbox: 'read-only', approval: 'custom', reviewer: 'user' }
  assert.deepEqual(decodeCodingAgentSettingsContext({ ...context, native_permissions }).native_permissions, native_permissions)
  assert.equal(decodeCodingAgentSettingsContext(context).native_permissions, undefined)
  for (const invalid of [null, [], { sandbox: 1 }, { approval: {} }, { reviewer: false }]) {
    assert.throws(() => decodeCodingAgentSettingsContext({ ...context, native_permissions: invalid }))
  }
  assert.throws(() => decodeCodingAgentSettingsContext({ ...context, context: { window: '258000' } }))
  assert.throws(() => decodeCodingAgentSettingsContext({ ...context, presets: [{ id: 'ask', available: true, options: { sandbox: 'read-only', permissions: ':workspace' } }] }))
  assert.throws(() => decodeCodingAgentSettings({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [], codex: { context: { window: 0 }, defaults: {} } } }))
  const event = { source_id: 's', generation: 'g', sequence: 1, session_id: 'thread', type: 'usage', usage: { input_tokens: null, output_tokens: null, total_tokens: null, cached_input_tokens: null, context_window: 258000, last: { input_tokens: null, output_tokens: null, total_tokens: 172000, cached_input_tokens: null, reasoning_output_tokens: null, cache_write_input_tokens: null } } }
  assert.equal(decodeCodingAgentEvent(event).usage?.last?.total_tokens, 172000)
  assert.throws(() => decodeCodingAgentEvent({ ...event, usage: { ...event.usage, last: { ...event.usage.last, total_tokens: -1 } } }))
})

test('新会话区分未设置和显式继承，拒绝有冲突的权限配置', () => {
  const decode = (codex: object) => decodeCodingAgentSettings({ revision: 1, value: {
    installation_id: '', executable: '', recent_directories: [], codex: { context: {}, defaults: {}, ...codex },
  } }).value.codex
  assert.equal(decode({})?.inherit_permissions, undefined)
  for (const inherit_permissions of [true, false]) assert.equal(decode({ inherit_permissions })?.inherit_permissions, inherit_permissions)
  assert.throws(() => decode({ inherit_permissions: 'true' }))
  assert.throws(() => decode({ inherit_permissions: true, defaults: { approval: 'never' } }))
})

test('权限模式可用性独立解码，兼容旧设置并保留明确的 false', () => {
  const saved = { installation_id: 'source', executable: '', recent_directories: [] }
  assert.equal(decodeCodingAgentSettings({ revision: 1, value: saved }).value.codex, undefined)
  const codex = { context: { window: 258000 }, defaults: { reviewer: 'auto_review' } }
  assert.equal(decodeCodingAgentSettings({ revision: 1, value: { ...saved, codex } }).value.codex?.mode_availability, undefined)
  for (const mode_availability of [{}, { full_access: true }, { full_access: false }]) {
    const value = { ...saved, codex: { ...codex, mode_availability } }
    assert.deepEqual(decodeCodingAgentSettings({ revision: 1, value }).value, value)
  }
  for (const mode_availability of [null, [], false, { full_access: null }, { full_access: 'false' }, { full_access: 0 }]) {
    assert.throws(() => decodeCodingAgentSettings({ revision: 1, value: { ...saved, codex: { ...codex, mode_availability } } }))
  }
})

test('Goal 默认预算兼容旧设置，空覆盖保留原生默认值并严格校验整数', () => {
  const saved = { installation_id: 'source', executable: '', recent_directories: [], codex: { context: {}, defaults: {} } }
  assert.equal(decodeCodingAgentSettings({ revision: 1, value: saved }).value.codex?.goal, undefined)
  for (const goal of [{}, { token_budget: 40000 }]) {
    const value = { ...saved, codex: { ...saved.codex, goal } }
    assert.deepEqual(decodeCodingAgentSettings({ revision: 1, value }).value, value)
  }
  for (const goal of [null, [], false, { token_budget: null }, { token_budget: '40000' }, { token_budget: 0 }, { token_budget: -1 }, { token_budget: 1.5 }, { token_budget: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.throws(() => decodeCodingAgentSettings({ revision: 1, value: { ...saved, codex: { ...saved.codex, goal } } }))
  }
})

test('重试恢复事件必须携带会话和轮次', () => {
  const event = { type: 'retry-recovered', source_id: 'source', generation: 'generation', session_id: 'thread', turn_id: 'turn', sequence: 2 }
  assert.deepEqual(decodeCodingAgentEvent(event), event)
  assert.throws(() => decodeCodingAgentEvent({ ...event, session_id: undefined }))
  assert.throws(() => decodeCodingAgentEvent({ ...event, turn_id: undefined }))
})
