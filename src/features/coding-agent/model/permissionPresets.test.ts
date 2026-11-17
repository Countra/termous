import assert from 'node:assert/strict'
import test from 'node:test'
import type { CodingAgentApprovalPreset } from '#common/coding-agent'
import { fullAccessModeEnabled, permissionDraftPreset, replacePermissionDraft, selectsFullAccess } from './permissionPresets.ts'

const presets: CodingAgentApprovalPreset[] = [
  { id: 'ask', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'user' } },
  { id: 'full', available: true, options: { permissions: ':danger-full-access', approval: 'never', reviewer: 'user' } },
]

test('仅完整草稿匹配预设，部分覆盖不借用未知原生默认值', () => {
  assert.equal(permissionDraftPreset({}, presets, 'ask'), 'ask')
  assert.equal(permissionDraftPreset({}, presets), undefined)
  assert.equal(permissionDraftPreset({ approval: 'never' }, presets, 'full'), 'custom')
  assert.equal(permissionDraftPreset(presets[1].options, presets), 'full')
  assert.equal(permissionDraftPreset({ ...presets[1].options, sandbox: 'read-only' }, presets), 'custom')
})

test('预设替换权限组合并清除互斥旧字段，不影响模型模式', () => {
  const draft = { sandbox: 'read-only', approval: 'untrusted', reviewer: 'auto_review', model: 'model', mode: 'plan' }
  assert.deepEqual(replacePermissionDraft(draft, presets[1].options), { model: 'model', mode: 'plan', ...presets[1].options })
  assert.equal(draft.sandbox, 'read-only')
})

test('模式可用性兼容旧设置，明确关闭不会被缺省值覆盖', () => {
  const settings = { installation_id: '', executable: '', recent_directories: [] }
  assert.equal(fullAccessModeEnabled(settings), true)
  for (const full_access of [undefined, true, false]) {
    assert.equal(fullAccessModeEnabled({ ...settings, codex: { context: {}, defaults: {}, mode_availability: { full_access } } }), full_access ?? true)
  }
  assert.equal(selectsFullAccess({ permissions: ':danger-full-access' }), true)
  assert.equal(selectsFullAccess({ sandbox: 'danger-full-access' }), true)
  assert.equal(selectsFullAccess({ approval: 'never', reviewer: 'auto_review' }), false)
  assert.equal(selectsFullAccess({ permissions: 'custom-profile' }), false)
})
