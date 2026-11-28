import assert from 'node:assert/strict'
import test from 'node:test'
import type { IpcMainInvokeEvent } from 'electron'
import { textClipboardChannels as channels } from '../../common/contracts/system-clipboard.ts'
import { registerTextClipboardIPC, type TextClipboard } from './text-ipc.ts'

function fixture(clipboard: TextClipboard) {
  const handlers = new Map<string, (event: IpcMainInvokeEvent, value?: unknown) => Promise<unknown>>()
  let destroyed = false
  const event = { sender: { isDestroyed: () => destroyed } } as unknown as IpcMainInvokeEvent
  const dispose = registerTextClipboardIPC({
    ipcMain: {
      handle: (channel, handler) => { handlers.set(channel, handler) },
      removeHandler: channel => { handlers.delete(channel) },
    },
    clipboard, trusted: value => value === event,
  })
  return { handlers, event, dispose, destroy: () => { destroyed = true } }
}

test('文本写入等待原生完成，空文本和长文本不裁剪', async () => {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const values: string[] = []
  const f = fixture({ readText: async () => values[values.length - 1] ?? '', writeText: async text => { values.push(text); await pending } })
  const text = '中文\n🙂'.repeat(4096)
  let finished = false
  const writing = f.handlers.get(channels.write)!(f.event, text).then(result => { finished = true; return result })
  await Promise.resolve()
  assert.equal(finished, false)
  release()
  assert.equal(await writing, true)
  assert.equal(await f.handlers.get(channels.read)!(f.event), text)
  assert.equal(await f.handlers.get(channels.write)!(f.event, ''), true)
  assert.equal(await f.handlers.get(channels.read)!(f.event), '')
  f.dispose()
  assert.equal(f.handlers.size, 0)
})

test('不可信或销毁的发送者、非法参数不能访问原生剪贴板', async () => {
  let calls = 0
  const f = fixture({ readText: async () => { calls++; return '' }, writeText: async () => { calls++ } })
  for (const handler of f.handlers.values()) await assert.rejects(handler({} as IpcMainInvokeEvent, 'text'), /SENDER_INVALID/)
  for (const value of [undefined, null, 1, {}, ['text']]) await assert.rejects(f.handlers.get(channels.write)!(f.event, value), /TEXT_INVALID/)
  f.destroy()
  for (const handler of f.handlers.values()) await assert.rejects(handler(f.event, 'text'), /SENDER_INVALID/)
  assert.equal(calls, 0)
  f.dispose()
})

test('原生异步读写失败向调用方传播', async () => {
  const failure = new Error('native_clipboard_failed')
  const f = fixture({ readText: async () => { throw failure }, writeText: async () => { throw failure } })
  for (const handler of f.handlers.values()) await assert.rejects(handler(f.event, 'text'), failure)
  f.dispose()
})
