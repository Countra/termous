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

test('命令片段授权使用独立变更并拒绝未知级别', async () => {
  const calls: unknown[] = []
  const core = new RemoteCore(async () => { throw new Error('禁止访问真实配置') })
  core.request = async <T,>(_path: string, body?: unknown) => { calls.push(body); return {} as T }
  const editor = new RemotePolicyEditorSession(core)
  await editor.open(1, 'account', 'edit')
  const change = { kind: 'snippets', snippet_access: 'read' }
  await editor.change(1, 'account', 'edit', 4, change)
  await assert.rejects(editor.change(1, 'account', 'edit', 5, { ...change, snippet_access: 'all' }), /remote_invalid_request/)
  await assert.rejects(editor.change(1, 'account', 'edit', 5, { ...change, enabled: true }), /remote_invalid_request/)
  assert.deepEqual(calls.slice(1), [{ generation: 'account', revision: 4, change }])
})

test('桌面自动化授权独立校验，只允许关闭、运行和管理', async () => {
  const core = new RemoteCore(async () => { throw new Error('禁止访问真实配置') })
  core.request = async <T,>() => ({} as T)
  const editor = new RemotePolicyEditorSession(core)
  await editor.open(1, 'account', 'edit')
  const change = (automation_access: unknown, patch = {}) => editor.change(1, 'account', 'edit', 4, { kind: 'automation', automation_access, ...patch })
  for (const value of ['off', 'run', 'manage']) await change(value)
  for (const value of ['read', 'all', true, null]) await assert.rejects(change(value), /remote_invalid_request/)
  await assert.rejects(change('run', { enabled: true }), /remote_invalid_request/)
})

test('设备和项目一起保存，拒绝旧授权参数和不完整的清单', async () => {
  const calls: unknown[] = []
  const core = new RemoteCore(async () => { throw new Error('禁止访问真实配置') })
  core.request = async <T,>(_path: string, body?: unknown) => { calls.push(body); return {} as T }
  const editor = new RemotePolicyEditorSession(core)
  await editor.open(2, 'account', 'edit')
  const selection = { project_ids: ['one', 'two'], device_ids: ['phone', 'tablet'], device_version: 'version' }
  const patch = (data: unknown) => editor.change(2, 'account', 'edit', 4, { kind: 'coding_scope', coding_scope: data })
  await patch(selection)
  assert.deepEqual(calls[calls.length - 1], { generation: 'account', revision: 4, change: { kind: 'coding_scope', coding_scope: selection } })
  const before = calls.length
  for (const invalid of [{ ...selection, role: 'manage' }, { device_ids: [] }, { ...selection, project_ids: null },
    { ...selection, device_ids: ['phone', 'phone'] }, { ...selection, workspace_id: 'untrusted' }]) {
    await assert.rejects(patch(invalid), /remote_invalid_request/)
  }
  await assert.rejects(editor.change(2, 'account', 'edit', 4, { kind: 'coding_revoke', coding_grant: { id: 'legacy' } }), /remote_invalid_request/)
  assert.equal(calls.length, before)
  await patch({ device_ids: [], project_ids: [] })
  assert.equal(calls.length, before + 1)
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
