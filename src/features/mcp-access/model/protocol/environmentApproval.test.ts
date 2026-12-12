import assert from 'node:assert/strict'
import test from 'node:test'
import { environmentDecisionFeedback } from '../environmentDecision.ts'
import { decodeMcpApproval, decodeMcpApprovalSnapshot } from './approval.ts'

const entry = {
  action: 'values.read', kind: 'preset', name: 'Build', source: 'user', id: 'preset', revision: 3,
  ssh_profile_ids: ['a'], names: ['MODE'], include_path_entries: true, profile_names: { a: 'Backend' },
}
const request = {
  id: 'request', revision: 1, kind: 'environment', state: 'pending', client_name: 'Client', client_id: 'client',
  client_request_id: 'key', created_at: 'now', updated_at: 'now', expires_at: 'later',
  operation: { domain: 'environments', action: entry.action, environment: entry },
}

test('变量审批只保留申请范围，不把正文、未知字段或错误原文带入渲染层', () => {
  const marker = 'private-value'
  const result = decodeMcpApproval({ ...request, error_message: marker, command: marker,
    operation: { ...request.operation, environment: { ...entry, env: { MODE: marker }, path_entries: [marker] } } })
  assert.equal(result.kind, 'environment')
  assert.equal(JSON.stringify(result).includes(marker), false)
  assert.deepEqual(result.operation.environment?.names, ['MODE'])
  assert.equal(result.operation.environment?.include_path_entries, true)
  assert.equal(result.operation.environment?.profile_names.a, 'Backend')
})

test('影响范围不完整或动作不一致时仅允许拒绝，其他审批仍可展示', () => {
  const invalid = [
    { names: [], include_path_entries: false }, { action: 'templates.delete' }, { ssh_profile_ids: [] },
    { env_set: ['MODE'] }, { source: 'unknown' }, { revision: 0 }, { names: ['INVALID=VALUE'] },
    { profile_names: { b: 'Unexpected' } }, { names: null }, { id: ' ' },
  ].map((patch, i) => ({ ...request, id: String(i), operation: { ...request.operation, environment: { ...entry, ...patch } } }))
  const snapshot = decodeMcpApprovalSnapshot({ instance_id: 'instance', revision: 1, items: [...invalid, request] })
  assert.equal(snapshot.items.length, invalid.length + 1)
  assert.ok(snapshot.items.slice(0, -1).every(item => !item.operation?.environment))
  assert.ok(snapshot.items[invalid.length]?.operation?.environment)
})

test('环境审批分别核对创建、删除、编辑及关联的影响范围，空模板允许无关联目标', () => {
  const summary = (action: string, patch: Record<string, unknown> = {}) => decodeMcpApproval({
    ...request, operation: { domain: 'environments', action, environment: {
      action, kind: 'template', name: 'Build', id: 'template', source: 'external', revision: action.endsWith('.create') ? 0 : 1,
      ssh_profile_ids: ['a', 'b'], ...patch,
    } },
  }).operation?.environment
  for (const [action, field] of [['templates.create', 'add'], ['templates.delete', 'remove']] as const) {
    assert.ok(summary(action, { [field]: ['b', 'a'] }))
    assert.ok(summary(action, { ssh_profile_ids: [] }))
    assert.equal(summary(action, { [field]: ['a'] }), undefined)
  }
  assert.equal(summary('templates.delete', { remove: ['a', 'b'], env_set: ['MODE'] }), undefined)
  assert.equal(summary('templates.bindings.update', { add: ['b'], fields: ['name'] }), undefined)
  assert.equal(summary('templates.update', { add: ['b'], env_unset: ['MODE'] }), undefined)
  assert.equal(summary('templates.update'), undefined)
  assert.ok(summary('templates.update', { env_unset: ['MODE'] }))
  const route = { kind: 'preset', ssh_profile_ids: ['a'], fields: ['ssh_route'] }
  assert.ok(summary('presets.update', route))
  assert.equal(summary('presets.create', route), undefined)
  assert.equal(summary('templates.update', { fields: route.fields }), undefined)
})

test('读值批准、配置生效、提交冲突及不匹配的回执分别提示', () => {
  const read = decodeMcpApproval(request)
  const approved = { state: 'approved', revision: 2 }
  assert.match(environmentDecisionFeedback(read, decodeMcpApproval({ ...request, ...approved })).title, /\.allowed$/)
  const change = { ...entry, action: 'templates.bindings.update', kind: 'template', ssh_profile_ids: ['a', 'b'],
    names: [], include_path_entries: false, add: ['b'], remove: ['a'] }
  const raw = { ...request, operation: { ...request.operation, action: change.action, environment: change } }
  const pending = decodeMcpApproval(raw)
  const result = decodeMcpApproval({ ...raw, ...approved })
  assert.match(environmentDecisionFeedback(pending, result).title, /\.completed$/)
  assert.match(environmentDecisionFeedback(pending, { ...result, state: 'dispatch_conflict' }).title, /\.conflict$/)
  assert.match(environmentDecisionFeedback(pending, { ...result, id: 'other' }).title, /\.unknown$/)
  assert.match(environmentDecisionFeedback(pending, decodeMcpApproval({ ...raw, ...approved, agent_session_id: 'other' })).title, /\.unknown$/)
  const mismatch = decodeMcpApproval({ ...raw, ...approved,
    operation: { ...raw.operation, environment: { ...change, id: 'other' } } })
  assert.match(environmentDecisionFeedback(pending, mismatch).title, /\.unknown$/)
  assert.match(environmentDecisionFeedback(pending, pending).title, /\.unknown$/)
})
