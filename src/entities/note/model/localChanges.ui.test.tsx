import { afterEach, expect, it, vi } from 'vitest'
import { announceNoteChange, watchLocalNoteChanges } from './localChanges'

afterEach(() => vi.unstubAllGlobals())

it('另一窗口仅收到失效信号，重新聚焦可补读，销毁后停止通知', () => {
  const channels = new Set<Channel>()
  const messages: unknown[] = []
  class Channel {
    onmessage?: (event: MessageEvent) => void
    constructor() {channels.add(this)}
    close() {channels.delete(this)}
    postMessage(data: string) {
      messages.push(data)
      for (const peer of channels) if (peer !== this) peer.onmessage?.(new MessageEvent('message', {data}))
    }
  }
  vi.stubGlobal('BroadcastChannel', Channel)
  const refresh = vi.fn()
  const stop = watchLocalNoteChanges(refresh)
  announceNoteChange()
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(messages).toEqual(['changed'])
  window.dispatchEvent(new Event('focus'))
  expect(refresh).toHaveBeenCalledTimes(2)
  stop()
  announceNoteChange()
  window.dispatchEvent(new Event('focus'))
  expect(refresh).toHaveBeenCalledTimes(2)
  expect(channels.size).toBe(0)
})

it('跨窗口通信不可用时保留保存结果，聚焦仍会补读', () => {
  vi.stubGlobal('BroadcastChannel', class {constructor() {throw new DOMException('Unsupported', 'SecurityError')}})
  const refresh = vi.fn()
  const stop = watchLocalNoteChanges(refresh)
  expect(() => announceNoteChange()).not.toThrow()
  window.dispatchEvent(new Event('focus'))
  expect(refresh).toHaveBeenCalledOnce()
  stop()
})
