import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway, CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import type { CodingAgentEvent, CodingAgentSession, CodingAgentSnapshot } from '#common/coding-agent'
import { useCodingAgent } from './useCodingAgent'
import { codingAgentSourceKey } from '#common/coding-agent'

const scope = { source_id: 'source', generation: 'one' }
const alpha: CodingAgentSession = { id: 'a', title: 'Alpha', preview: '', directory: '/alpha', status: 'idle', loaded: true, created_at: 1, updated_at: 2 }
const beta: CodingAgentSession = { ...alpha, id: 'b', title: 'Beta', directory: '/beta' }
const snapshot: CodingAgentSnapshot = { connection: { ...scope, state: 'connected', capabilities: {} }, sequence: 1, sessions: [alpha, beta], interactions: [], closing: false }
function fixture() {
  let emit: (value: CodingAgentEvent) => void = () => undefined
  const mocks = {
    snapshot: vi.fn().mockResolvedValue(snapshot), subscribe: vi.fn(next => { emit = next; return () => undefined }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    sessions: vi.fn().mockResolvedValue({ items: [alpha, beta] }), models: vi.fn().mockResolvedValue([]),
    history: vi.fn().mockResolvedValue({ items: [], mode: 'items', truncated: false }),
    session: vi.fn<CodingAgentGateway['session']>(async (_scope, id) => id === 'a' ? alpha : beta),
    command: vi.fn().mockResolvedValue({ operation: { state: 'completed' } }),
  }
  return { mocks, api: mocks as unknown as CodingAgentGateway, emit: (value: CodingAgentEvent) => emit(value) }
}

test('不同引擎即使来源和会话 ID 相同，也不继承当前选择或草稿', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  const codexKey = `${codingAgentSourceKey({ engine_id: 'codex', source_id: scope.source_id })}:a`
  act(() => view.result.current.presentation.drafts.update(codexKey, draft => ({ ...draft, text: 'Codex draft' })))
  const connection = { ...snapshot.connection, engine_id: 'fixture', generation: 'two' }
  act(() => f.emit({ ...scope, engine_id: 'fixture', generation: 'two', type: 'connection', sequence: 2, snapshot: { ...snapshot, connection, sequence: 2 } }))
  expect(view.result.current.selected).toBe('')
  const fixtureKey = `${codingAgentSourceKey(connection)}:a`
  expect(view.result.current.presentation.drafts.get(fixtureKey).draft.text).toBe('')
  expect(view.result.current.presentation.drafts.get(codexKey).draft.text).toBe('Codex draft')
})

test('原生目录的页内及跨页重复 ID 保持唯一，较新摘要更新但不影响当前选择', async () => {
  const f = fixture()
  f.mocks.sessions.mockResolvedValueOnce({ items: [alpha, alpha, beta], next_cursor: 'next' })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.sessions).toHaveLength(2))
  act(() => view.result.current.select('b'))
  f.mocks.sessions.mockResolvedValueOnce({ items: [{ ...alpha, title: 'Updated', updated_at: 3 }, { ...alpha, title: 'Updated', updated_at: 3 }, beta] })
  await act(async () => view.result.current.moreSessions())
  expect(view.result.current.sessions.map(session => session.id)).toEqual(['a', 'b'])
  expect(view.result.current.sessions[0].title).toBe('Updated')
  expect(view.result.current.selected).toBe('b')
})

test('继续会话的迟到回执不能抢回用户已切换的会话', async () => {
  const f = fixture(); let finish!: (value: unknown) => void
  f.mocks.command.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  let command!: Promise<unknown>
  act(() => { command = view.result.current.command('resume', { confirmed: true }) })
  await waitFor(() => expect(finish).toBeDefined())
  act(() => view.result.current.select('b'))
  await act(async () => { finish({ operation: { state: 'completed', session_id: 'a' }, session: alpha }); await command })
  expect(view.result.current.selected).toBe('b')
})

test.each(['', 'a'])('项目新建会话只提交指定目录，不携带当前会话 ID 或再读原生目录（已选 %j）', async selected => {
  const f = fixture(), create = vi.fn().mockResolvedValue({ operation: { state: 'completed', session_id: 'new' }, session: { ...alpha, id: 'new' } })
  const workspace = { create } as unknown as CodingAgentWorkspaceGateway
  const view = renderHook(() => useCodingAgent(f.api, undefined, workspace))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  if (selected) act(() => view.result.current.select(selected))
  expect(view.result.current.selected).toBe(selected)
  await act(async () => { await view.result.current.command('start', { project_id: 'project', directory: '/project' }) })
  expect(create).toHaveBeenCalledExactlyOnceWith('start', '', expect.objectContaining({ project_id: 'project', directory: '/project', operation_id: expect.any(String), source_id: 'source', generation: 'one' }))
  expect(f.mocks.command).not.toHaveBeenCalled()
  expect(f.mocks.sessions).not.toHaveBeenCalled()
  expect(view.result.current.selected).toBe('new')
})

