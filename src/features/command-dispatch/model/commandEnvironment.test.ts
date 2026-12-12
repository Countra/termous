import test from 'node:test'
import assert from 'node:assert/strict'
import type { Session } from '#entities/session'
import { dispatchOptions, environmentDraft, environmentSessionKey, environmentValues } from './commandEnvironment.ts'

function session(id: string, platform = 'linux'): Session {
  return { id, kind: 'ssh', origin: 'app', status: 'connected', started_at: '1', pty_cols: 80, pty_rows: 24,
    ssh_runtime: { platform, status: 'ready', directory_follow: false, linux_tools: false, isolated_command: platform === 'windows',
      tools: { inventory: false, aliases: false, crontab: false, docker: false, services: false, firewall: false,
        command_mode: platform === 'linux' ? 'interactive' : 'isolated', supports_isolated: true,
        execution_environment: true, shells: platform === 'linux' ? ['sh', 'bash'] : ['powershell'] } } }
}

test('未指定方式保留原行为，显式环境绑定精确会话和连接，不补齐缺失目标', () => {
  const linux = session('a')
  const windows = session('b', 'windows')
  const a = { session_id: 'a', context_id: 'one' }
  const b = { session_id: 'b', context_id: 'two' }
  const contexts = new Map([[environmentSessionKey(linux), a]])
  assert.deepEqual(dispatchOptions('auto', [linux, windows], contexts), {})
  assert.deepEqual(dispatchOptions('isolated', [linux, windows], contexts), { execution_mode: 'isolated' })
  assert.equal(dispatchOptions('interactive', [linux, windows], contexts), null)
  assert.equal(dispatchOptions('configured', [linux, windows], contexts), null)
  assert.deepEqual(dispatchOptions('configured', [linux], contexts), { execution_mode: 'isolated', context_id: 'one' })
  contexts.set(environmentSessionKey(windows), b)
  assert.deepEqual(dispatchOptions('configured', [windows, linux], contexts), { execution_mode: 'isolated', target_contexts: [b, a] })
  assert.equal(dispatchOptions('configured', [{ ...linux, connected_at: '2' }], contexts), null)
  assert.equal(dispatchOptions('configured', [{ ...linux, ssh_profile_id: 'changed' }], contexts), null)
  assert.equal(dispatchOptions('isolated', [{ ...linux, ssh_runtime: undefined }], contexts), null)
  linux.ssh_runtime!.tools!.execution_environment = false
  assert.equal(dispatchOptions('isolated', [linux], contexts), null)
  assert.equal(dispatchOptions('configured', [linux], contexts), null)
  assert.deepEqual(dispatchOptions('interactive', [linux], contexts), { execution_mode: 'interactive' })
})

test('按远端系统检查绝对目录、解释器、大小写重复变量及多字节值边界', () => {
  const linux = session('a')
  const windows = session('b', 'windows')
  const draft = environmentDraft({ env: { EnvName: 'value=1', ENVNAME: '' } })
  assert.equal(environmentValues(draft, windows), 'invalidVariable')
  assert.deepEqual(environmentValues(draft, linux), { cwd: '', shell: '', env: { EnvName: 'value=1', ENVNAME: '' }, path_entries: [] })
  assert.equal(environmentValues({ ...draft, cwd: '../tmp' }, linux), 'invalidCwd')
  assert.equal(environmentValues({ ...draft, shell: 'powershell' }, linux), 'invalidShell')
  assert.equal(environmentValues({ ...draft, paths: '/usr/bin:/bin' }, linux), 'invalidPaths')
  assert.equal(environmentValues(environmentDraft({ env: { TEST: '长'.repeat(1366) } }), linux), 'invalidValue')
  assert.equal(environmentValues(environmentDraft({ env: { TEST: 'one\ntwo' } }), linux), 'invalidValue')
  assert.equal(environmentValues(environmentDraft({ env: { PATH: 'value' } }), linux), 'invalidVariable')
})
