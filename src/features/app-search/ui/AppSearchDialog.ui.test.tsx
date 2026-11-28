import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { useState } from 'react'
import { expect, it, vi } from 'vitest'
import type { SearchGateway, SearchItem } from '#common/contracts'
import { AppSearchDialog } from './AppSearchDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const note: SearchItem = {
  target: { type: 'note', id: 'containers' },
  title: '容器访问',
  group: '维护手册',
  match_count: 3,
  matches: [
    { snippet: '端口配置', highlight: { start: 0, end: 2 }, heading: '准备环境' },
    { snippet: '确认端口状态', highlight: { start: 2, end: 4 }, heading: '准备环境' },
  ],
}
const lastMatch = { snippet: '转发端口', highlight: { start: 2, end: 4 }, heading: '访问服务' }

function renderSearch(api: SearchGateway) {
  const openMatch = vi.fn()

  function Harness() {
    const [open, setOpen] = useState(true)
    return <AppSearchDialog api={api} open={open} epoch={0} close={() => setOpen(false)}
      beginSelection={() => { setOpen(false); return true }} openMatch={openMatch} />
  }

  render(<ConfigProvider theme={{ token: { motion: false } }}><Harness /></ConfigProvider>)
  return { openMatch, input: screen.getByRole('combobox') }
}

it('在同一笔记下直接显示所有到达的片段，沿方向键续页并打开具体片段', async () => {
  const search = vi.fn<SearchGateway['search']>()
    .mockResolvedValueOnce({ state: 'ready', items: [note], next_cursor: 'next' })
    .mockResolvedValueOnce({ state: 'ready', items: [{ ...note, matches: [lastMatch] }] })
  const { input, openMatch } = renderSearch({ search })
  fireEvent.change(input, { target: { value: '端口' } })

  const group = await screen.findByRole('group', { name: /维护手册.*容器访问/ })
  expect(within(group).getAllByRole('option')).toHaveLength(2)
  expect(within(group).queryByRole('button')).toBeNull()
  expect(within(group).getByRole('option', { selected: true })).toHaveTextContent('端口配置')

  fireEvent.keyDown(input, { key: 'ArrowDown' })
  await waitFor(() => expect(within(group).getAllByRole('option')).toHaveLength(3))
  expect(search).toHaveBeenLastCalledWith({ q: '端口', cursor: 'next' }, expect.any(AbortSignal))
  expect(within(group).getByRole('option', { selected: true })).toHaveTextContent('确认端口状态')

  fireEvent.keyDown(input, { key: 'ArrowDown' })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(openMatch).toHaveBeenCalledWith(note.target, lastMatch, '端口'))
})

it('在输入法确认前保留弹层，清空搜索后恢复输入焦点', async () => {
  const search = vi.fn<SearchGateway['search']>().mockResolvedValue({ state: 'ready', items: [note] })
  const { input, openMatch } = renderSearch({ search })
  fireEvent.compositionStart(input)
  fireEvent.change(input, { target: { value: '端口' } })
  fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(search).not.toHaveBeenCalled()

  fireEvent.compositionEnd(input, { data: '端口' })
  await screen.findByRole('listbox')
  fireEvent.click(screen.getByRole('button', { name: 'appSearch.clear' }))
  expect(input).toHaveFocus()
  expect(input).toHaveValue('')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(openMatch).not.toHaveBeenCalled()
})
