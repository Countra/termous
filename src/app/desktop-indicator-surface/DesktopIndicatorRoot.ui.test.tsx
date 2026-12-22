import type { ReactNode } from 'react'
import { act, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { DesktopIndicatorState } from '#common/contracts'
import DesktopIndicatorRoot from './DesktopIndicatorRoot'

const bridge = vi.hoisted(() => ({ state: vi.fn(), subscribe: vi.fn() }))
vi.mock('#shared/bridge', () => ({ getDesktopIndicatorBridge: () => bridge }))
vi.mock('#app/ui-runtime', () => ({ TermousUiProvider: ({ children }: { children: ReactNode }) => children }))
vi.mock('#features/desktop-control', () => ({
  DesktopIndicator: ({ state }: { state: DesktopIndicatorState }) => <span>{state.badgeOnLeft ? '左' : '右'}</span>,
}))

test.each([false, true])('同一控制快照下换边，迟到的初始化结果不覆盖当前位置（失败：%s）', async failed => {
  const initial: DesktopIndicatorState = {
    role: 'badge', revision: 2, instance_id: 'core', theme: 'dark', language: 'zh-CN', control: null, badgeOnLeft: false,
  }
  let resolve!: (value: DesktopIndicatorState) => void
  let reject!: (error: Error) => void
  bridge.state.mockReturnValue(new Promise<DesktopIndicatorState>((done, fail) => { resolve = done; reject = fail }))
  const stop = vi.fn()
  bridge.subscribe.mockReturnValue(stop)
  const view = render(<DesktopIndicatorRoot />)
  const update = bridge.subscribe.mock.lastCall![0]
  act(() => update({ ...initial, badgeOnLeft: true }))
  await act(async () => { if (failed) reject(new Error('初始化失败')); else resolve(initial) })
  expect(screen.getByText('左')).toBeVisible()
  act(() => update(initial))
  expect(screen.getByText('右')).toBeVisible()
  view.unmount()
  expect(stop).toHaveBeenCalledOnce()
})
