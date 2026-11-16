import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentEvent, CodingAgentSnapshot } from '#common/coding-agent'
import { useCodingAgent } from './useCodingAgent'

const connected: CodingAgentSnapshot = { connection: { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }, sequence: 1, closing: false, sessions: [], interactions: [] }
function fixture() {
  let event: (value: CodingAgentEvent) => void = () => undefined
  const api = { snapshot: vi.fn().mockResolvedValue(connected), settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }), subscribe: vi.fn((next) => { event = next; return () => undefined }), sessions: vi.fn().mockResolvedValue({ items: [] }), models: vi.fn().mockResolvedValue([]), history: vi.fn().mockResolvedValue({ items: [], mode: 'items', truncated: false }), session: vi.fn().mockResolvedValue({ id: 'a', title: 'A', preview: '', directory: '/tmp', status: 'notLoaded', loaded: false, created_at: 1, updated_at: 1 }), command: vi.fn().mockResolvedValue({ operation: { state: 'completed' } }) }
  return { api: api as unknown as CodingAgentGateway, mocks: api, event: (value: CodingAgentEvent) => event(value) }
}
test('浏览历史不恢复执行，重复切换复用未失效的展示窗口', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a')); await waitFor(() => expect(view.result.current.history).toBeDefined())
  act(() => view.result.current.select('b')); await waitFor(() => expect(f.mocks.history).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(view.result.current.reading).toBe(false))
  act(() => view.result.current.select('a')); await waitFor(() => expect(view.result.current.reading).toBe(false))
  expect(f.mocks.history).toHaveBeenCalledTimes(2); expect(f.mocks.command).not.toHaveBeenCalled()
})
test('新代次连接事件接管状态，旧快照不能覆盖新连接', async () => {
  const f = fixture(); let resolve!: (value: CodingAgentSnapshot) => void
  f.mocks.snapshot.mockImplementation(() => new Promise((done) => { resolve = done }))
  const view = renderHook(() => useCodingAgent(f.api))
  act(() => f.event({ type: 'connection', source_id: 'source', generation: 'two', sequence: 5, snapshot: { ...connected, sequence: 5, connection: { ...connected.connection, generation: 'two' } } }))
  await act(async () => resolve(connected))
  expect(view.result.current.snapshot.connection.generation).toBe('two')
})
test('切换会话后迟到的历史不能覆盖当前页面', async () => {
  const f = fixture(); let resolve!: (value: unknown) => void
  f.mocks.history.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
  const view = renderHook(() => useCodingAgent(f.api)); await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a')); await waitFor(() => expect(f.mocks.history).toHaveBeenCalledTimes(1))
  act(() => view.result.current.select('b')); await waitFor(() => expect(view.result.current.reading).toBe(false))
  await act(async () => resolve({ items: [{ id: 'old', turn_id: 'old', kind: 'agentMessage', text: 'wrong session' }], mode: 'items', truncated: false }))
  expect(view.result.current.history?.items).toEqual([])
})

test('切换归档范围后丢弃旧目录的分页结果', async () => {
  const f = fixture(); let resolve!: (value: unknown) => void
  f.mocks.sessions.mockResolvedValueOnce({ items: [], next_cursor: 'older' })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.next).toBe('older'))
  f.mocks.sessions.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
  let reading!: Promise<void>
  act(() => { reading = view.result.current.moreSessions(); void view.result.current.moreSessions() })
  expect(f.mocks.sessions).toHaveBeenCalledTimes(2)
  act(() => view.result.current.setArchived(true))
  await waitFor(() => expect(f.mocks.sessions).toHaveBeenCalledTimes(3))
  await act(async () => { resolve({ items: [{ id: 'wrong' }] }); await reading })
  expect(view.result.current.sessions).toEqual([])
})

test('刷新会话后丢弃旧历史分页，连续点击不会重复读取', async () => {
  const f = fixture(); let resolve!: (value: unknown) => void
  f.mocks.history.mockResolvedValueOnce({ items: [], mode: 'items', truncated: false, next_cursor: 'older' })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.history?.next_cursor).toBe('older'))
  f.mocks.history.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
  let reading!: Promise<void>
  act(() => { reading = view.result.current.older(); void view.result.current.older() })
  expect(f.mocks.history).toHaveBeenCalledTimes(2)
  act(() => view.result.current.refresh())
  await waitFor(() => expect(f.mocks.history).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(view.result.current.reading).toBe(false))
  await act(async () => { resolve({ items: [{ id: 'old', turn_id: 'turn', kind: 'agentMessage', text: 'stale history' }], mode: 'items', truncated: false, next_cursor: 'stale' }); await reading })
  expect(view.result.current.history?.items).toEqual([])
  expect(view.result.current.history?.next_cursor).toBeUndefined()
})

