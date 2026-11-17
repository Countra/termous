import { expect, test } from 'vitest'
import { CodingAgentSessionMetadata } from './sessionMetadata'
import { CodingAgentSettingsUpdates } from './executionSettings'

const session = { id: 'thread', title: '', preview: '', directory: '', status: 'idle', loaded: true, created_at: 1, updated_at: 1 }
test('压缩前先到的新用量不会被结束事件或旧详情覆盖', () => {
  const state = new CodingAgentSessionMetadata()
  const usage = { input_tokens: 10, output_tokens: 1, cached_input_tokens: null, total_tokens: 10000, context_window: 200000 }
  state.remember('thread', { compacting: true }, 2)
  state.remember('thread', { usage }, 3)
  state.remember('thread', { compacting: false }, 4)
  expect(state.merge({ ...session, compacting: true }, 1)).toMatchObject({ usage, compacting: false })
  expect(state.merge(session, 5).usage).toBeUndefined()
  state.clear()
  expect(state.merge(session, 1)).toEqual(session)
})

test('权限快照整体替换，清除 profile 不留下旧身份', () => {
  const updates = new CodingAgentSettingsUpdates()
  const old = { profile: 'custom', sandbox: 'workspace-write', approval: 'custom', reviewer: 'auto_review', preset: 'custom' }
  const next = { profile: '', sandbox: 'read-only', approval: 'never', reviewer: 'user', preset: 'custom' }
  updates.remember('thread', { access: next }, 3)
  expect(updates.merge({ ...session, execution_settings: { access: old } }, 2).execution_settings?.access).toEqual(next)
})

test('目标清除优先于旧读取，无目标与读取失败不混淆', () => {
  const state = new CodingAgentSessionMetadata()
  const active = { available: true, value: { objective: 'fixture', status: 'active', token_budget: null, tokens_used: 12, time_used_seconds: 2, created_at: 1, updated_at: 2 } }
  state.remember(session.id, { goal: active }, 2)
  expect(state.merge(session, 3).goal).toEqual(active)
  expect(state.merge({ ...session, goal: { available: true, value: null, error: 'read failed' } }, 3).goal).toEqual({ ...active, error: 'read failed' })
  const cleared = { available: true, value: null }
  state.remember(session.id, { goal: cleared }, 4)
  state.remember(session.id, { goal: active }, 2)
  expect(state.merge({ ...session, goal: active }, 3).goal).toEqual(cleared)
  expect(state.merge(session, 5).goal).toEqual(cleared)
  state.remember(session.id, { goal: { ...active, error: 'old known value' } }, 6)
  expect(state.merge(session, 7).goal).toEqual({ ...cleared, error: 'old known value' })
  state.clear()
  expect(state.merge(session, 0).goal).toBeUndefined()
})
