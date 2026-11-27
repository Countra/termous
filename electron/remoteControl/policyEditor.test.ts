import assert from 'node:assert/strict'
import test from 'node:test'
import { RemoteCore } from './core.ts'
import { RemotePolicyEditorSession } from './policyEditor.ts'

test('端口转发只提交选择增减，主机继续支持更新授权', async () => {
  const calls: unknown[] = []
  const core = new RemoteCore(async () => { throw new Error('禁止访问真实配置') })
  core.request = async <T,>(_path: string, body?: unknown) => { calls.push(body); return {} as T }
  const editor = new RemotePolicyEditorSession(core)
  await editor.open(1, 'account', 'edit')
  await editor.change(1, 'account', 'edit', 4, { kind: 'forwarding', add: ['ssh-one'], remove: ['ssh-two'] })
  await assert.rejects(editor.change(1, 'account', 'edit', 5, { kind: 'forwarding', reauthorize: ['ssh-one'] }), /remote_invalid_request/)
  await editor.change(1, 'account', 'edit', 5, { kind: 'hosts', reauthorize: ['host-one'] })
  assert.deepEqual(calls.slice(1), [
    { generation: 'account', revision: 4, change: { kind: 'forwarding', add: ['ssh-one'], remove: ['ssh-two'] } },
    { generation: 'account', revision: 5, change: { kind: 'hosts', reauthorize: ['host-one'] } },
  ])
})

test('项目批量授权严格区分应用与撤销参数，支持按原授权 ID 撤销旧目录', async () => {
  const calls: unknown[] = []
  const core = new RemoteCore(async () => { throw new Error('禁止访问真实配置') })
  core.request = async <T,>(_path: string, body?: unknown) => { calls.push(body); return {} as T }
  const editor = new RemotePolicyEditorSession(core)
  await editor.open(2, 'account', 'edit')
  const selection = { project_ids: ['one', 'two'], device_ids: ['phone', 'tablet'] }
  const patch = (kind: string, data: unknown) => editor.change(2, 'account', 'edit', 4, { kind, coding_selection: data })
  for (const role of ['view', 'collaborate', 'manage']) {
    await patch('coding_apply', { ...selection, role })
    assert.deepEqual(calls[calls.length - 1], { generation: 'account', revision: 4, change: { kind: 'coding_apply', coding_selection: { ...selection, role } } })
  }
  const before = calls.length
  for (const invalid of [{ ...selection, role: 'admin' }, { ...selection, project_ids: [], role: 'view' },
    { ...selection, device_ids: ['phone', 'phone'], role: 'manage' }, { ...selection, role: 'view', workspace_id: 'untrusted' }]) {
    await assert.rejects(patch('coding_apply', invalid), /remote_invalid_request/)
  }
  await assert.rejects(patch('coding_remove', { ...selection, role: 'view' }), /remote_invalid_request/)
  assert.equal(calls.length, before)
  await patch('coding_remove', selection)
  await editor.change(2, 'account', 'edit', 4, { kind: 'coding_revoke', coding_grant: { id: 'legacy' } })
  assert.equal(calls.length, before + 2)
})

test('授权接受原生 Codex 来源，自动启动只允许在收件箱和执行授权同时开启时提交', async () => {
  const requests: unknown[] = []
  const core = new RemoteCore(async () => { throw new Error('禁止访问真实配置') })
  core.request = async <T,>(path: string, body?: unknown): Promise<T> => { requests.push({path,body}); return {} as T }
  const editor = new RemotePolicyEditorSession(core)
  await editor.open(1,'account','edit')
  const grant = {device_id:'device',project_id:'project',directory_id:'dir',engine_id:'codex',source_id:'codex:'+'a'.repeat(64),
    remote:false,inbox:true,execute:true,approve:false,auto_connect:true}
  await editor.change(1,'account','edit',0,{kind:'coding_share',coding_grant:grant})
  await assert.rejects(editor.change(1,'account','edit',1,{kind:'coding_share',coding_grant:{...grant,execute:false}}),/remote_invalid_request/)
  assert.equal(requests.length, 2)
})

test('原生目录句柄绑定窗口和编辑会话，关闭后不能派发写入', async () => {
  const calls: unknown[] = []
  const core = new RemoteCore(async () => { throw new Error('禁止访问真实配置') })
  core.request = async <T,>(path: string, body?: unknown): Promise<T> => { calls.push({ path, body }); return {} as T }
  const editor = new RemotePolicyEditorSession(core)
  await editor.open(1, 'account', 'first')
  let resolve!: (path: string) => void
  const selecting = editor.select(1, 'account', 'first', () => new Promise<string>(done => { resolve = done }))
  editor.close(1, 'first'); resolve('D:\\fixture')
  await assert.rejects(selecting, /remote_editor_closed/)
  await editor.open(1, 'account', 'second')
  const selection = await editor.select(1, 'account', 'second', async () => 'D:\\fixture')
  await assert.rejects(editor.change(2, 'account', 'second', 0, { kind: 'directory_add', selection, write: true }), /remote_editor_closed/)
  await assert.rejects(editor.change(1, 'account', 'second', 0, { kind: 'directory_add', path: 'D:\\other', write: true }), /remote_invalid_request/)
  await editor.change(1, 'account', 'second', 0, { kind: 'directory_add', selection, write: true })
  assert.deepEqual(calls[calls.length - 1], { path: '/remote-control/policy', body: { generation: 'account', revision: 0, change: { kind: 'directory_add', path: 'D:\\fixture', write: true } } })
  await assert.rejects(editor.change(1, 'account', 'second', 0, { kind: 'directory_add', selection, write: true }), /remote_invalid_request/)
  assert.equal(calls.length, 3)
})
