import { expect, test, vi } from 'vitest'
import type { RemoteCodingScopeView, RemotePolicyEditor, RemotePolicyReceipt, RemoteResult } from '#common/contracts'
import { deferred, ok, policyGateway } from '../../../test/remotePolicyEditor'
import { codingScopeItemKey, PolicyEditor } from './policyEditor'

const codingView: RemotePolicyEditor = {
  policy: { access_mode: 'custom', revision: 4, enabled: true, hosts: [], directories: [] },
  hosts: [], desktops: [],
  coding_scope: { device_ids: ['phone'], project_ids: ['one'], device_version: 'trust-1', legacy: false },
}

function codingReceipt(revision: number, scope: RemoteCodingScopeView) {
  return ok({ policy: { ...codingView.policy, revision }, coding_scope: scope, cleanup_pending: false, reconnect_desktop: false })
}

test('设备和项目快速连续勾选，以每笔回执确认的范围继续保存', async () => {
  const first = deferred<RemoteResult<RemotePolicyReceipt>>()
  const { api } = policyGateway({}, {
    editPolicy: vi.fn(async () => ok(codingView)),
    changePolicy: vi.fn().mockReturnValueOnce(first.promise)
      .mockImplementation(async (_generation, _editor, revision, change) => codingReceipt(revision + 1, { ...change.coding_scope, legacy: false })),
  })
  const editor = new PolicyEditor(api, 'account')
  await editor.open()
  editor.change({ kind: 'coding_scope_item', list: 'device_ids', id: 'pad', checked: true })
  editor.change({ kind: 'coding_scope_item', list: 'project_ids', id: 'two', checked: true })
  editor.change({ kind: 'coding_scope_item', list: 'device_ids', id: 'pad', checked: false })
  expect(api.changePolicy).toHaveBeenCalledTimes(1)
  expect(editor.snapshot().pending).toEqual(new Set([codingScopeItemKey('device_ids', 'pad'), codingScopeItemKey('project_ids', 'two')]))
  expect(editor.snapshot().view?.coding_scope).toMatchObject({ device_ids: ['phone', 'pad'], project_ids: ['one', 'two'] })

  first.resolve(codingReceipt(5, { ...codingView.coding_scope!, device_ids: ['pad'] }))
  await vi.waitFor(() => expect(editor.snapshot().pending.size).toBe(0))
  expect(vi.mocked(api.changePolicy!).mock.calls[1].slice(2)).toEqual([5, {
    kind: 'coding_scope', coding_scope: { device_ids: ['pad'], project_ids: ['one', 'two'], device_version: 'trust-1' },
  }])
  expect(editor.snapshot().view?.coding_scope?.device_ids).toEqual(['pad'])
  editor.dispose()
})

test('设备名单变化后重新读取，取消基于旧名单等待提交的勾选', async () => {
  const first = deferred<RemoteResult<RemotePolicyReceipt>>()
  const scope = { ...codingView.coding_scope!, device_ids: [], device_version: 'trust-2' }
  const refreshed = { ...codingView, policy: { ...codingView.policy, revision: 5 }, coding_scope: scope }
  const { api } = policyGateway({}, {
    editPolicy: vi.fn().mockResolvedValueOnce(ok(codingView)).mockResolvedValueOnce(ok(refreshed)),
    changePolicy: vi.fn(() => first.promise),
  })
  const editor = new PolicyEditor(api, 'account')
  await editor.open()
  editor.change({ kind: 'coding_scope_item', list: 'device_ids', id: 'phone', checked: false })
  editor.change({ kind: 'coding_scope_item', list: 'project_ids', id: 'two', checked: true })
  first.resolve(codingReceipt(5, scope))
  await vi.waitFor(() => expect(api.editPolicy).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(editor.snapshot().blocked).toBe(false))
  expect(api.changePolicy).toHaveBeenCalledTimes(1)
  expect(editor.snapshot().view?.coding_scope).toEqual(scope)
  expect(editor.snapshot().notice?.reason).toEqual({ code: 'remote_policy_changed' })
  editor.dispose()
})

