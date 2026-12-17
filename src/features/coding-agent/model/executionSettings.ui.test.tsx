import { expect, test } from 'vitest'
import { CodingAgentSettingsUpdates } from './executionSettings'

test('部分设置更新只覆盖读取期间更新过的字段', () => {
  const updates = new CodingAgentSettingsUpdates()
  updates.remember('thread', { model: 'old', effort: 'persistent', previous_effort: 'high', settings_digest: 'old', approval: 'on-request' }, 1)
  updates.remember('thread', { model: 'new' }, 3)
  const read = { id: 'thread', title: '', preview: '', directory: '', status: 'idle', loaded: true, created_at: 1, updated_at: 1, execution_settings: { model: 'read', effort: 'low', approval: 'never' } }
  expect(updates.merge(read, 2).execution_settings).toEqual({ model: 'new', effort: '', previous_effort: '', settings_digest: '', approval: 'never' })
})
