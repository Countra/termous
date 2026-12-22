import assert from 'node:assert/strict'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import type { IpcMainInvokeEvent } from 'electron'
import { desktopPermissionChannels } from '#common/contracts'
import { createPermissionChannel } from './channel.ts'
import { registerDesktopPermissions } from './ipc.ts'

function channel(timeout = 1000) {
  const stdin = new PassThrough()
  const response = new PassThrough()
  const requests: { id: string; action: string; input: boolean }[] = []
  stdin.on('data', bytes => requests.push(JSON.parse(bytes.toString())))
  const child = Object.assign(new EventEmitter(), {
    stdin, stdio: [stdin, null, null, response],
  }) as unknown as ChildProcessWithoutNullStreams
  const inspect = createPermissionChannel(child, timeout)
  assert.ok(inspect)
  return { inspect, child, response, requests }
}

test('授权管道先静默握手，单飞检查并按编号解析分段回执', async () => {
  const { inspect, requests, response, child } = channel()
  assert.equal((await inspect('request_screen', true)).error, 'unsupported')
  const requestsInFlight = [inspect('check', true), inspect('check', false)]
  assert.equal(requests.length, 1)
  assert.equal((await inspect('request_input', true)).error, 'busy')
  const reply = { screen: 'allowed', input: 'allowed', captureDenied: true }
  response.write(JSON.stringify({ ...reply, id: 'stale' }) + '\n')
  const line = JSON.stringify({ id: requests[0].id, ...reply, extra: 'not-forwarded' }) + '\n'
  response.write(line.slice(0, 24))
  response.write(line.slice(24))
  assert.deepEqual(await Promise.all(requestsInFlight), [reply, reply])
  const request = inspect('request_screen', true)
  assert.equal(requests[1].action, 'request_screen')
  child.emit('exit')
  assert.equal((await request).error, 'unavailable')
  assert.equal((await inspect('check', true)).error, 'unavailable')
})

test('旧检查超时后迟到响应不授予申请能力，异常回执关闭管道', async () => {
  const { inspect, response, requests } = channel(10)
  assert.equal((await inspect('check', false)).error, 'timeout')
  response.write(JSON.stringify({ id: requests[0].id, screen: 'allowed', input: 'unchecked' }) + '\n')
  assert.equal((await inspect('request_screen', true)).error, 'unsupported')
  const next = inspect('check', true)
  response.write('x'.repeat(1025))
  assert.equal((await next).error, 'unavailable')
})

test('系统弹窗超时后仍禁止重复申请，收到对应回执再释放', async () => {
  const { inspect, response, requests } = channel(10)
  const check = inspect('check', true)
  const reply = { screen: 'denied', input: 'denied' }
  response.write(JSON.stringify({ id: requests[0].id, ...reply }) + '\n')
  await check
  assert.equal((await inspect('request_screen', true)).error, 'timeout')
  assert.equal((await inspect('request_input', true)).error, 'busy')
  response.write(JSON.stringify({ id: requests[1].id, ...reply }) + '\n')
  const next = inspect('check', true)
  response.write(JSON.stringify({ id: requests[2].id, ...reply }) + '\n')
  assert.deepEqual(await next, reply)
})

test('只有可信且聚焦的本机主窗口能发起请求和打开固定设置面板', async () => {
  const listeners = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>()
  const calls: string[] = []
  let trusted = false
  let focused = true
  const event = { sender: { isDestroyed: () => false } } as IpcMainInvokeEvent
  registerDesktopPermissions({
    ipc: { handle: (channel, handler) => { listeners.set(channel, handler) } },
    shell: {
      async openExternal(url) { calls.push(url) },
      async openPath(path) { calls.push(path); return '' },
    },
    trusted: () => trusted,
    focused: () => focused,
    inspect: async action => { calls.push(action); return { screen: 'allowed', input: 'denied' } },
  })
  const inspect = listeners.get(desktopPermissionChannels.inspect)!
  const open = listeners.get(desktopPermissionChannels.openSettings)!
  await inspect(event, 'request_screen', true)
  assert.equal(await open(event, 'input'), false)
  trusted = true
  await inspect(event, 'request_screen', 'yes')
  await inspect(event, 'check_all', true)
  assert.equal(await open(event, 'https://example.invalid'), false)
  focused = false
  await inspect(event, 'request_input', true)
  await inspect(event, 'recheck', true)
  assert.equal(await open(event, 'screen'), false)
  assert.deepEqual(calls, [])
  await inspect(event, 'check', false)
  focused = true
  await inspect(event, 'recheck', true)
  await inspect(event, 'request_input', true)
  assert.equal(await open(event, 'input'), true)
  assert.deepEqual(calls, ['check', 'recheck', 'request_input', 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'])
})

test('主窗口异步等待期间销毁，回执不携带状态且不再启动设置应用', async () => {
  const listeners = new Map<string, (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown>()
  let destroyed = false
  const event = { sender: { isDestroyed: () => destroyed } } as IpcMainInvokeEvent
  let opened = false
  registerDesktopPermissions({
    ipc: { handle: (channel, handler) => { listeners.set(channel, handler) } },
    shell: {
      async openExternal() { throw new Error('unsupported') },
      async openPath() { opened = true; return '' },
    },
    trusted: () => true,
    focused: () => true,
    inspect: async () => ({ screen: 'allowed', input: 'denied' }),
  })
  const checking = listeners.get(desktopPermissionChannels.inspect)!(event, 'check', true)
  const opening = listeners.get(desktopPermissionChannels.openSettings)!(event, 'screen')
  destroyed = true
  assert.deepEqual(await checking, { screen: 'unavailable', input: 'unavailable', error: 'unavailable' })
  assert.equal(await opening, false)
  assert.equal(opened, false)
})
