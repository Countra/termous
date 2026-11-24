import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { SearchGateway, SearchPage } from '#common/contracts'
import { useAppSearch } from './useAppSearch'

function ready(id: string, next_cursor?: string): SearchPage {
  return {state: 'ready', next_cursor, items: [
    {target: {id, type: 'note'}, title: id, match_count: 0, matches: []},
  ]}
}

it('更换查询时取消请求并忽略迟到的上一页响应', async () => {
  let completePrevious!: (value: SearchPage) => void
  const previous = new Promise<SearchPage>(resolve => { completePrevious = resolve })
  const api: SearchGateway = {search: vi.fn<SearchGateway['search']>().mockReturnValueOnce(previous)
    .mockResolvedValueOnce(ready('current'))}
  const {result, rerender} = renderHook(query => useAppSearch(api, true, query, 0), {initialProps: '端口'})
  await waitFor(() => expect(api.search).toHaveBeenCalledTimes(1))
  const oldSignal = vi.mocked(api.search).mock.calls[0][1]
  rerender('最新记录')
  expect(oldSignal?.aborted).toBe(true)
  await act(async () => { completePrevious(ready('old')) })
  await waitFor(() => expect(result.current.page?.items[0].target.id).toBe('current'))
})

it('自动追赶索引并在游标过期时重新读取首页', async () => {
  const api: SearchGateway = {search: vi.fn<SearchGateway['search']>()
    .mockResolvedValueOnce({state: 'indexing', items: ready('partial').items})
    .mockResolvedValueOnce(ready('initial', 'old-cursor'))
    .mockResolvedValueOnce({state: 'stale', items: []})
    .mockResolvedValueOnce(ready('fresh'))}
  const {result} = renderHook(() => useAppSearch(api, true, '端口', 0))
  await waitFor(() => expect(result.current.page?.state).toBe('indexing'))
  await waitFor(() => expect(result.current.page?.next_cursor).toBe('old-cursor'))
  await act(() => result.current.more())
  expect(vi.mocked(api.search).mock.calls[2][0].cursor).toBe('old-cursor')
  await waitFor(() => expect(result.current.page?.items[0].target.id).toBe('fresh'))
  expect(vi.mocked(api.search).mock.calls[3][0].cursor).toBeUndefined()
})

it('把跨页片段追加到原笔记，重开弹层时保留已加载的结果', async () => {
  const item = (id: string, text: string, match_count = 1) => ({
    target: {id, type: 'note' as const}, title: id, match_count,
    matches: [{snippet: text, highlight: {start: 0, end: 2}}],
  })
  const first: SearchPage = {state: 'ready', next_cursor: 'page-2', items: [item('note-1', '片段一', 2)]}
  const next: SearchPage = {state: 'ready', items: [item('note-1', '片段二', 2), item('note-2', '片段三')]}
  const api: SearchGateway = {
    search: vi.fn<SearchGateway['search']>()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(next)
      .mockResolvedValueOnce(first),
  }
  const {result, rerender} = renderHook(open => useAppSearch(api, open, '片段', 0), {initialProps: true})
  await waitFor(() => expect(result.current.page?.next_cursor).toBe('page-2'))
  await act(() => result.current.more())
  const current = result.current.page
  expect(current?.items.map(note => note.target.id)).toEqual(['note-1', 'note-2'])
  expect(current?.items[0].matches.map(hit => hit.snippet)).toEqual(['片段一', '片段二'])
  expect(current?.next_cursor).toBeUndefined()
  rerender(false)
  rerender(true)
  await waitFor(() => expect(api.search).toHaveBeenCalledTimes(3))
  expect(result.current.page).toBe(current)
})
