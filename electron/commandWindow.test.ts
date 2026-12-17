import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { WebContents } from 'electron'
import { createCommandWindowOwner } from './commandWindow.ts'

test('窗口实例按主文档隔离，崩溃、刷新和关闭仅回收各自的上下文', async t => {
  const requests: RequestInit[] = []
  t.mock.method(globalThis, 'fetch', async (_url: URL, init: RequestInit) => {
    requests.push(init)
    return new Response(null, { status: 204 })
  })
  const identify = createCommandWindowOwner(() => assert.fail('回收失败'))
  const config = { apiBaseUrl: 'http://core.test', apiToken: 'fixture' }
  const first = new EventEmitter() as WebContents
  const second = new EventEmitter() as WebContents
  const one = identify(first, config)
  assert.equal(identify(first, config), one)
  assert.notEqual(identify(second, config), one)
  first.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  first.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  assert.equal(requests.length, 0)
  first.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.equal(identify(first, config), one)
  assert.equal(requests.length, 0)
  first.emit('did-navigate')
  assert.equal(requests[0]?.method, 'DELETE')
  assert.equal(new Headers(requests[0]?.headers).get('X-Termous-Window-ID'), one)
  assert.notEqual(identify(first, config), one)
  first.emit('render-process-gone')
  first.emit('destroyed')
  second.emit('destroyed')
  assert.equal(requests.length, 3)
})

test('同一主文档更换 Core 时旧窗口只在原 Core 回收，新窗口标识独立', t => {
  const requests: { origin: string; owner: string | null }[] = []
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    requests.push({ origin: url.origin, owner: new Headers(init.headers).get('X-Termous-Window-ID') })
    return new Response(null, { status: 204 })
  })
  const identify = createCommandWindowOwner(() => assert.fail('回收失败'))
  const sender = new EventEmitter() as WebContents
  const config = { apiBaseUrl: 'http://first.test', apiToken: 'fixture' }
  const first = identify(sender, config)
  config.apiBaseUrl = 'http://second.test'
  const second = identify(sender, config)
  assert.notEqual(first, second)
  sender.emit('destroyed')
  assert.deepEqual(requests, [
    { origin: 'http://first.test', owner: first }, { origin: 'http://second.test', owner: second },
  ])
})
