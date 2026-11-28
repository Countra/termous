import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import type { CodingAgentDirectoryEntry, CodingAgentDirectoryPage, CodingAgentWorkspaceEvent } from '#common/coding-workspace'
import { useCodingAgentDirectory } from './useCodingAgentDirectory'

const scope = { source_id: 'source', generation: 'one' }
const expansionStorageKey = 'termous.coding-agent.directory-expanded.v1'
beforeEach(() => window.localStorage.removeItem(expansionStorageKey))
const entry: CodingAgentDirectoryEntry = { session: { id: 'one', title: 'Task', preview: '', directory: '/project', created_at: 1, updated_at: 2, status: 'idle', loaded: false }, availability: 'available' }
function fixture() {
  let emit: (event: CodingAgentWorkspaceEvent) => void = () => undefined
  const mocks = {
    state: vi.fn().mockResolvedValue({ revision: 1, projects: [{ id: 'project', name: 'Project', directories: [], revision: 1, created_at: 1, updated_at: 1 }] }),
    subscribe: vi.fn((next) => { emit = next; return () => undefined }),
    directory: vi.fn<CodingAgentWorkspaceGateway['directory']>(async (_scope, query) => ({ revision: 1, items: query.view === 'other' ? [entry, entry] : [] })),
    organize: vi.fn(), saveProject: vi.fn(), deleteProject: vi.fn(), placeProject: vi.fn(), projectSummary: vi.fn().mockResolvedValue({ sessions: 3, active_sessions: 1 }),
  }
  return { mocks, api: mocks as unknown as CodingAgentWorkspaceGateway, emit: (value: CodingAgentWorkspaceEvent) => emit(value) }
}

test('断开时保留本机项目和展开偏好，但事件、刷新和展开不读取原生会话目录', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, false, '', false))
  await waitFor(() => expect(view.result.current.state.projects).toHaveLength(1))
  expect([...view.result.current.expanded]).toEqual(['pinned', 'other'])
  expect(f.mocks.directory).not.toHaveBeenCalled()
  act(() => { view.result.current.toggle('project:project'); view.result.current.refresh(); f.emit({ type: 'directory', revision: 1, source_id: scope.source_id }) })
  await act(async () => { await view.result.current.load('other', false, true) })
  expect(view.result.current.expanded.has('project:project')).toBe(true)
  expect(f.mocks.directory).not.toHaveBeenCalled()
  expect(view.result.current.error).toBe('')
})

test('保留连接身份的断开取消在途目录，丢弃迟到页，重连后正常补读', async () => {
  const f = fixture()
  let finish!: (value: CodingAgentDirectoryPage) => void, signal!: AbortSignal, reads = 0
  f.mocks.directory.mockImplementation(async (_scope, query, abort) => {
    if (query.view !== 'other') return { revision: 1, items: [] }
    if (++reads === 1) { signal = abort!; return new Promise(resolve => { finish = resolve }) }
    return { revision: 1, items: [{ ...entry, session: { ...entry.session, id: 'reconnected' } }] }
  })
  const view = renderHook(({ connected }) => useCodingAgentDirectory(f.api, scope, connected, '', false), { initialProps: { connected: true } })
  await waitFor(() => expect(finish).toBeDefined())
  const calls = f.mocks.directory.mock.calls.length
  view.rerender({ connected: false })
  expect(signal.aborted).toBe(true)
  expect(f.mocks.directory).toHaveBeenCalledTimes(calls)
  await act(async () => finish({ revision: 1, items: [entry] }))
  expect(view.result.current.find('one')).toBeUndefined()
  expect(view.result.current.window('other')).toBeUndefined()
  view.rerender({ connected: true })
  await waitFor(() => expect(view.result.current.window('other')?.items[0].session.id).toBe('reconnected'))
  expect(reads).toBe(2)
  expect(view.result.current.error).toBe('')
})

