import { codingAgentViewPrefix } from './timeline'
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

test('未加载到快照的会话设置更新不会被迟到详情及目录覆盖', async () => {
  const f = fixture()
  const session = { ...await f.mocks.session(), model: 'old', execution_settings: { model: 'old', effort: 'high' } }
  let detail!: (value: unknown) => void, directory!: (value: unknown) => void
  f.mocks.session.mockImplementationOnce(() => new Promise((resolve) => { detail = resolve }))
  f.mocks.sessions.mockImplementationOnce(() => new Promise((resolve) => { directory = resolve }))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(detail).toBeDefined())
  const settings = { model: 'new', effort: '', mode: 'plan' }
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', execution_settings: settings }))
  await act(async () => { detail(session); directory({ items: [session] }) })
  expect(view.result.current.selectedSession?.execution_settings).toEqual(settings)
  expect(view.result.current.sessions[0].execution_settings).toEqual(settings)
  expect(f.mocks.command).not.toHaveBeenCalled()
  f.mocks.session.mockResolvedValue(session)
  act(() => view.result.current.accept({ ...connected, sequence: 3, connection: { ...connected.connection, generation: 'two' } }))
  await waitFor(() => expect(view.result.current.selectedSession?.model).toBe('old'))
})

test('状态事件不能把新读取的模型覆盖成旧设置', async () => {
  const f = fixture()
  const session = { ...await f.mocks.session(), model: 'old', execution_settings: { model: 'old', effort: 'high' } }
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session] })
  let detail!: (value: unknown) => void
  f.mocks.session.mockImplementationOnce(() => new Promise((resolve) => { detail = resolve }))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(detail).toBeDefined())
  act(() => f.event({ type: 'status', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', status: 'idle' }))
  await act(async () => detail({ ...session, model: 'new', execution_settings: { model: 'new', effort: 'low' } }))
  expect(view.result.current.selectedSession?.model).toBe('new')
  expect(view.result.current.selectedSession?.execution_settings?.effort).toBe('low')
})

test.each([{ model: 'new' }, undefined])('模型切换保留模式，迟到详情不带回旧强度，设置字段为 %j', async execution_settings => {
  const f = fixture()
  const session = { ...await f.mocks.session(), model: 'old', execution_settings: { model: 'old', effort: 'high', mode: 'plan' } }
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session] })
  f.mocks.session.mockResolvedValue(session)
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.execution_settings?.mode).toBe('plan'))
  let detail!: (value: unknown) => void
  f.mocks.session.mockImplementationOnce(() => new Promise((resolve) => { detail = resolve }))
  act(() => view.result.current.refresh())
  await waitFor(() => expect(detail).toBeDefined())
  act(() => f.event({ type: 'session', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', session: { ...session, model: 'new', execution_settings } }))
  expect(view.result.current.selectedSession?.execution_settings).toEqual({ model: 'new', effort: '', mode: 'plan' })
  await act(async () => detail({ ...session, execution_settings: { model: 'read', effort: 'low', mode: 'default' } }))
  expect(view.result.current.selectedSession?.execution_settings).toEqual({ model: 'new', effort: '', mode: 'default' })
})

test('切换会话后不再显示上一个会话的模型目录错误', async () => {
  const f = fixture()
  f.mocks.models.mockRejectedValueOnce(new Error('catalog unavailable'))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.feedback.models?.message).toBe('catalog unavailable'))
  expect(f.mocks.models).toHaveBeenCalledWith(expect.objectContaining({ source_id: 'source' }), expect.any(AbortSignal), 'a')
  act(() => view.result.current.select(''))
  expect(view.result.current.feedback.models).toBeUndefined()
})

