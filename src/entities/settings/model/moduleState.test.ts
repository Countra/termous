import assert from 'node:assert/strict'
import test from 'node:test'
import type { SettingsModuleId, SettingsSnapshot } from '../../../../common/contracts/settings-center.ts'
import { SettingsModuleStore, decodeSettingsCatalogue, decodeSettingsSnapshot } from './moduleState.ts'

const snapshot = (id: SettingsModuleId, revision = 1, value = { enabled: true }): SettingsSnapshot => ({ id, schema_version: 1, revision, value, state: { status: 'applied' } })

test('默认质量已保存状态不伪装成当前目标连接已应用', () => {
  const value = { ...snapshot('desktop_presentation'), state: { status: 'saved', apply: 'next_connection' } }
  assert.equal(decodeSettingsSnapshot(value).state.status, 'saved')
})

test('连接模块支持旧版本和 RDP 回收设置版本，拒绝未来版本', () => {
  for (const version of [1, 2]) assert.equal(decodeSettingsSnapshot({ ...snapshot('connection'), schema_version: version }).schema_version, version)
  assert.throws(() => decodeSettingsSnapshot({ ...snapshot('connection'), schema_version: 3 }), /SETTINGS_UNSUPPORTED_VERSION/)
})

test('Coding Agent 设置目录和快照兼容新旧版本，保留原生配置并拒绝未知版本', () => {
  for (const schema_version of [2, 1]) {
    const value = schema_version === 1 ? { recent_directories: [] } : { recent_directories: [], codex: { context: { window: 200000 }, defaults: { mode: 'plan' } } }
    const coding = { ...snapshot('coding_agent'), schema_version, value, state: { status: 'saved', context_apply: 'next_connection', defaults_apply: 'new_session' } }
    const entry = { id: 'coding_agent', schema_version, backup: 'exclude', apply: 'immediate', snapshot: coding }
    assert.deepEqual(decodeSettingsSnapshot(coding, 'coding_agent'), coding)
    assert.deepEqual(decodeSettingsCatalogue({ instance_id: 'core', modules: [entry] }).modules[0].snapshot, coding)
    assert.throws(() => decodeSettingsCatalogue({ instance_id: 'core', modules: [{ ...entry, schema_version: schema_version === 1 ? 2 : 1 }] }), /SETTINGS_INVALID_CATALOGUE/)
  }
  for (const schema_version of [0, 3, '2', null]) {
    const coding = { ...snapshot('coding_agent'), schema_version }
    assert.throws(() => decodeSettingsSnapshot(coding), /SETTINGS_UNSUPPORTED_VERSION/)
    assert.throws(() => decodeSettingsCatalogue({ instance_id: 'core', modules: [{ id: 'coding_agent', schema_version, backup: 'exclude', apply: 'immediate', snapshot: coding }] }), /SETTINGS_UNSUPPORTED_VERSION/)
  }
})

