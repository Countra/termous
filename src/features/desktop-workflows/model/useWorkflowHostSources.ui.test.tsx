import { act, renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { HostDesktopSource } from '#common/contracts'
import type { WorkflowGateway } from '#entities/desktop-workflow'
import { useWorkflowHostSources } from './useWorkflowHostSources'

it('首次加载、慢刷新、撤权和重试保持隔离，离开页面后忽略迟到的来源', async () => {
  vi.useFakeTimers()
  const item: HostDesktopSource = { name: '窗口', read_only: false, target: {
    kind: 'host_desktop', instance_id: 'remote', host: { kind: 'window', id: 'w', title: '窗口', generation: 1 },
  } }
  let rejectRefresh!: (reason: Error) => void
  let resolveLate!: (items: HostDesktopSource[]) => void
  const hostSources = vi.fn<NonNullable<WorkflowGateway['hostSources']>>()
    .mockResolvedValueOnce([item]).mockImplementationOnce(() => new Promise((_, reject) => { rejectRefresh = reject }))
    .mockResolvedValueOnce([item]).mockImplementationOnce(() => new Promise(resolve => { resolveLate = resolve }))
  const gateway = { hostSources } as unknown as WorkflowGateway
  const view = renderHook(active => useWorkflowHostSources(gateway, active), { initialProps: true })
  const tick = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    expect(view.result.current.status).toBe('loading')
    await tick(0)
    expect(view.result.current).toEqual({ status: 'ready', sources: [item] })
    await tick(5100)
    expect(view.result.current.status).toBe('ready')
    await tick(5000)
    expect(hostSources).toHaveBeenCalledTimes(2)
    expect(view.result.current).toEqual({ status: 'loading', sources: [item] })
    await act(async () => { rejectRefresh(new Error('remote_resource_forbidden')) })
    expect(view.result.current).toEqual({ status: 'failed', sources: [] })
    await tick(5000)
    expect(view.result.current).toEqual({ status: 'ready', sources: [item] })
    await tick(5000)
    view.rerender(false)
    expect(hostSources.mock.calls[3][0]?.aborted).toBe(true)
    await act(async () => { resolveLate([item]) })
    await tick(10000)
    expect(view.result.current.sources).toEqual([])
    expect(hostSources).toHaveBeenCalledTimes(4)
  } finally {
    view.unmount()
    vi.useRealTimers()
  }
})