test('重复的原生只读状态仍覆盖迟到的可输入详情', async () => {
  const f = fixture(), session = await f.mocks.session()
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session] })
  let detail!: (value: unknown) => void
  f.mocks.session.mockImplementationOnce(() => new Promise((resolve) => { detail = resolve }))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(detail).toBeDefined())
  act(() => f.event({ type: 'status', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', status: 'notLoaded' }))
  await act(async () => detail({ ...session, status: 'idle', loaded: true }))
  expect(view.result.current.selectedSession?.loaded).toBe(false)
  expect(view.result.current.selectedSession?.status).toBe('notLoaded')
})

test('继续回执直接更新当前参数，后续详情失败仍保留已确认结果', async () => {
  const f = fixture(), session = await f.mocks.session()
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.loaded).toBe(false))
  f.mocks.command.mockResolvedValueOnce({ operation: { state: 'completed' }, session: { ...session, status: 'idle', loaded: true, model: 'native', execution_settings: { model: 'native', effort: 'high' } } })
  f.mocks.session.mockRejectedValueOnce(new Error('read failed'))
  await act(async () => { await view.result.current.command('resume', { confirmed: true }) })
  await waitFor(() => expect(view.result.current.feedback.session?.message).toBe('read failed'))
  expect(view.result.current.selectedSession?.loaded).toBe(true)
  expect(view.result.current.selectedSession?.execution_settings).toEqual({ model: 'native', effort: 'high' })
})

test('参数提交只补读当前会话，保留正文、用量和分页，并接纳读取期间的新设置', async () => {
  const f = fixture(), usage = { input_tokens: 100, output_tokens: 25, total_tokens: 125, cached_input_tokens: null, context_window: null }
  const session = { ...await f.mocks.session(), loaded: true, model: 'old', execution_settings: { model: 'old', effort: 'high' }, usage }
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session] })
  f.mocks.session.mockResolvedValue(session)
  f.mocks.sessions.mockResolvedValue({ items: [session], next_cursor: 'next-directory' })
  f.mocks.history.mockResolvedValue({ items: [], mode: 'items', truncated: false, next_cursor: 'next-history' })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  await waitFor(() => expect(view.result.current.reading).toBe(false))
  act(() => f.event({ type: 'usage', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', usage }))
  const history = view.result.current.history
  const reads = { directory: f.mocks.sessions.mock.calls.length, history: f.mocks.history.mock.calls.length }
  let finish!: (value: unknown) => void, detail!: (value: unknown) => void
  f.mocks.command.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  f.mocks.session.mockImplementationOnce(() => new Promise((resolve) => { detail = resolve }))
  let pending!: Promise<unknown>
  act(() => { pending = view.result.current.command('settings', { options: { model: 'new' } }) })
  expect(view.result.current.busy).toBe(true)
  await expect(view.result.current.command('send', { input: { text: 'wait' } })).rejects.toThrow('CODING_AGENT_BUSY')
  await act(async () => { finish({ operation: { state: 'completed' } }); await pending })
  await waitFor(() => expect(detail).toBeDefined())
  expect(view.result.current.reading).toBe(false)
  expect(view.result.current.history).toBe(history)
  expect(view.result.current.usage).toEqual(usage)
  expect(view.result.current.next).toBe('next-directory')
  expect(f.mocks.sessions).toHaveBeenCalledTimes(reads.directory)
  expect(f.mocks.history).toHaveBeenCalledTimes(reads.history)
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 3, session_id: 'a', execution_settings: { model: 'new', effort: 'low' } }))
  await act(async () => detail(session))
  expect(view.result.current.selectedSession?.execution_settings).toEqual({ model: 'new', effort: 'low' })
})