test('重新创建前端网关后恢复项目展开及内置分组折叠，关闭分组不请求目录', async () => {
  const first = fixture(), view = renderHook(() => useCodingAgentDirectory(first.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.state.projects).toHaveLength(1))
  act(() => { view.result.current.toggle('project:project'); view.result.current.toggle('pinned'); view.result.current.toggle('other') })
  await waitFor(() => expect(view.result.current.window('project:project')).toBeDefined())
  view.unmount()
  const second = fixture(), restored = renderHook(() => useCodingAgentDirectory(second.api, { ...scope, generation: 'two' }, true, '', false))
  await waitFor(() => expect(restored.result.current.state.projects).toHaveLength(1))
  expect([...restored.result.current.expanded]).toEqual(['project:project'])
  await waitFor(() => expect(second.mocks.directory).toHaveBeenCalledTimes(1))
  expect(second.mocks.directory.mock.calls[0][1]).toMatchObject({ view: 'project', project_id: 'project' })
  expect(second.mocks.organize).not.toHaveBeenCalled()
  expect(second.mocks.saveProject).not.toHaveBeenCalled()
  expect(second.mocks.placeProject).not.toHaveBeenCalled()
})

test('全部折叠的空数组可恢复，搜索和归档切换不改写分组偏好', async () => {
  window.localStorage.setItem(expansionStorageKey, '[]')
  const f = fixture(), view = renderHook(({ search, archived }) => useCodingAgentDirectory(f.api, scope, true, search, archived), { initialProps: { search: '', archived: false } })
  await waitFor(() => expect(view.result.current.state.revision).toBe(1))
  expect(view.result.current.expanded.size).toBe(0)
  expect(f.mocks.directory).not.toHaveBeenCalled()
  view.rerender({ search: 'Task', archived: true })
  await waitFor(() => expect(f.mocks.directory).toHaveBeenCalledTimes(1))
  expect(f.mocks.directory.mock.calls[0][1].view).toBe('search')
  view.rerender({ search: '', archived: false })
  expect(view.result.current.expanded.size).toBe(0)
  expect(f.mocks.directory).toHaveBeenCalledTimes(1)
  expect(window.localStorage.getItem(expansionStorageKey)).toBe('[]')
})

test('权威项目列表读取失败不清除偏好，恢复后清理已删除项目且不读取其目录', async () => {
  const saved = '["project:missing","project:project","other"]'
  window.localStorage.setItem(expansionStorageKey, saved)
  const f = fixture()
  const confirmed = await f.api.state()
  f.mocks.state.mockRejectedValue(new Error('state unavailable'))
  const view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.error).toBe('state unavailable'))
  expect(window.localStorage.getItem(expansionStorageKey)).toBe(saved)
  expect(f.mocks.directory.mock.calls.every(([, query]) => query.view !== 'project')).toBe(true)
  f.mocks.state.mockResolvedValue(confirmed)
  act(() => f.emit({ type: 'snapshot', revision: 1 }))
  await waitFor(() => expect(view.result.current.state.projects).toHaveLength(1))
  expect([...view.result.current.expanded]).toEqual(['project:project', 'other'])
  expect(JSON.parse(window.localStorage.getItem(expansionStorageKey)!)).toEqual(['project:project', 'other'])
  await waitFor(() => expect(f.mocks.directory.mock.calls.some(([, query]) => query.project_id === 'project')).toBe(true))
  expect(f.mocks.directory.mock.calls.some(([, query]) => query.project_id === 'missing')).toBe(false)
})

test.each(['{broken', '{}'])('折叠偏好损坏时回退原布局且不影响会话读取：%s', async saved => {
  window.localStorage.setItem(expansionStorageKey, saved)
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.window('other')?.items).toHaveLength(1))
  expect([...view.result.current.expanded]).toEqual(['pinned', 'other'])
  expect(view.result.current.error).toBe('')
})

test('本机存储不可用时保留内存折叠与目录取消行为', async () => {
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage blocked') })
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage full') })
  try {
    const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
    await waitFor(() => expect(view.result.current.window('other')?.items).toHaveLength(1))
    act(() => view.result.current.toggle('other'))
    expect(view.result.current.expanded.has('other')).toBe(false)
    let signal: AbortSignal | undefined
    f.mocks.directory.mockImplementation((_scope, _query, abort) => { signal = abort; return new Promise(() => undefined) })
    act(() => view.result.current.toggle('project:project'))
    expect(view.result.current.expanded.has('project:project')).toBe(true)
    act(() => view.result.current.toggle('project:project'))
    expect(signal?.aborted).toBe(true)
    expect(view.result.current.expanded.has('project:project')).toBe(false)
    expect(view.result.current.error).toBe('')
  } finally { read.mockRestore(); write.mockRestore() }
})

