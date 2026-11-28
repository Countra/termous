import assert from 'node:assert/strict'
import test from 'node:test'
import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { registerStartupIPC } from './startupIPC.ts'

function fixture(writeText: (text: string) => Promise<void>) {
  const handlers = new Map<string, (event: IpcMainInvokeEvent) => unknown>()
  const listeners = new Map<string, unknown>()
  const event = {} as IpcMainInvokeEvent
  const dispose = registerStartupIPC({
    ipcMain: {
      handle: (channel: string, handler: (event: IpcMainInvokeEvent) => unknown) => { handlers.set(channel, handler) },
      removeHandler: (channel: string) => { handlers.delete(channel) },
      on: (channel: string, handler: unknown) => { listeners.set(channel, handler) },
      removeListener: (channel: string) => { listeners.delete(channel) },
    } as unknown as IpcMain,
    clipboard: { writeText },
    isTrustedSplash: value => value === event, isTrustedMain: value => value === event,
    getState: () => { throw new Error('本夹具不读取启动状态') },
    presented() {}, diagnostics: () => 'synthetic-diagnostics', openLogs: async () => {}, exit: async () => {},
  })
  return { handlers, listeners, event, dispose }
}

test('两种诊断复制均等待剪贴板完成，销毁时移除注册', async () => {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const f = fixture(async value => { assert.equal(value, 'synthetic-diagnostics'); await pending })
  let finished = 0
  const operations = ['startup:copy-diagnostics', 'diagnostics:copy-startup'].map(channel =>
    Promise.resolve(f.handlers.get(channel)!(f.event)).then(result => { finished++; return result }))
  await Promise.resolve()
  assert.equal(finished, 0)
  release()
  assert.deepEqual(await Promise.all(operations), [undefined, true])
  f.dispose()
  assert.equal(f.handlers.size, 0)
  assert.equal(f.listeners.size, 0)
})

test('诊断异步失败保留各自错误合同，拒绝不可信调用', async () => {
  let calls = 0
  const f = fixture(async () => { calls++; throw new Error('native_failed') })
  await assert.rejects(Promise.resolve(f.handlers.get('startup:copy-diagnostics')!(f.event)), /native_failed/)
  assert.equal(await f.handlers.get('diagnostics:copy-startup')!(f.event), false)
  await assert.rejects(Promise.resolve(f.handlers.get('startup:copy-diagnostics')!({} as IpcMainInvokeEvent)), /not_allowed/)
  assert.equal(await f.handlers.get('diagnostics:copy-startup')!({} as IpcMainInvokeEvent), false)
  assert.equal(calls, 2)
  f.dispose()
})