test('设置回执不切回已经离开的会话，也不重排会话目录', async () => {
  const f = fixture(), session = { ...await f.mocks.session(), loaded: true }
  const second = { ...session, id: 'b', title: 'B' }
  f.mocks.sessions.mockResolvedValue({ items: [session, second] })
  f.mocks.session.mockImplementation(async (_scope, id) => id === 'a' ? session : second)
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  let finish!: (value: unknown) => void, pending!: Promise<unknown>
  f.mocks.command.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
  act(() => { pending = view.result.current.command('settings', { options: { effort: 'low' } }) })
  act(() => view.result.current.select('b'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('b'))
  const reads = f.mocks.session.mock.calls.length
  await act(async () => { finish({ operation: { state: 'completed' }, session: { ...session, execution_settings: { effort: 'low' } } }); await pending })
  expect(view.result.current.selected).toBe('b')
  expect(view.result.current.selectedSession?.id).toBe('b')
  expect(view.result.current.sessions.map(item => item.id)).toEqual(['a', 'b'])
  expect(view.result.current.sessions[0].execution_settings?.effort).toBe('low')
  expect(f.mocks.session).toHaveBeenCalledTimes(reads)
})

test('设置回执在没有新事件水位时仍保护确认值，迟到详情及目录不能回退参数', async () => {
  const f = fixture(), session = { ...await f.mocks.session(), loaded: true, model: 'old', execution_settings: { model: 'old', effort: 'high' } }
  let detail!: (value: unknown) => void, directory!: (value: unknown) => void
  f.mocks.session.mockImplementationOnce(() => new Promise(resolve => { detail = resolve }))
  f.mocks.sessions.mockImplementationOnce(() => new Promise(resolve => { directory = resolve }))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(detail).toBeDefined())
  const updated = { ...session, model: 'new', execution_settings: { model: 'new', effort: 'low' } }
  f.mocks.command.mockResolvedValueOnce({ operation: { state: 'completed' }, session: updated })
  await act(async () => { await view.result.current.command('settings', { options: { model: 'new' } }) })
  expect(view.result.current.selectedSession?.execution_settings).toEqual(updated.execution_settings)
  await act(async () => { detail(session); directory({ items: [session] }) })
  expect(view.result.current.selectedSession?.execution_settings).toEqual(updated.execution_settings)
  expect(view.result.current.sessions[0].execution_settings).toEqual(updated.execution_settings)
  expect(view.result.current.snapshot.sequence).toBe(connected.sequence)
  expect(f.mocks.history).toHaveBeenCalledTimes(1)
  // 后续主动读取仍接受原生变化，不能让旧回执永久压过新读取。
  f.mocks.session.mockResolvedValue(session)
  act(() => view.result.current.refresh())
  await waitFor(() => expect(view.result.current.selectedSession?.model).toBe('old'))
})

test('命令回执与设置事件交错时保留较新的原生参数', async () => {
  const f = fixture(), session = { ...await f.mocks.session(), loaded: true, model: 'old', execution_settings: { model: 'old', effort: 'high' } }
  f.mocks.session.mockResolvedValue(session)
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  let finish!: (value: unknown) => void, pending!: Promise<unknown>
  f.mocks.command.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  act(() => { pending = view.result.current.command('settings', { options: { effort: 'low' } }) })
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', execution_settings: { model: 'newer', effort: 'max' } }))
  await act(async () => { finish({ operation: { state: 'completed' }, session: { ...session, execution_settings: { model: 'old', effort: 'low' } } }); await pending })
  expect(view.result.current.selectedSession?.execution_settings).toEqual({ model: 'newer', effort: 'max' })
})

