import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSession } from '#common/coding-agent'
import { CodingAgentSessionList } from './CodingAgentSessionList'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))

test('会话切换和归档独立操作，搜索仅在提交后读取并能恢复已提交条件', async () => {
  const user = userEvent.setup(), search = vi.fn(), select = vi.fn(), archive = vi.fn(), more = vi.fn().mockResolvedValue(undefined)
  const session: CodingAgentSession = { id: 'one', title: 'Native session', preview: '', directory: 'D:\\workspace\\project', model: 'native', status: 'idle', loaded: false, created_at: 1, updated_at: 2 }
  const props = { sessions: [session], selected: 'one', archived: false, query: 'saved', next: 'next', select, search, setArchived: archive, more, create: vi.fn(), rename: vi.fn(), properties: vi.fn() }
  const f = render(<CodingAgentSessionList {...props} />)
  const input = screen.getByRole('searchbox', { name: 'codingAgent.search' })
  expect(input).toHaveValue('saved')
  await user.clear(input)
  await user.type(input, 'task')
  expect(search).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  expect(search).toHaveBeenCalledExactlyOnceWith('task', expect.anything(), { source: 'input' })
  await user.click(screen.getByRole('button', { name: /Native session/ }))
  expect(select).toHaveBeenCalledExactlyOnceWith('one')
  await user.click(screen.getByRole('switch', { name: 'codingAgent.archived' }))
  expect(archive).toHaveBeenCalledWith(true, expect.anything())
  await user.click(screen.getByRole('button', { name: 'codingAgent.more' }))
  expect(more).toHaveBeenCalledTimes(1)
  f.rerender(<CodingAgentSessionList {...props} query="refreshed" />)
  await waitFor(() => expect(input).toHaveValue('refreshed'))
})

test('右键菜单绑定目标会话，复用项目样式且不触发选择', async () => {
  const user = userEvent.setup(), select = vi.fn(), rename = vi.fn(), properties = vi.fn()
  const sessions = ['Alpha', 'Beta'].map(id => ({ id, title: id, preview: '', directory: '/fixture', status: 'idle', loaded: false, created_at: 1, updated_at: 2 }))
  render(<CodingAgentSessionList sessions={sessions} selected="Alpha" archived={false} query="" select={select} search={vi.fn()} setArchived={vi.fn()} more={vi.fn()} create={vi.fn()} rename={rename} properties={properties} />)
  const beta = screen.getByRole('button', { name: /^Beta/ })
  fireEvent.contextMenu(beta)
  const menu = await screen.findByRole('menu')
  const { contextActionMenuPopupClassName } = await import('#shared/ui')
  expect(menu.closest('.ant-dropdown')).toHaveClass(contextActionMenuPopupClassName)
  expect(screen.getAllByRole('menuitem')).toHaveLength(2)
  await user.click(screen.getByRole('menuitem', { name: 'codingAgent.rename' }))
  expect(rename).toHaveBeenCalledExactlyOnceWith(sessions[1])
  expect(select).not.toHaveBeenCalled()
  fireEvent.contextMenu(beta)
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.properties' }))
  expect(properties).toHaveBeenCalledExactlyOnceWith(sessions[1])
  expect(select).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /^Alpha/ })).toHaveAttribute('aria-current', 'true')
})

test.each([{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }])('键盘打开右键菜单并可用 Escape 返回目标行：%j', async keys => {
  const select = vi.fn()
  const session = { id: 'one', title: 'Keyboard session', preview: '', directory: '/fixture', status: 'idle', loaded: false, created_at: 1, updated_at: 2 }
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSessionList sessions={[session]} selected="" archived={false} query="" select={select} search={vi.fn()} setArchived={vi.fn()} more={vi.fn()} create={vi.fn()} rename={vi.fn()} properties={vi.fn()} /></ConfigProvider>)
  const row = screen.getByRole('button', { name: /^Keyboard session/ })
  row.focus(); fireEvent.keyDown(row, keys)
  const item = await screen.findByRole('menuitem', { name: 'codingAgent.rename' })
  await waitFor(() => expect(screen.getByRole('menu')).toContainElement(document.activeElement as HTMLElement))
  fireEvent.keyDown(item, { key: 'Escape', keyCode: 27 })
  expect(row).toHaveAttribute('aria-expanded', 'false')
  await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
  expect(row).toHaveFocus()
  fireEvent.keyDown(row, keys)
  await screen.findByRole('menu')
  fireEvent.mouseDown(document.body)
  fireEvent.click(document.body)
  await waitFor(() => expect(row).toHaveAttribute('aria-expanded', 'false'))
  expect(select).not.toHaveBeenCalled()
})

test.each([0, Number.MAX_SAFE_INTEGER])('缺失或超出范围的更新日期不影响会话及菜单：%s', async updated_at => {
  const user = userEvent.setup(), properties = vi.fn()
  const session = { id: 'one', title: 'Native session', preview: '', directory: '/fixture', status: 'idle', loaded: false, created_at: 1, updated_at }
  render(<CodingAgentSessionList sessions={[session]} selected="" archived={false} query="" select={vi.fn()} search={vi.fn()} setArchived={vi.fn()} more={vi.fn()} create={vi.fn()} rename={vi.fn()} properties={properties} />)
  const row = screen.getByRole('button', { name: /^Native session/ })
  expect(screen.getByText('codingAgent.unknown')).not.toHaveAttribute('datetime')
  fireEvent.contextMenu(row)
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.properties' }))
  expect(properties).toHaveBeenCalledExactlyOnceWith(session)
})
