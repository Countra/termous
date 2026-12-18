import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { type PendingRegistration, useRegistrationWatch } from './useRegistrationWatch'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('验证进度串行复核，退出注册后忽略迟到的成功响应', async () => {
  vi.useFakeTimers()
  const pending = { receipt: 'receipt', email: 'test@example.test', expiresAt: Date.now() + 60_000 }
  let resolve!: (verified: boolean) => void
  const check = vi.fn<(receipt: string, signal: AbortSignal) => Promise<boolean>>()
    .mockReturnValue(new Promise<boolean>(done => { resolve = done }))
  const finish = vi.fn()
  const { unmount } = renderHook(() => useRegistrationWatch(pending, check, finish))
  await vi.advanceTimersByTimeAsync(5000)
  window.dispatchEvent(new Event('focus'))
  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(2000)
  expect(check).toHaveBeenCalledTimes(1)
  expect(check.mock.calls[0]?.[0]).toBe(pending.receipt)
  unmount()
  expect(check.mock.calls[0]?.[1].aborted).toBe(true)
  resolve(true)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(finish).not.toHaveBeenCalled()
  expect(check).toHaveBeenCalledTimes(1)
})

test('离线请求结束前恢复网络，多次唤醒只补查一次且不会并发', async () => {
  vi.useFakeTimers()
  const pending = { receipt: 'receipt', email: 'test@example.test', expiresAt: Date.now() + 60_000 }
  let reject!: (error: Error) => void
  const check = vi.fn().mockReturnValueOnce(new Promise<boolean>((_, fail) => { reject = fail })).mockResolvedValue(true)
  const finish = vi.fn()
  renderHook(() => useRegistrationWatch(pending, check, finish))
  await vi.advanceTimersByTimeAsync(5000)
  window.dispatchEvent(new Event('online'))
  window.dispatchEvent(new Event('focus'))
  reject(new Error('offline'))
  await vi.advanceTimersByTimeAsync(1999)
  expect(check).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(finish).toHaveBeenCalledExactlyOnceWith(true)
  expect(check).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

test('无回执和窗口隐藏时不查询，恢复后失败退避，到期停止', async () => {
  vi.useFakeTimers()
  const check = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(false)
  const finish = vi.fn()
  const { rerender } = renderHook(({ pending }: { pending?: PendingRegistration }) => useRegistrationWatch(pending, check, finish), { initialProps: {} })
  await vi.advanceTimersByTimeAsync(5000)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  rerender({ pending: { receipt: 'receipt', email: 'test@example.test', expiresAt: Date.now() + 40_000 } })
  await vi.advanceTimersByTimeAsync(5000)
  expect(check).not.toHaveBeenCalled()
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(29_999)
  expect(check).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(check).toHaveBeenCalledTimes(2)
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  expect(finish).toHaveBeenCalledExactlyOnceWith(false)
  expect(check).toHaveBeenCalledTimes(2)
})
