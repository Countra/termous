import { fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { useRafResizablePanelWidth } from '#shared/hooks'
import { SidebarResizeHandle } from './SidebarResizeHandle'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const storageKey = 'termous.test.sidebar-width'

afterEach(() => localStorage.removeItem(storageKey))

function Fixture({ maxWidth, defaultWidth = 252, enabled = true }: {
  maxWidth: number
  defaultWidth?: number
  enabled?: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const resize = useRafResizablePanelWidth({ storageKey, defaultWidth, minWidth: 210, maxWidth,
    side: 'left', targetRef: root, cssVariableName: '--workspace-sidebar-width', enabled })
  return <div ref={root}><aside id="sessions" />{enabled && <SidebarResizeHandle controls="sessions" resize={resize} />}</div>
}

test('临时宽度上限保留已保存的宽度，复位后跟随默认宽度', () => {
  localStorage.setItem(storageKey, '432')
  const view = render(<Fixture maxWidth={320} />)
  const handle = screen.getByRole('separator', { name: 'app.resizeSidebar' })
  expect(handle).toHaveAttribute('aria-valuenow', '320')
  expect(handle).toHaveAttribute('aria-controls', 'sessions')
  fireEvent.keyDown(handle, { key: 'ArrowRight' })
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 320 })
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 350 })
  fireEvent.pointerUp(window, { pointerId: 1 })
  expect(localStorage.getItem(storageKey)).toBe('432')

  view.rerender(<Fixture maxWidth={480} />)
  expect(handle).toHaveAttribute('aria-valuenow', '432')
  fireEvent.keyDown(handle, { key: 'ArrowLeft' })
  expect(localStorage.getItem(storageKey)).toBe('408')
  view.unmount()

  const reopened = render(<Fixture maxWidth={480} />)
  const restored = screen.getByRole('separator')
  expect(restored).toHaveAttribute('aria-valuenow', '408')
  fireEvent.doubleClick(restored)
  expect(restored).toHaveAttribute('aria-valuenow', '252')
  reopened.rerender(<Fixture maxWidth={400} defaultWidth={232} />)
  expect(restored).toHaveAttribute('aria-valuenow', '232')
})

test('收起侧栏时释放进行中的拖动并保留上次确认的宽度', () => {
  localStorage.setItem(storageKey, '320')
  const view = render(<Fixture maxWidth={480} />)
  fireEvent.pointerDown(screen.getByRole('separator'), { button: 0, pointerId: 1, clientX: 320 })
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 370 })
  expect(document.body).toHaveAttribute('data-panel-resizing', 'true')

  view.rerender(<Fixture maxWidth={480} enabled={false} />)
  fireEvent.pointerUp(window, { pointerId: 1 })
  expect(document.body).not.toHaveAttribute('data-panel-resizing')
  expect(localStorage.getItem(storageKey)).toBe('320')
  view.rerender(<Fixture maxWidth={480} />)
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '320')
})