test('参数补读失败保留已知设置及正文，不重新加载历史', async () => {
  const f = fixture(), session = { ...await f.mocks.session(), execution_settings: { model: 'native', effort: 'high' } }
  f.mocks.session.mockResolvedValue(session)
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  await waitFor(() => expect(view.result.current.reading).toBe(false))
  const history = view.result.current.history
  f.mocks.session.mockRejectedValueOnce(new Error('settings read failed'))
  await act(async () => { await view.result.current.command('settings', { options: { effort: 'low' } }) })
  await waitFor(() => expect(view.result.current.feedback.session?.message).toBe('settings read failed'))
  expect(view.result.current.selectedSession?.execution_settings).toEqual(session.execution_settings)
  expect(view.result.current.history).toBe(history)
  expect(view.result.current.reading).toBe(false)
})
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
  await act(async () => resolve({ ...connected, sequence: 9 }))
  expect(view.result.current.snapshot.connection.generation).toBe('two')
})
test.each(['resolve', 'reject'])('切换会话后迟到的历史响应不更新当前页面（%s）', async outcome => {
  const f = fixture()
  let finish!: () => void
  f.mocks.history.mockImplementationOnce(() => new Promise((resolve, reject) => {
    finish = outcome === 'resolve'
      ? () => resolve({ items: [{ id: 'old', turn_id: 'old', kind: 'agentMessage', text: 'wrong session' }], mode: 'items', truncated: false })
      : () => reject(new Error('wrong session'))
  }))
  const view = renderHook(() => useCodingAgent(f.api)); await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a')); await waitFor(() => expect(f.mocks.history).toHaveBeenCalledTimes(1))
  act(() => view.result.current.select('b')); await waitFor(() => expect(view.result.current.reading).toBe(false))
  await act(async () => finish())
  expect(view.result.current.history?.items).toEqual([])
  expect(view.result.current.feedback.history).toBeUndefined()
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
  f.mocks.history.mockResolvedValue({ items: Array.from({ length: 18 }, (_, index) => ({ id: String(index), turn_id: 'turn', kind: 'agentMessage', text: 'x'.repeat(233000) })), mode: 'items', truncated: false })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.history?.items).toHaveLength(18))
  act(() => f.event({ type: 'delta', source_id: 'source', generation: 'one', sequence: 2, session_id: 'a', turn_id: 'turn', item_id: '8', delta: 'x'.repeat(32000) }))
  expect(view.result.current.history?.evicted).toBe(true)
  expect(view.result.current.history!.items.reduce((sum, item) => sum + item.text.length, 0)).toBeLessThanOrEqual(4 * 1024 * 1024)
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

test('同一轮恢复输出会清除重试状态，迟到的详情无法恢复旧提示', async () => {
  const f = fixture()
  const turn_id = 'turn', scope = { source_id: 'source', generation: 'one', session_id: 'a', turn_id }
  const failure = { turn_id, message: 'Reconnecting... 1/5', will_retry: true }
  const session = { ...await f.mocks.session(), status: 'inProgress', loaded: true, turn_id, failure }
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session] })
  let resolve!: (value: unknown) => void
  f.mocks.session.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(resolve).toBeDefined())
  expect(view.result.current.snapshot.sessions[0].failure).toEqual(failure)
  act(() => f.event({ ...scope, sequence: 2, type: 'retry-recovered' }))
  expect(view.result.current.snapshot.sessions[0].failure).toBeUndefined()
  expect(view.result.current.snapshot.sessions[0].status).toBe('inProgress')
  await act(async () => resolve(session))
  expect(view.result.current.selectedSession?.failure).toBeUndefined()
  expect(view.result.current.selectedSession?.status).toBe('inProgress')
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

test('上翻移出最新消息后，一键从缓存回到最新页', async () => {
  const f = fixture()
  const item = (id: number) => ({ id: String(id), turn_id: String(id), kind: 'userMessage', text: 'x'.repeat(48000) })
  const recent = { items: Array.from({ length: 50 }, (_, i) => item(50 + i)), mode: 'items', truncated: false, next_cursor: 'older' }
  f.mocks.history.mockResolvedValueOnce(recent).mockResolvedValueOnce({ items: Array.from({ length: 50 }, (_, i) => item(i)), mode: 'items', truncated: false }).mockResolvedValueOnce(recent)
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.history?.next_cursor).toBe('older'))
  await act(async () => view.result.current.older())
  expect(view.result.current.history?.latestEvicted).toBe(true)
  act(() => view.result.current.latest())
  await waitFor(() => expect(view.result.current.history?.items.slice(-1)[0]?.id).toBe('99'))
  expect(view.result.current.history?.latestEvicted).toBeFalsy()
  expect(f.mocks.history).toHaveBeenCalledTimes(2)
})