test('属性只读补查目标会话，读取及后续订阅保留最新状态、参数和用量，不加载正文或恢复任务', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  let finish!: (value: CodingAgentSession) => void
  f.mocks.session.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  act(() => view.result.current.inspect(beta))
  await waitFor(() => expect(view.result.current.properties?.loading).toBe(true))
  expect(f.mocks.session).toHaveBeenLastCalledWith(scope, 'b', expect.any(AbortSignal))
  const usage = { input_tokens: 50, output_tokens: 10, cached_input_tokens: 20, total_tokens: 60, context_window: 258000 }
  act(() => {
    f.emit({ ...scope, sequence: 2, type: 'turn', session_id: 'b', turn_id: 'live', status: 'inProgress' })
    f.emit({ ...scope, sequence: 3, type: 'settings', session_id: 'b', execution_settings: { model: 'new', effort: 'high' } })
    f.emit({ ...scope, sequence: 4, type: 'usage', session_id: 'b', usage })
  })
  await act(async () => finish({ ...beta, model: 'old', usage: { ...usage, total_tokens: 1 }, execution_settings: { model: 'old' } }))
  expect(view.result.current.properties?.session).toMatchObject({ id: 'b', status: 'inProgress', turn_id: 'live', model: 'new', usage, execution_settings: { effort: 'high' } })
  act(() => f.emit({ ...scope, sequence: 5, type: 'compaction', session_id: 'b', status: 'inProgress' }))
  expect(view.result.current.properties?.session.compacting).toBe(true)
  expect(view.result.current.selected).toBe('a')
  expect(f.mocks.session).toHaveBeenCalledTimes(2)
  expect(f.mocks.history).toHaveBeenCalledTimes(1)
  expect(f.mocks.command).not.toHaveBeenCalled()
})

test('关闭、换目标、换连接时取消属性读取，迟到响应不能恢复旧弹窗或污染新目标', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  let finish!: (value: CodingAgentSession) => void
  f.mocks.session.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  act(() => view.result.current.inspect(beta))
  await waitFor(() => expect(finish).toBeDefined())
  const signal = f.mocks.session.mock.calls[f.mocks.session.mock.calls.length - 1][2]!
  act(() => view.result.current.properties!.close())
  expect(signal.aborted).toBe(true)
  act(() => view.result.current.inspect(alpha))
  await waitFor(() => expect(view.result.current.properties?.session.id).toBe('a'))
  await act(async () => finish({ ...beta, title: 'Late response' }))
  expect(view.result.current.properties?.session.id).toBe('a')
  let late!: (value: CodingAgentSession) => void
  f.mocks.session.mockImplementationOnce(() => new Promise(resolve => { late = resolve }))
  act(() => view.result.current.properties!.refresh())
  await waitFor(() => expect(late).toBeDefined())
  const oldSignal = f.mocks.session.mock.calls[f.mocks.session.mock.calls.length - 1][2]!
  act(() => view.result.current.accept({ ...snapshot, sequence: 2, connection: { ...snapshot.connection, generation: 'two' } }))
  expect(oldSignal.aborted).toBe(true)
  await act(async () => late(alpha))
  expect(view.result.current.properties).toBeUndefined()
})

test('属性读取失败仅影响弹窗，重试保留摘要且断开后保留已知详情', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  f.mocks.session.mockRejectedValueOnce(new Error('detail unavailable'))
  act(() => view.result.current.inspect(beta))
  await waitFor(() => expect(view.result.current.properties?.error).toBe('detail unavailable'))
  expect(view.result.current.properties?.session.title).toBe('Beta')
  expect(view.result.current.error).toBe('')
  act(() => view.result.current.properties!.refresh())
  await waitFor(() => expect(view.result.current.properties?.error).toBe(''))
  await waitFor(() => expect(view.result.current.properties?.loading).toBe(false))
  act(() => view.result.current.accept({ ...snapshot, sequence: 2, connection: { ...snapshot.connection, state: 'disconnected' } }))
  expect(view.result.current.properties?.session.id).toBe('b')
  expect(view.result.current.properties?.loading).toBe(false)
  expect(f.mocks.session).toHaveBeenCalledTimes(2)
  expect(f.mocks.command).not.toHaveBeenCalled()
})