test('串行提交保留后续选择，使用已确认 revision，且阻止重复点击', async () => {
  const pending = deferred<RemoteResult<RemotePolicyReceipt>>()
  const gateway = policyGateway({}, { changePolicy: vi.fn().mockReturnValueOnce(pending.promise).mockImplementation(async (_g, _e, revision, change) => gateway.apply(revision, change)) })
  const editor = new PolicyEditor(gateway.api, 'account')
  await editor.open()
  editor.change({ kind: 'hosts', add: ['build'] })
  editor.change({ kind: 'desktops', add: ['rdp'] })
  editor.change({ kind: 'desktops', add: ['rdp'] })
  expect(gateway.api.changePolicy).toHaveBeenCalledTimes(1)
  expect(editor.snapshot().view?.policy.hosts?.[0].connections).toContainEqual({ id: 'rdp', kind: 'desktop' })
  expect(editor.close()).toBe(false)
  pending.resolve(gateway.apply(4, { kind: 'hosts', add: ['build'] }))
  await vi.waitFor(() => expect(gateway.api.changePolicy).toHaveBeenCalledTimes(2))
  expect(vi.mocked(gateway.api.changePolicy!).mock.calls[1][2]).toBe(5)
  await vi.waitFor(() => expect(editor.snapshot().pending.size).toBe(0))
  expect(editor.close()).toBe(true)
})

test.each(['remote_policy_changed', 'remote_request_failed', 'remote_operation_failed'])('失败补读但不重放，也不派发后续授权：%s', async code => {
  const pending = deferred<RemoteResult<RemotePolicyReceipt>>()
  const { api } = policyGateway({}, { changePolicy: vi.fn(() => pending.promise) })
  const editor = new PolicyEditor(api, 'account'); await editor.open()
  editor.change({ kind: 'hosts', add: ['build'] }); editor.change({ kind: 'agent', enabled: true })
  pending.resolve({ ok: false, code, uncertain: code === 'remote_request_failed' })
  await vi.waitFor(() => expect(api.editPolicy).toHaveBeenCalledTimes(2))
  expect(api.changePolicy).toHaveBeenCalledTimes(1)
  expect(editor.snapshot().view?.policy.agent_enabled).toBe(false)
  expect(editor.snapshot().notice).toBeDefined()
  editor.dispose()
})

test('关闭和重新打开隔离较早查询，原生目录结果不能在卸载后提交', async () => {
  const old = deferred<RemoteResult<RemotePolicyEditor>>()
  const pick = deferred<RemoteResult<string | null>>()
  const { api } = policyGateway({}, { selectPolicyDirectory: vi.fn(() => pick.promise) })
  const fresh = api.editPolicy!
  api.editPolicy = vi.fn().mockReturnValueOnce(old.promise).mockImplementation(fresh)
  const editor = new PolicyEditor(api, 'account')
  const opening = editor.open(); editor.dispose(); await editor.open()
  old.resolve(ok({ policy: { revision: 0, enabled: false, hosts: [], directories: [] }, hosts: [], desktops: [] })); await opening
  expect(editor.snapshot().view?.policy.revision).toBe(4)
  const selecting = editor.directory(true); editor.dispose(); pick.resolve(ok('selection')); await selecting
  expect(api.changePolicy).not.toHaveBeenCalled()
})

test('结果不确定且补读失败时暂停编辑，保留已确认快照', async () => {
  const { api } = policyGateway()
  vi.mocked(api.editPolicy!).mockResolvedValueOnce(ok({ policy: { revision: 4, enabled: true, hosts: [], directories: [] }, hosts: [], desktops: [] })).mockResolvedValue({ ok: false as const, code: 'remote_unavailable' })
  api.changePolicy = vi.fn(async () => ({ ok: false as const, code: 'remote_request_failed', uncertain: true }))
  const editor = new PolicyEditor(api, 'account'); await editor.open(); editor.change({ kind: 'agent', enabled: true })
  await vi.waitFor(() => expect(api.editPolicy).toHaveBeenCalledTimes(2))
  expect(editor.snapshot().blocked).toBe(true)
  expect(editor.snapshot().view?.policy.revision).toBe(4)
  editor.change({ kind: 'agent', enabled: true }); expect(api.changePolicy).toHaveBeenCalledTimes(1)
  editor.dispose()
})

test('写入失败补读后，迟到的目录选择不会继续派发授权', async () => {
  const pick = deferred<RemoteResult<string | null>>()
  const { api } = policyGateway({}, {
    selectPolicyDirectory: vi.fn(() => pick.promise),
    changePolicy: vi.fn(async () => ({ ok: false as const, code: 'remote_policy_changed' })),
  })
  const editor = new PolicyEditor(api, 'account')
  await editor.open()
  const selecting = editor.directory(true)
  editor.change({ kind: 'agent', enabled: true })
  await vi.waitFor(() => expect(api.editPolicy).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(editor.snapshot().blocked).toBe(false))
  pick.resolve(ok('old-selection'))
  await selecting
  expect(api.changePolicy).toHaveBeenCalledTimes(1)
  expect(editor.snapshot().picking).toBe(false)
  editor.dispose()
})
