import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AgentNavigationOptions, AgentNavigationPage } from '#entities/agent'
import { useAgentNavigationIndex } from './useAgentNavigationIndex.ts'

function page(start: number, end: number): AgentNavigationPage {
  return {
    items: Array.from({ length: end - start + 1 }, (_, i) => ({ id: `m${start + i}`, session_id: 'session', sequence: start + i,
      created_at: '2026-11-14T00:00:00Z', question: `提问${start + i}`, truncated: false })),
    has_older: start > 1, has_newer: end < 1000, before_cursor: `before:${start}`, after_cursor: `after:${end}`,
  }
}

describe('导航索引生命周期', () => {
  it('空会话追加首个提问时重新读取，不依赖尚不存在的尾游标', async () => {
    const load = vi.fn().mockResolvedValueOnce({ items: [], has_older: false, has_newer: false }).mockResolvedValue(page(1, 1))
    const { result, rerender } = renderHook(({ version }) => useAgentNavigationIndex(load, version), { initialProps: { version: 'empty' } })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.page?.items).toEqual([])
    rerender({ version: 'first-question' })
    await waitFor(() => expect(result.current.page?.items[0]?.id).toBe('m1'))
    expect(load).toHaveBeenCalledTimes(2)
    expect(load).toHaveBeenLastCalledWith(undefined)
  })

  it.each([false, true])('在途分页后只读取最新正文定位，旧分页成功或失败都不回写：%s', async fail => {
    let finish!: (value: AgentNavigationPage) => void
    let reject!: (error: Error) => void
    const pending = new Promise<AgentNavigationPage>((resolve, failed) => { finish = resolve; reject = failed })
    const load = vi.fn().mockResolvedValueOnce(page(601, 700)).mockReturnValueOnce(pending).mockResolvedValue(page(101, 200))
    const { result } = renderHook(() => useAgentNavigationIndex(load, 'v1'))
    await waitFor(() => expect(result.current.page?.items[0]?.id).toBe('m601'))
    let reading!: Promise<void>
    act(() => { reading = result.current.more('before') })
    await act(async () => { await result.current.locate('m150'); await result.current.locate('m160') })
    expect(load).toHaveBeenCalledTimes(2)
    await act(async () => { if (fail) reject(new Error('late')); else finish(page(501, 600)); await reading })
    await waitFor(() => expect(result.current.page?.items[0]?.id).toBe('m101'))
    expect(load).toHaveBeenCalledTimes(3)
    expect(load).toHaveBeenLastCalledWith({ anchorMessageId: 'm160', limit: 100 })
    expect(result.current.failed).toBe(false)
    expect(result.current.loading).toBe(false)
  })

  it('缓存淘汰后重建游标失败可重试，并继续访问被淘汰的一端', async () => {
    let next = 701
    let fail = true
    const load = vi.fn(async (options?: Omit<AgentNavigationOptions, 'signal'>) => {
      if (options?.anchorMessageId) {
        if (fail) { fail = false; throw new Error('offline') }
        return page(600, 600)
      }
      if (options?.direction === 'after') return page(601, 700)
      const end = next - 1
      next -= 100
      return page(next, end)
    })
    const { result } = renderHook(() => useAgentNavigationIndex(load, 'v1'))
    await waitFor(() => expect(result.current.page?.items[0]?.sequence).toBe(601))
    for (let i = 0; i < 6; i++) await act(async () => { await result.current.more('before') })
    expect(result.current.page?.items).toHaveLength(600)
    expect(result.current.page?.items[599]?.sequence).toBe(600)
    await act(async () => { await result.current.more('after') })
    expect(result.current.failed).toBe(true)
    await act(async () => { await result.current.retry() })
    expect(result.current.failed).toBe(false)
    expect(load).toHaveBeenLastCalledWith({ cursor: 'after:600', direction: 'after', limit: 100 })
    expect(result.current.page?.items[599]?.sequence).toBe(700)
    expect(result.current.page?.items[0]?.sequence).toBe(101)
  })

  it('读取期间发生版本变化，完成后仍追加新提问', async () => {
    let finish!: (value: AgentNavigationPage) => void
    const load = vi.fn().mockImplementationOnce(() => new Promise(resolve => { finish = resolve })).mockResolvedValue(page(101, 101))
    const { result, rerender } = renderHook(({ version }) => useAgentNavigationIndex(load, version), { initialProps: { version: 'v1' } })
    rerender({ version: 'v2' })
    await act(async () => finish({ ...page(1, 100), has_newer: false }))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    expect(result.current.page?.items[100]?.sequence).toBe(101)
  })
})
