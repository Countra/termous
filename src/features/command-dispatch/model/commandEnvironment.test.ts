import test from 'node:test'
import assert from 'node:assert/strict'
import type { Session } from '#entities/session'
import { dispatchOptions, environmentDraft, environmentSessionKey, environmentValues } from './commandEnvironment.ts'
import { templateAvailability, templateRequests } from './commandTemplates.ts'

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
  delete linux.ssh_runtime!.tools!.execution_environment
  assert.equal(dispatchOptions('interactive', [linux], contexts), null)
  assert.deepEqual(dispatchOptions('auto', [linux], contexts), {})
})

test('模板按配置去重，按会话独立创建，拒绝错误平台、解释器和失效关联', () => {
  const one = { ...session('one'), ssh_profile_id: 'p' }
  const two = { ...session('two'), ssh_profile_id: 'p' }
  const win = { ...session('win', 'windows'), ssh_profile_id: 'w' }
  const binding = { id: 'link', ssh_profile_id: 'p', revision: 3 }
  const template = { id: 'template', revision: 1, name: 'Build', bindings: [binding],
    platforms: ['linux' as const], variable_names: [] }
  assert.deepEqual(templateAvailability(template, [one, two]), { total: 1, missing: [], reason: '' })
  assert.equal(templateAvailability(template, [one, win]).reason, 'incompatible')
  assert.equal(templateAvailability({ ...template, shell: 'zsh' }, [one]).reason, 'incompatible')
  const stale = [{ ...binding, route_changed: true }]
  assert.equal(templateAvailability({ ...template, bindings: stale }, [one]).reason, 'routeChanged')
  const requests = new Map<string, string>()
  assert.throws(() => templateRequests([one], stale, requests))
  const pair = templateRequests([one, two], [binding], requests)
  assert.deepEqual(pair.map(item => item.preset_id), ['link', 'link'])
  assert.notEqual(pair[0]!.client_request_id, pair[1]!.client_request_id)
  assert.deepEqual(templateRequests([two, one], [binding], requests), [pair[1], pair[0]])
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