test('切换保留已读历史，向下滚动合并已接收的新消息，全程命中缓存', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  const page = (start: number, end: number) => ({ mode: 'items', truncated: false, next_cursor: start ? String(start) : undefined,
    items: Array.from({ length: end - start }, (_, i) => ({ id: String(start + i), turn_id: 't', kind: 'userMessage', text: 'x'.repeat(24000) })) })
  const end = 210
  f.mocks.history.mockImplementation((_scope, id, cursor) => {
    const tail = id === 'b' ? 1 : Number(cursor ?? end)
    return Promise.resolve(page(Math.max(0, tail - 30), tail))
  })
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.history?.items[0].id).toBe('180'))
  for (let i = 0; i < 6; i++) await act(async () => view.result.current.older())
  const saved = view.result.current.history!
  expect(saved.latestEvicted).toBe(true)
  act(() => view.result.current.select('b'))
  await waitFor(() => expect(view.result.current.history?.items).toHaveLength(1))
  act(() => view.result.current.select('a'))
  expect(view.result.current.history).toBe(saved)
  const requests = f.mocks.history.mock.calls.length
  act(() => f.event({ type: 'item', session_id: 'a', sequence: 5, source_id: 'source', generation: 'one',
    item: { id: '210', turn_id: 't', kind: 'agentMessage', text: '最新回复' } }))
  let tail = Number(saved.items[saved.items.length - 1].id)
  for (let i = 0; view.result.current.history?.latestEvicted && i < 15; i++) {
    await act(async () => view.result.current.newer())
    const items = view.result.current.history!.items
    expect(Number(items[0].id)).toBeLessThanOrEqual(tail + 1)
    expect(items.every((item, i) => !i || Number(item.id) === Number(items[i - 1].id) + 1)).toBe(true)
    tail = Number(items[items.length - 1].id)
  }
  expect(tail).toBe(210)
  expect(view.result.current.history?.latestEvicted).toBe(false)
  await act(async () => view.result.current.older())
  const items = view.result.current.history!.items
  expect(items.every((item, i) => !i || Number(item.id) === Number(items[i - 1].id) + 1)).toBe(true)
  expect(f.mocks.history).toHaveBeenCalledTimes(requests)
})

test('历史缓存淘汰后再选择会话从最新页读取，不沿用旧游标', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  f.mocks.history.mockResolvedValue({ items: [], mode: 'items', truncated: false, next_cursor: 'previous' })
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'a']) {
    act(() => view.result.current.select(id))
    await waitFor(() => expect(view.result.current.reading).toBe(false))
  }
  expect(f.mocks.history).toHaveBeenCalledTimes(8)
  expect(f.mocks.history).toHaveBeenLastCalledWith(expect.anything(), 'a', undefined, expect.any(AbortSignal))
})

test('删除会话仅清理本来源本会话的折叠记录', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  f.mocks.command.mockImplementation(async (action, session_id, request) => ({
    operation: { ...request, id: request.operation_id, action, session_id, state: 'completed' },
  }))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  const views = view.result.current.presentation.processViews
  const scope = 'codex\0source'
  const entries = [codingAgentViewPrefix(scope, 'a'), codingAgentViewPrefix(scope, 'ab'), codingAgentViewPrefix('codex\0other', 'a')]
  for (const prefix of entries) views.set(prefix + 'work', true)
  await act(async () => { await view.result.current.command('delete', { confirmed: true }, 'a') })
  expect([...views.keys()]).toEqual(entries.slice(1).map(prefix => prefix + 'work'))
})

test('原生删除通知清理当前会话及迟到摘要，保留其他会话状态', async () => {
  const f = fixture(), session = await f.mocks.session()
  const other = { ...session, id: 'b', title: 'B' }
  f.mocks.snapshot.mockResolvedValue({ ...connected, sessions: [session, other] })
  f.mocks.sessions.mockResolvedValue({ items: [session, other] })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.sessions).toHaveLength(2))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  await act(async () => {
    const scope = connected.connection
    f.event({ ...scope, type: 'invalidate', reason: 'deleted', session_id: 'a', sequence: 2 })
    f.event({ ...scope, type: 'session', session_id: 'a', session, sequence: 3 })
    f.event({ ...scope, type: 'invalidate', reason: 'deleted', session_id: 'a', sequence: 4 })
  })
  expect(view.result.current.selected).toBe('')
  expect(view.result.current.snapshot.sessions.map(value => value.id)).toEqual(['b'])
  expect(view.result.current.sessions.map(value => value.id)).toEqual(['b'])
  expect(f.mocks.command).not.toHaveBeenCalled()
})