test('会话事件同时刷新当前详情，避免输入可用性停留在旧摘要', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  const session = { ...view.result.current.selectedSession!, title: 'Updated', loaded: true, status: 'idle', input_allowed: true }
  act(() => f.event({ type: 'session', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', session }))
  expect(view.result.current.selectedSession).toEqual(session)
})

test('同一连接的迟到订阅快照不能回退已读取的状态水位', async () => {
  const f = fixture()
  f.mocks.snapshot.mockResolvedValue({ ...connected, sequence: 7, closing: true })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.snapshot.sequence).toBe(7))
  act(() => f.event({ type: 'snapshot', source_id: 'source', generation: 'one', sequence: 1, snapshot: connected }))
  expect(view.result.current.snapshot.sequence).toBe(7)
  expect(view.result.current.snapshot.closing).toBe(true)
})

test('流式正文仍受窗口预算约束，用量可随会话切换保留', async () => {
  const f = fixture()
  const session = { id: 'a', title: 'A', preview: '', directory: '/tmp', status: 'idle', loaded: true, created_at: 1, updated_at: 1 }
  f.mocks.sessions.mockResolvedValue({ items: [session] })
  f.mocks.history.mockResolvedValue({ items: Array.from({ length: 9 }, (_, index) => ({ id: String(index), turn_id: 'turn', kind: 'agentMessage', text: 'x'.repeat(230000) })), mode: 'items', truncated: false })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.history?.items).toHaveLength(9))
  act(() => f.event({ type: 'delta', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', turn_id: 'turn', item_id: '8', delta: 'x'.repeat(32000) }))
  expect(view.result.current.history?.evicted).toBe(true)
  expect(view.result.current.history!.items.reduce((sum, item) => sum + item.text.length, 0)).toBeLessThanOrEqual(2 * 1024 * 1024)
  const usage = { input_tokens: 100, output_tokens: 25, total_tokens: 125, cached_input_tokens: null, context_window: null }
  act(() => f.event({ type: 'usage', source_id: 'source', generation: 'one', sequence: 3, session_id: 'a', usage }))
  act(() => view.result.current.select('b'))
  act(() => view.result.current.select('a'))
  expect(view.result.current.sessions.find((s) => s.id === 'a')?.usage).toEqual(usage)
})

test('迟到摘要不能覆盖实时失败，下一轮开始后清除上一轮错误', async () => {
  const f = fixture()
  const session = { id: 'a', title: 'A', preview: '', directory: '/tmp', status: 'active', loaded: true, created_at: 1, updated_at: 1 }
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session] })
  let resolve!: (value: unknown) => void
  f.mocks.session.mockImplementationOnce(() => new Promise((done) => { resolve = done }))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(f.mocks.session).toHaveBeenCalledTimes(1))
  const failure = { turn_id: 'turn', message: 'Provider denied this client', http_status: 403, will_retry: false }
  act(() => f.event({ source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', turn_id: 'turn', type: 'error', failure }))
  await act(async () => resolve(session))
  expect(view.result.current.selectedSession?.failure).toEqual(failure)
  act(() => f.event({ source_id: 'source', generation: 'one', sequence: 3, session_id: 'a', turn_id: 'next', type: 'turn', status: 'inProgress' }))
  expect(view.result.current.selectedSession?.failure).toBeUndefined()
  expect(view.result.current.snapshot.sessions[0].failure).toBeUndefined()
  expect(f.mocks.command).not.toHaveBeenCalled()
})

test('原生加载状态即时启用输入，卸载后恢复只读', async () => {
  const f = fixture()
  const session = await f.mocks.session()
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session] })
  f.mocks.sessions.mockResolvedValue({ items: [session] })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.loaded).toBe(false))
  act(() => f.event({ type: 'status', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', status: 'idle' }))
  expect(view.result.current.selectedSession?.loaded).toBe(true)
  expect(view.result.current.snapshot.sessions[0].loaded).toBe(true)
  expect(view.result.current.sessions[0].loaded).toBe(true)
  act(() => f.event({ type: 'status', source_id: 'source', generation: 'one', sequence: 3, session_id: 'a', status: 'notLoaded' }))
  expect(view.result.current.selectedSession?.loaded).toBe(false)
  expect(view.result.current.snapshot.sessions[0].loaded).toBe(false)
  expect(f.mocks.command).not.toHaveBeenCalled()
})