test('项目预览按需读取并复用短缓存，事件失效和过期后才补读', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.state.revision).toBe(1))
  expect(f.mocks.projectSummary).not.toHaveBeenCalled()
  const signal = new AbortController().signal
  await act(async () => { await view.result.current.summary('project', signal); await view.result.current.summary('project', signal) })
  expect(f.mocks.projectSummary).toHaveBeenCalledTimes(1)
  const previous = view.result.current.summary
  act(() => f.emit({ type: 'directory', revision: 1, source_id: scope.source_id }))
  await waitFor(() => expect(view.result.current.summary).not.toBe(previous))
  await act(async () => { await view.result.current.summary('project', signal) })
  expect(f.mocks.projectSummary).toHaveBeenCalledTimes(2)
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 16_000)
  try { await act(async () => { await view.result.current.summary('project', signal) }); expect(f.mocks.projectSummary).toHaveBeenCalledTimes(3) }
  finally { now.mockRestore() }
})

test('项目预览缓存限制 40 项，失败和取消不写入缓存，切换来源独立读取', async () => {
  const f = fixture(), view = renderHook(({ source }) => useCodingAgentDirectory(f.api, { ...scope, source_id: source }, true, '', false), { initialProps: { source: 'source' } })
  await waitFor(() => expect(view.result.current.state.revision).toBe(1))
  const signal = new AbortController().signal
  await act(async () => { for (let i = 0; i < 41; i++) await view.result.current.summary(`project-${i}`, signal) })
  await act(async () => { await view.result.current.summary('project-0', signal) })
  expect(f.mocks.projectSummary).toHaveBeenCalledTimes(42)
  f.mocks.projectSummary.mockRejectedValueOnce(new Error('preview failed'))
  await expect(view.result.current.summary('failed', signal)).rejects.toThrow('preview failed')
  await view.result.current.summary('failed', signal)
  const controller = new AbortController()
  f.mocks.projectSummary.mockImplementationOnce(async () => { controller.abort(); return { sessions: 99 } })
  await view.result.current.summary('cancelled', controller.signal)
  await view.result.current.summary('cancelled', signal)
  expect(f.mocks.projectSummary).toHaveBeenCalledTimes(46)
  view.rerender({ source: 'another' })
  await view.result.current.summary('project-0', signal)
  expect(f.mocks.projectSummary).toHaveBeenCalledTimes(47)
  expect(f.mocks.projectSummary).toHaveBeenLastCalledWith(expect.objectContaining({ source_id: 'another' }), 'project-0', false, signal)
})

test('项目整理等待后端确认，并在回执丢失重试时复用操作身份', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.state.revision).toBe(1))
  const project = view.result.current.state.projects[0]
  f.mocks.placeProject.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValue({ revision: 2, projects: [{ ...project, pinned_at: 1, position: 0 }] })
  await act(async () => { await expect(view.result.current.placeProject(project, { pinned: true })).rejects.toThrow('connection lost') })
  expect(view.result.current.state.projects[0].pinned_at).toBeUndefined()
  const operation = f.mocks.placeProject.mock.calls[0][1].operation_id
  f.mocks.state.mockRejectedValue(new Error('read failed'))
  await act(async () => { await view.result.current.placeProject(project, { pinned: true }) })
  expect(f.mocks.placeProject.mock.calls[1][1].operation_id).toBe(operation)
  expect(view.result.current.state.projects[0].pinned_at).toBe(1)
  expect(view.result.current.error).toBe('')
})

test('项目置顶和排序只更新项目列表，不刷新已知会话或预览缓存', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.window('other')?.items).toHaveLength(1))
  const reads = f.mocks.directory.mock.calls.length, preview = view.result.current.summary
  const project = view.result.current.state.projects[0]
  const state = { revision: 2, projects: [{ ...project, pinned_at: 1 }] }
  f.mocks.placeProject.mockResolvedValue(state)
  await act(async () => { await view.result.current.placeProject(project, { pinned: true }) })
  expect(view.result.current.state).toEqual(state)
  expect(f.mocks.directory).toHaveBeenCalledTimes(reads)
  f.mocks.state.mockResolvedValue(state)
  await act(async () => f.emit({ type: 'project-placement', revision: 2, project_id: 'project' }))
  expect(f.mocks.directory).toHaveBeenCalledTimes(reads)
  expect(view.result.current.summary).toBe(preview)
})