test('画面分析目录和快照接纳双模型开关版本，拒绝旧版及未来版本', () => {
  const analysis = { ...snapshot('screen_analysis'), schema_version: 2, value: { detector_enabled: false, ocr_enabled: true } }
  const entry = { id: 'screen_analysis', schema_version: 2, backup: 'include', apply: 'immediate', snapshot: analysis }
  assert.deepEqual(decodeSettingsCatalogue({ instance_id: 'core', modules: [entry] }).modules[0].snapshot, analysis)
  assert.deepEqual(decodeSettingsSnapshot(analysis, 'screen_analysis'), analysis)
  for (const version of [1, 3, '2', null]) {
    assert.throws(() => decodeSettingsSnapshot({ ...analysis, schema_version: version }), /SETTINGS_UNSUPPORTED_VERSION/)
    assert.throws(() => decodeSettingsCatalogue({ instance_id: 'core', modules: [{ ...entry, schema_version: version }] }), /SETTINGS_UNSUPPORTED_VERSION/)
  }
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (cause: unknown) => void
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}

test('同模块串行提交使用最新版本，不同模块独立推进', async () => {
  const first = deferred<SettingsSnapshot>()
  const calls: { id: string; revision: number }[] = []
  const store = new SettingsModuleStore({ read: async (id) => snapshot(id), update: async (id, body) => {
    calls.push({ id, revision: body.expected_revision })
    return id === 'appearance' && body.expected_revision === 1 ? first.promise : snapshot(id, body.expected_revision + 1)
  } })
  const a = store.update('appearance', { enabled: false })
  const b = store.update('appearance', { enabled: true })
  const c = store.update('connection', { enabled: false })
  await c
  assert.deepEqual(calls, [{ id: 'appearance', revision: 1 }, { id: 'connection', revision: 1 }])
  first.resolve(snapshot('appearance', 2))
  await Promise.all([a, b])
  assert.equal(calls[2].revision, 2)
  assert.equal(store.snapshot('connection')?.revision, 2)
  assert.equal(store.snapshot('appearance')?.revision, 3)
})

test('冲突刷新确认值且保留草稿，排队旧修改不自动重放', async () => {
  let writes = 0
  const store = new SettingsModuleStore({ read: async (id) => snapshot(id, 4), update: async () => {
    writes++
    throw Object.assign(new Error('conflict'), { code: 'SETTINGS_REVISION_CONFLICT' })
  } })
  store.merge(snapshot('mcp', 1))
  const a = store.update('mcp', { enabled: true })
  const b = store.update('mcp', { enabled: false })
  const results = await Promise.allSettled([a, b])
  assert.ok(results.every((result) => result.status === 'rejected'))
  assert.equal(writes, 1)
  assert.equal(store.snapshot('mcp')?.revision, 4)
  assert.deepEqual(store.draft('mcp'), { enabled: false })
})

test('失败和乱序响应不回滚其他模块，切换运行实例丢弃迟到读写', async () => {
  const late = deferred<SettingsSnapshot>()
  const store = new SettingsModuleStore({ read: () => late.promise, update: async () => { throw new Error('failed') } })
  store.merge(snapshot('connection', 3))
  store.merge(snapshot('connection', 2))
  await assert.rejects(store.update('mcp', { enabled: true }, { expectedRevision: 1 }), /failed/)
  assert.equal(store.snapshot('connection')?.revision, 3)
  const old = store.read('audit')
  store.reset()
  store.merge(snapshot('audit', 1, { enabled: false }))
  late.resolve(snapshot('audit', 9))
  await assert.rejects(old, /SUPERSEDED/)
  assert.equal(store.snapshot('audit')?.value.enabled, false)
})

test('合同拒绝未知模块、结构版本和重复目录项', () => {
  assert.throws(() => decodeSettingsSnapshot({ ...snapshot('audit'), schema_version: 2 }), /VERSION/)
  assert.throws(() => decodeSettingsSnapshot({ ...snapshot('audit'), id: 'unknown' }), /MODULE/)
  const entry = { id: 'audit', schema_version: 1, backup: 'exclude', apply: 'immediate', snapshot: snapshot('audit') }
  assert.throws(() => decodeSettingsCatalogue({ instance_id: 'core', modules: [entry, entry] }), /CATALOGUE/)
})

test('桌面桥接仅保留 message 时仍识别冲突并保留草稿', async () => {
  const store = new SettingsModuleStore({
    read: async (id) => snapshot(id, 3),
    update: async () => { throw new Error('SETTINGS_REVISION_CONFLICT') },
  })
  store.merge(snapshot('notifications', 1))
  await assert.rejects(store.update('notifications', { enabled: false }), /REVISION_CONFLICT/)
  assert.equal(store.snapshot('notifications')?.revision, 3)
  assert.deepEqual(store.draft('notifications'), { enabled: false })
})

test('Agent 设置目录支持 v2 并保留并发上限，拒绝目录与快照版本不一致', () => {
  const agent = { ...snapshot('agent'), schema_version: 2, value: { max_concurrent_runs: 4 } }
  const entry = { id: 'agent', schema_version: 2, backup: 'exclude', apply: 'immediate', snapshot: agent }
  assert.equal(decodeSettingsCatalogue({ instance_id: 'core', modules: [entry] }).modules[0].snapshot?.value.max_concurrent_runs, 4)
  assert.equal(decodeSettingsSnapshot(agent).schema_version, 2)
  assert.throws(() => decodeSettingsCatalogue({ instance_id: 'core', modules: [{ ...entry, schema_version: 1 }] }), /CATALOGUE/)
})
