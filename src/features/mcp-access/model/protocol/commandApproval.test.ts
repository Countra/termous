import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeMcpApproval } from './approval.ts'

test('命令审批保留每个目标的环境摘要，拒绝交互方式与指定环境混用', () => {
  const target = { id: 'target', host_id: 'host', status: 'connected', started_at: 'now',
    host_key_confirmation_required: false, owned_by_client: true, execution_mode: 'isolated',
    environment: { name: 'test', cwd: '/app', shell: 'bash', revision: 1,
      variable_names: ['FLAG'], env: { FLAG: 'private' }, context_id: 'private' } }
  const approval = { id: 'id', revision: 1, client_id: 'client', client_name: 'Agent', kind: 'command',
    client_request_id: 'req', state: 'pending', created_at: 'now', updated_at: 'now', expires_at: 'later',
    command: 'example', session_ids: ['target'], targets: [target] }
  const result = decodeMcpApproval(approval)
  assert.equal(result.targets[0]?.execution_mode, 'isolated')
  assert.equal(result.targets[0]?.environment?.cwd, '/app')
  assert.doesNotMatch(JSON.stringify(result), /private/)
  for (const variable_names of [['A'.repeat(65)], Array.from({ length: 66 }, (_, index) => 'var' + index)]) {
    assert.throws(() => decodeMcpApproval({ ...approval, targets: [{ ...target, environment: { variable_names } }] }))
  }
  assert.throws(() => decodeMcpApproval({ ...approval, targets: [{ ...target, execution_mode: 'interactive' }] }))
  const batch = { ...approval, session_ids: ['target', 'other'] }
  const other = { ...target, id: 'other', environment: { cwd: '/other' } }
  assert.equal(decodeMcpApproval({ ...batch, targets: [other, target] }).targets[0]?.environment?.cwd, '/other')
  assert.throws(() => decodeMcpApproval(batch))
  assert.throws(() => decodeMcpApproval({ ...batch, targets: [target, target] }))
  assert.throws(() => decodeMcpApproval({ ...batch, targets: [target, { ...other, environment: undefined }] }))
})