test('相同来源和会话 ID 在不同引擎独立缓存，旧引擎事件不刷新当前目录', async () => {
  const f = fixture()
  f.mocks.directory.mockImplementation(async (source, query) => {
    const engine = source.engine_id ?? 'codex', pinned = engine === 'codex'
    const organization = { engine_id: engine, source_id: source.source_id, session_id: 'one', pinned_at: pinned ? 10 : undefined, revision: pinned ? 8 : 1, summary: entry.session }
    return { revision: 1, items: query.view === (pinned ? 'pinned' : 'other') ? [{ ...entry, organization }] : [] }
  })
  const view = renderHook(({ engine }) => useCodingAgentDirectory(f.api, { ...scope, engine_id: engine }, true, '', false), { initialProps: { engine: 'codex' } })
  await waitFor(() => expect(view.result.current.window('pinned')?.items).toHaveLength(1))
  view.rerender({ engine: 'fixture' })
  await waitFor(() => expect(view.result.current.window('other')?.items).toHaveLength(1))
  expect(view.result.current.find('one')?.organization).toMatchObject({ engine_id: 'fixture', revision: 1 })
  expect(view.result.current.find('one')?.organization?.pinned_at).toBeUndefined()
  const calls = f.mocks.directory.mock.calls.length
  act(() => f.emit({ type: 'directory', engine_id: 'codex', source_id: scope.source_id, session_id: 'one', revision: 8 }))
  expect(f.mocks.directory).toHaveBeenCalledTimes(calls)
  act(() => f.emit({ type: 'directory', engine_id: 'fixture', source_id: scope.source_id, session_id: 'one', revision: 8 }))
  await waitFor(() => expect(f.mocks.directory.mock.calls.length).toBeGreaterThan(calls))
})
test('目录按 ID 规整，反复展开复用缓存，展开失效内容才补读', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.window('other')?.items).toHaveLength(1))
  expect(f.mocks.directory).toHaveBeenCalledTimes(2)
  act(() => { view.result.current.toggle('other'); view.result.current.toggle('other') })
  expect(f.mocks.directory).toHaveBeenCalledTimes(2)
  act(() => view.result.current.toggle('other'))
  act(() => f.emit({ type: 'directory', revision: 1, source_id: scope.source_id, session_id: 'one' }))
  await waitFor(() => expect(f.mocks.directory).toHaveBeenCalledTimes(3))
  act(() => view.result.current.toggle('other'))
  await waitFor(() => expect(f.mocks.directory).toHaveBeenCalledTimes(4))
  expect(view.result.current.window('other')?.items).toHaveLength(1)
})
test('切换数据来源会取消旧读取并丢弃迟到页，局部失败保留已知条目', async () => {
  const f = fixture(); let finish!: (value: CodingAgentDirectoryPage) => void, signal!: AbortSignal
  f.mocks.directory.mockImplementation(async (source, query, abort) => {
    if (source.source_id === 'source' && query.view === 'other') { signal = abort!; return new Promise(resolve => { finish = resolve }) }
    if (source.source_id === 'second' && query.view === 'other') return { revision: 1, items: [{ ...entry, session: { ...entry.session, id: 'second' } }] }
    return { revision: 1, items: [] }
  })
  const second = { source_id: 'second', generation: 'two' }
  const view = renderHook(({ value }) => useCodingAgentDirectory(f.api, value, true, '', false), { initialProps: { value: scope } })
  await waitFor(() => expect(finish).toBeDefined())
  view.rerender({ value: second }); expect(signal.aborted).toBe(true)
  await act(async () => finish({ revision: 1, items: [entry] }))
  await waitFor(() => expect(view.result.current.window('other')?.items[0].session.id).toBe('second'))
  f.mocks.directory.mockRejectedValue(new Error('fixture read failed'))
  await act(async () => view.result.current.load('other', false, true))
  expect(view.result.current.window('other')?.items[0].session.id).toBe('second')
  expect(view.result.current.window('other')?.error).toBe('fixture read failed')
})
test('组织事件与读取交错后会补读，置顶回执立即从旧分组移除且不重复展示', async () => {
  const f = fixture(); let finish!: (value: CodingAgentDirectoryPage) => void
  f.mocks.directory.mockImplementationOnce(async () => new Promise(resolve => { finish = resolve }))
  const view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(finish).toBeDefined())
  act(() => f.emit({ type: 'organization', revision: 2, source_id: 'source' }))
  await act(async () => finish({ revision: 1, items: [] }))
  await waitFor(() => expect(f.mocks.directory.mock.calls.filter(([, query]) => query.view === 'pinned')).toHaveLength(2))
  f.mocks.organize.mockResolvedValue({ engine_id: 'codex', source_id: 'source', session_id: 'one', pinned_at: 100, revision: 2, summary: entry.session })
  await act(async () => { await view.result.current.organize('one', { pinned: true }) })
  expect(view.result.current.window('other')?.items).toHaveLength(0)
})
test('项目写入回执丢失时复用操作身份，成功后直接应用权威列表', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.state.revision).toBe(1))
  f.mocks.saveProject.mockRejectedValueOnce(new Error('connection lost')).mockResolvedValue({ revision: 2, projects: [] })
  const body = { name: 'New', directories: [] }
  await act(async () => { await expect(view.result.current.saveProject(undefined, body)).rejects.toThrow('connection lost') })
  const operation = f.mocks.saveProject.mock.calls[0][1].operation_id
  f.mocks.state.mockRejectedValue(new Error('read failed'))
  await act(async () => { await expect(view.result.current.saveProject(undefined, body)).resolves.toEqual({ revision: 2, projects: [] }) })
  expect(f.mocks.saveProject.mock.calls[1][1].operation_id).toBe(operation)
  expect(view.result.current.state).toEqual({ revision: 2, projects: [] })
  expect(view.result.current.error).toBe('')
})

