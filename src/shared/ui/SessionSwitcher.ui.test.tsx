import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { SquareTerminal } from 'lucide-react'
import { expect, it, vi } from 'vitest'
import { SessionSwitcher, type SessionSwitcherItem } from './SessionSwitcher'

const currentItem: SessionSwitcherItem = {
  id: 'primary',
  title: '运维网关',
  icon: <SquareTerminal size={18} />,
  detail: '运维网关',
  context: '本机创建',
  status: 'connected',
  statusLabel: '已连接',
}
const label = '会话列表'

it('在列表中标记当前会话，并通过键盘切换可用会话', async () => {
  const onSelectSession = vi.fn<(id: string) => void>()
  render(
    <SessionSwitcher
      items={[
        currentItem,
        { id: 'next', title: '远程测试', detail: '发布专用', context: '远控创建的会话',
          icon: <img src="/icons/preview-host" alt="" />, status: 'waiting_host_trust', statusLabel: '等待确认指纹' },
        { ...currentItem, id: 'closing', title: '正在关闭的会话', status: 'closing', statusLabel: '正在关闭', disabled: true },
      ]}
      label={label}
      activeId={currentItem.id}
      onSelect={onSelectSession}
    />,
  )

  const trigger = screen.getByRole('button', { name: label })
  fireEvent.click(trigger)

  const current = await screen.findByRole('menuitemradio', { name: /^运维网关/ })
  expect(current).toHaveAttribute('aria-checked', 'true')
  expect(within(current).getByTitle('运维网关 · 本机创建')).toHaveTextContent('运维网关·本机创建')
  expect(current.querySelector('.lucide-square-terminal')).not.toBeNull()
  const closing = screen.getByRole('menuitemradio', { name: /^正在关闭的会话/ })
  expect(closing).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(closing)
  expect(onSelectSession).not.toHaveBeenCalled()

  const next = screen.getByRole('menuitemradio', { name: /^远程测试/ })
  expect(within(next).getByTitle('发布专用 · 远控创建的会话')).toHaveTextContent('发布专用·远控创建的会话')
  expect(next.querySelector('img')).toHaveAttribute('src', '/icons/preview-host')
  expect(next).toHaveTextContent('等待确认指纹')
  fireEvent.keyDown(next, { key: 'Enter', keyCode: 13, which: 13 })
  expect(onSelectSession).toHaveBeenCalledExactlyOnceWith('next')
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger).toHaveFocus()
})

it('最后一条会话关闭后收起列表，新会话出现时恢复为关闭状态', async () => {
  const onSelect = vi.fn()
  const view = render(<SessionSwitcher items={[currentItem]} label={label} onSelect={onSelect} />)
  fireEvent.click(screen.getByRole('button', { name: label }))
  expect(await screen.findByRole('menuitemradio')).toBeInTheDocument()

  view.rerender(<SessionSwitcher items={[]} label={label} onSelect={onSelect} />)
  expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument()
  view.rerender(<SessionSwitcher items={[currentItem]} label={label} onSelect={onSelect} />)
  expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-expanded', 'false')
})

it.each(['removed', 'closing'])('焦点所在会话失效时关闭列表并回到入口（%s）', async (reason) => {
  const other = { ...currentItem, id: 'other', title: '备份终端' }
  const onSelect = vi.fn()
  const view = render(<SessionSwitcher items={[currentItem, other]} label={label} onSelect={onSelect} />)
  const trigger = screen.getByRole('button', { name: label })
  fireEvent.click(trigger)
  const row = await screen.findByRole('menuitemradio', { name: /^备份终端/ })
  act(() => { row.focus() })
  expect(row).toHaveFocus()

  const items = reason === 'removed' ? [currentItem] : [currentItem, { ...other, disabled: true }]
  view.rerender(<SessionSwitcher items={items} label={label} onSelect={onSelect} />)
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger).toHaveFocus()
  expect(onSelect).not.toHaveBeenCalled()
})