test.each([false, true])('重命名非当前会话不切换选择，不用回执覆盖其他属性（完整回执：%s）', async complete => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.selectedSession?.id).toBe('a'))
  f.mocks.command.mockResolvedValueOnce({ operation: { state: 'completed' }, ...(complete ? { session: { ...beta, title: 'Renamed' } } : {}) })
  f.mocks.sessions.mockResolvedValue({ items: [alpha, { ...beta, title: 'Renamed' }] })
  await act(async () => { await view.result.current.command('rename', { title: 'Renamed' }, 'b') })
  expect(f.mocks.command).toHaveBeenCalledExactlyOnceWith('rename', 'b', expect.objectContaining({ ...scope, title: 'Renamed' }))
  expect(view.result.current.selected).toBe('a')
  expect(view.result.current.selectedSession?.id).toBe('a')
  expect(view.result.current.sessions.find(value => value.id === 'b')?.title).toBe('Renamed')
})

test('运行快照之外的历史会话仍接收属性状态，不额外读取正文', async () => {
  const f = fixture(), historical = { ...beta, loaded: false, status: 'notLoaded' }
  f.mocks.snapshot.mockResolvedValue({ ...snapshot, sessions: [alpha] })
  f.mocks.session.mockResolvedValue(historical)
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.inspect(historical))
  await waitFor(() => expect(view.result.current.properties?.loading).toBe(false))
  act(() => f.emit({ ...scope, sequence: 2, type: 'status', session_id: 'b', status: 'inProgress' }))
  expect(view.result.current.properties?.session).toMatchObject({ status: 'inProgress', loaded: true })
  expect(f.mocks.session).toHaveBeenCalledTimes(1)
  expect(f.mocks.history).not.toHaveBeenCalled()
})

test('错误事件只更新失败信息，不把属性读取到的新执行状态回退成旧快照', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  let finish!: (value: CodingAgentSession) => void
  f.mocks.session.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  act(() => view.result.current.inspect(beta))
  await waitFor(() => expect(finish).toBeDefined())
  const failure = { turn_id: 'live', message: 'Native failure', will_retry: true }
  act(() => f.emit({ ...scope, sequence: 2, type: 'error', session_id: 'b', turn_id: 'live', failure }))
  await act(async () => finish({ ...beta, status: 'inProgress', turn_id: 'live' }))
  expect(view.result.current.properties?.session).toMatchObject({ status: 'inProgress', turn_id: 'live', failure })
})

test.each(['a', 'b'])('重命名及原生名称通知只刷新元数据，保留当前历史分页（目标：%s）', async id => {
  const f = fixture()
  f.mocks.history.mockResolvedValueOnce({ items: [{ id: 'recent', turn_id: 'turn', kind: 'agentMessage', text: 'Recent' }], mode: 'items', truncated: false, next_cursor: 'older' })
  const view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(view.result.current.history?.next_cursor).toBe('older'))
  f.mocks.history.mockResolvedValueOnce({ items: [{ id: 'old', turn_id: 'old-turn', kind: 'agentMessage', text: 'Older' }], mode: 'items', truncated: false })
  await act(async () => view.result.current.older())
  const history = view.result.current.history
  f.mocks.sessions.mockResolvedValue({ items: [alpha, beta].map(value => value.id === id ? { ...value, title: 'Renamed' } : value) })
  f.mocks.session.mockImplementation(async (_scope, target) => ({ ...(target === 'a' ? alpha : beta), ...(target === id ? { title: 'Renamed' } : {}) }))
  await act(async () => { await view.result.current.command('rename', { title: 'Renamed' }, id) })
  act(() => f.emit({ ...scope, sequence: 2, type: 'session-name', session_id: id }))
  await waitFor(() => expect(view.result.current.sessions.find(value => value.id === id)?.title).toBe('Renamed'))
  expect(view.result.current.history).toBe(history)
  expect(view.result.current.history?.items).toHaveLength(2)
  expect(f.mocks.history).toHaveBeenCalledTimes(2)
})

test('重命名成功后取消旧详情读取，没有名称通知也不会被迟到响应恢复旧名称', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgent(f.api))
  await waitFor(() => expect(view.result.current.connected).toBe(true))
  let finish!: (value: CodingAgentSession) => void
  f.mocks.session.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  act(() => view.result.current.select('a'))
  await waitFor(() => expect(finish).toBeDefined())
  const signal = f.mocks.session.mock.calls[0][2]!
  f.mocks.session.mockResolvedValue({ ...alpha, title: 'Renamed' })
  f.mocks.sessions.mockResolvedValue({ items: [{ ...alpha, title: 'Renamed' }, beta] })
  await act(async () => { await view.result.current.command('rename', { title: 'Renamed' }, 'a') })
  await act(async () => finish(alpha))
  expect(signal.aborted).toBe(true)
  await waitFor(() => expect(view.result.current.selectedSession?.title).toBe('Renamed'))
  expect(f.mocks.history).toHaveBeenCalledTimes(1)
})