test('删除项目直接采用成功回执，不依赖随后读取项目列表', async () => {
  const f = fixture(), view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.state.projects).toHaveLength(1))
  const project = view.result.current.state.projects[0]
  f.mocks.deleteProject.mockResolvedValue({ revision: 2, projects: [] })
  f.mocks.state.mockRejectedValue(new Error('read failed'))
  const reads = f.mocks.state.mock.calls.length
  await act(async () => { await view.result.current.deleteProject(project) })
  expect(view.result.current.state).toEqual({ revision: 2, projects: [] })
  expect(f.mocks.state).toHaveBeenCalledTimes(reads)
  expect(view.result.current.error).toBe('')
})

test.each(['failed', 'cancelled'] as const)('连续 %s 读取仍执行目录缓存预算，淘汰最早的搜索窗口', async mode => {
  const f = fixture()
  f.mocks.directory.mockImplementation(async (_scope, query, signal) => {
    if (query.search === 'initial') return { revision: 1, items: [entry] }
    if (mode === 'failed') throw new Error('search failed')
    return new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('read cancelled')), { once: true }))
  })
  const view = renderHook(({ search }) => useCodingAgentDirectory(f.api, scope, true, search, false), { initialProps: { search: 'initial' } })
  await waitFor(() => expect(view.result.current.window('search')?.items).toHaveLength(1))
  for (let index = 0; index < 21; index++) {
    view.rerender({ search: `search-${index}` })
    if (mode === 'failed') await waitFor(() => expect(view.result.current.window('search')?.error).toBe('search failed'))
  }
  view.rerender({ search: 'initial' })
  await waitFor(() => expect(f.mocks.directory.mock.calls.filter(([, query]) => query.search === 'initial')).toHaveLength(2))
  expect(view.result.current.window('search')?.items).toHaveLength(1)
})

test('多个展开项目超出缓存预算后保留折叠偏好，可按需恢复被回收的会话', async () => {
  const f = fixture()
  const project = (await f.api.state()).projects[0]
  const projects = Array.from({ length: 21 }, (_, index) => ({ ...project, id: `project-${index}` }))
  window.localStorage.setItem(expansionStorageKey, JSON.stringify(projects.map(value => `project:${value.id}`)))
  f.mocks.state.mockResolvedValue({ revision: 1, projects })
  f.mocks.directory.mockImplementation(async (_scope, query) => ({ revision: 1, items: [{ ...entry,
    session: { ...entry.session, id: query.project_id! },
    organization: { engine_id: 'codex', source_id: scope.source_id, session_id: query.project_id!, project_id: query.project_id, revision: 1, summary: entry.session },
  }] }))
  const view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.window('project:project-20')?.items).toHaveLength(1))
  expect(f.mocks.directory).toHaveBeenCalledTimes(21)
  expect(view.result.current.expanded.size).toBe(21)
  expect(view.result.current.window('project:project-0')).toBeUndefined()
  await act(async () => view.result.current.load('project:project-0'))
  expect(view.result.current.window('project:project-0')?.items[0].session.id).toBe('project-0')
  expect(f.mocks.directory).toHaveBeenCalledTimes(22)
})

test('删除项目回收展开状态与缓存，旧分页不能恢复已移除的归属', async () => {
  const f = fixture()
  const organization = { engine_id: 'codex' as const, source_id: 'source', session_id: 'one', project_id: 'project', revision: 1, summary: entry.session }
  f.mocks.directory.mockImplementation(async (_scope, query) => ({ revision: 1, items: query.view === 'project' || query.view === 'other' ? [{ ...entry, organization }] : [] }))
  const view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, '', false))
  await waitFor(() => expect(view.result.current.state.projects).toHaveLength(1))
  act(() => view.result.current.toggle('project:project'))
  await waitFor(() => expect(view.result.current.window('project:project')?.items).toHaveLength(1))
  f.mocks.state.mockResolvedValue({ revision: 2, projects: [] })
  act(() => f.emit({ type: 'organization', revision: 2 }))
  await waitFor(() => expect(view.result.current.state.projects).toHaveLength(0))
  expect(view.result.current.expanded.has('project:project')).toBe(false)
  expect(view.result.current.window('project:project')).toBeUndefined()
  expect(view.result.current.find('one')?.organization?.project_id).toBeUndefined()
  await act(async () => view.result.current.load('other', false, true))
  expect(view.result.current.window('other')?.items).toHaveLength(1)
  const calls = f.mocks.directory.mock.calls.length
  act(() => view.result.current.refresh())
  await waitFor(() => expect(f.mocks.directory.mock.calls.length).toBeGreaterThan(calls))
  expect(f.mocks.directory.mock.calls.slice(calls).every(([, query]) => query.view !== 'project')).toBe(true)
})

test('较旧来源的整理失败不覆盖当前区域错误', async () => {
  const f = fixture()
  let fail!: (error: Error) => void
  f.mocks.organize.mockImplementation(() => new Promise((_resolve, reject) => { fail = reject }))
  const view = renderHook(({ value }) => useCodingAgentDirectory(f.api, value, true, '', false), { initialProps: { value: scope } })
  await waitFor(() => expect(view.result.current.state.revision).toBe(1))
  let pending!: Promise<unknown>
  act(() => { pending = view.result.current.organize('one', { pinned: true }).catch(() => undefined) })
  view.rerender({ value: { source_id: 'other', generation: 'two' } })
  await act(async () => { fail(new Error('old source failed')); await pending })
  expect(view.result.current.error).toBe('')
})

test('目录补读按每页版本合并项目归属，前一页旧摘要不能覆盖新归属', async () => {
  const f = fixture()
  const organization = { engine_id: 'codex', source_id: 'source', session_id: 'one', project_id: 'project', revision: 3, summary: entry.session }
  const second = { ...entry, session: { ...entry.session, id: 'two' } }
  let refreshing = false
  f.mocks.directory.mockImplementation(async (_scope, query) => query.cursor
    ? { revision: refreshing ? 4 : 3, items: [second] }
    : { revision: refreshing ? 2 : 3, items: [refreshing ? entry : { ...entry, organization }], next_cursor: 'next' })
  const view = renderHook(() => useCodingAgentDirectory(f.api, scope, true, 'Task', false))
  await waitFor(() => expect(view.result.current.find('one')?.organization?.project_id).toBe('project'))
  await act(async () => view.result.current.load('search', true))
  refreshing = true
  await act(async () => view.result.current.load('search', false, true))
  expect(view.result.current.window('search')?.items).toHaveLength(2)
  expect(view.result.current.find('one')?.organization).toMatchObject({ project_id: 'project', revision: 3 })
})

test('分页触发的状态补读随所属订阅取消，迟到失败不覆盖新来源错误', async () => {
  const f = fixture()
  let fail!: (error: Error) => void, signal!: AbortSignal
  f.mocks.state.mockImplementationOnce(async () => ({ revision: 1, projects: [] })).mockImplementationOnce((abort: AbortSignal) => {
    signal = abort; return new Promise((_resolve, reject) => { fail = reject })
  }).mockResolvedValue({ revision: 1, projects: [] })
  f.mocks.directory.mockImplementation(async (source, query) => ({ revision: source.source_id === 'source' && query.view === 'other' ? 2 : 1, items: [] }))
  const view = renderHook(({ value }) => useCodingAgentDirectory(f.api, value, true, '', false), { initialProps: { value: scope } })
  await waitFor(() => expect(fail).toBeDefined())
  view.rerender({ value: { source_id: 'other', generation: 'two' } })
  expect(signal.aborted).toBe(true)
  act(() => view.result.current.setError('current source error'))
  await act(async () => fail(new Error('old state read failed')))
  expect(view.result.current.error).toBe('current source error')
})
