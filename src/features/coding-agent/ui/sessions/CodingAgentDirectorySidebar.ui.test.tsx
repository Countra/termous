import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App, ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentDirectoryEntry, CodingAgentProject } from '#common/coding-workspace'
import type { CodingAgentDirectoryState } from '../../model/useCodingAgentDirectory'
import { CodingAgentDirectorySidebar } from './CodingAgentDirectorySidebar'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))

function fixture() {
  const entry: CodingAgentDirectoryEntry = { session: { id: 'one', title: 'Native task', preview: '', directory: '/project', status: 'idle', loaded: false, created_at: 1, updated_at: 2 }, availability: 'available', organization: { engine_id: 'codex', source_id: 'source', session_id: 'one', origin: 'termous', project_id: 'project', revision: 2, summary: { id: 'one', title: '', preview: '', directory: '', status: '', loaded: false, created_at: 1, updated_at: 2 } } }
  const project: CodingAgentProject = { id: 'project', name: 'Project', directories: [{ id: 'dir', path: '/project' }], revision: 1, created_at: 1, updated_at: 1 }
  const organize = vi.fn().mockResolvedValue(undefined)
  const directory = {
    state: { revision: 2, projects: [project] }, expanded: new Set(['pinned', 'project:project', 'other']), error: '', busy: false,
    window: (group: string) => ({ items: group === 'project:project' ? [entry] : [], loading: false, error: '', at: 0, dirty: false }),
    setError: vi.fn(), organize, toggle: vi.fn(), load: vi.fn(), saveProject: vi.fn(), deleteProject: vi.fn(), placeProject: vi.fn().mockResolvedValue({ revision: 3, projects: [project] }), summary: vi.fn().mockResolvedValue({ sessions: 1, active_sessions: 1 }),
  } as unknown as CodingAgentDirectoryState
  const props = { directory, source: 'source', sessions: [{ ...entry.session, status: 'inProgress' }], pending: new Set<string>(), selected: '', query: '', archived: false, connected: true, select: vi.fn(), search: vi.fn(), setArchived: vi.fn(), create: vi.fn(), rename: vi.fn(), properties: vi.fn(), archive: vi.fn() }
  return { entry, project, organize, props }
}

test('项目行单行呈现并保留原生运行状态，右键与项目新建不切换当前会话', async () => {
  const f = fixture(), user = userEvent.setup()
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentDirectorySidebar {...f.props} /></ConfigProvider>)
  const row = screen.getByRole('button', { name: /^Native task/ })
  expect(row.querySelector('button')).toBeNull()
  expect(screen.getByLabelText('codingAgent.running')).toBeInTheDocument()
  expect(screen.getByTitle('codingAgent.createdInTermous')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'codingAgent.newProjectSession' }))
  expect(f.props.create).toHaveBeenCalledExactlyOnceWith(f.project)
  fireEvent.contextMenu(row)
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.details' }))
  expect(f.props.properties).toHaveBeenCalledWith(expect.objectContaining({ id: 'one', status: 'inProgress' }))
  expect(f.props.select).not.toHaveBeenCalled()
})

test('移动失败保留选择和弹窗，不产生未处理的异步异常', async () => {
  const f = fixture(), user = userEvent.setup()
  f.organize.mockRejectedValueOnce(new Error('fixture failed')).mockResolvedValue(undefined)
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentDirectorySidebar {...f.props} /></ConfigProvider>)
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Native task/ }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.moveToProject' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: 'project' })
  expect(screen.getByRole('dialog', { name: 'codingAgent.moveToProject' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'codingAgent.moveToProject' })).not.toBeInTheDocument())
  expect(f.props.select).not.toHaveBeenCalled()
})

test('旧来源的移动成功不能关闭新来源打开的移动弹窗', async () => {
  const f = fixture(), user = userEvent.setup()
  let finish!: () => void
  f.organize.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  const view = render(sidebar(f.props))
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Native task/ }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.moveToProject' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  view.rerender(sidebar({ ...f.props, source: 'another' }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'codingAgent.moveToProject' })).not.toBeInTheDocument())
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Native task/ }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.moveToProject' }))
  await act(async () => finish())
  expect(screen.getByRole('dialog', { name: 'codingAgent.moveToProject' })).toBeInTheDocument()
  expect(f.organize).toHaveBeenCalledTimes(1)
})

function dragFixture() {
  const f = fixture()
  f.props.directory.state.projects.push({ ...f.project, id: 'second', name: 'Second' })
  f.props.directory.find = id => id === f.entry.session.id ? f.entry : undefined
  const props = f.props
  return { ...f, props }
}
function transfer() {
  const values = new Map<string, string>()
  return { effectAllowed: 'none', dropEffect: 'none', get types() { return [...values.keys()] }, setDragImage: vi.fn(), setData: (type: string, value: string) => values.set(type, value), getData: vi.fn((type: string) => values.get(type) ?? '') }
}
function sidebar(props: ReturnType<typeof fixture>['props']) {
  return <ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentDirectorySidebar {...props} /></App></ConfigProvider>
}
function projectGroup(name = 'Second') { return screen.getByRole('button', { name }).closest('section')! }
function sessionHandle(row = screen.getByRole('button', { name: /^Native task/ })) { return row.querySelector('[draggable]')! }

test('展开项目的目录缓存被回收后可按需重新读取，不将未加载误报为空会话', async () => {
  const f = fixture(), user = userEvent.setup()
  f.props.directory.window = () => undefined
  render(sidebar(f.props))
  const group = within(projectGroup('Project'))
  expect(group.queryByText('codingAgent.noSessions')).not.toBeInTheDocument()
  await user.click(group.getByRole('button', { name: 'codingAgent.loadSessions' }))
  expect(f.props.directory.load).toHaveBeenCalledExactlyOnceWith('project:project')
})

test('拖到折叠项目时局部高亮并只提交一次，保持当前会话和置顶状态', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  f.entry.organization!.pinned_at = 100
  f.props.directory.window = group => ({ items: group === 'pinned' ? [{ ...f.entry, organization: f.entry.organization }] : [], loading: false, error: '', at: 0, dirty: false })
  let finish!: () => void
  f.organize.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ }), target = projectGroup()
  const handle = sessionHandle(row)
  expect(row).not.toHaveAttribute('draggable')
  expect(handle).toHaveAttribute('draggable', 'true')
  expect(row).toHaveAccessibleDescription('codingAgent.dragSessionHint')
  expect(screen.getByRole('button', { name: 'codingAgent.unpin' })).not.toHaveAttribute('draggable')
  fireEvent.dragStart(within(row).getByText('Native task'), { dataTransfer })
  expect(dataTransfer.types).toEqual([])
  expect(row.closest('[data-dragging]')).toBeNull()
  fireEvent.dragStart(handle, { dataTransfer })
  expect(dataTransfer.effectAllowed).toBe('move')
  expect(dataTransfer.setDragImage.mock.calls[0][0]).toBe(row)
  expect(row.closest('[data-dragging]')).not.toBeNull()
  fireEvent.dragOver(target, { dataTransfer })
  expect(target).toHaveAttribute('data-drop-state', 'target')
  expect(dataTransfer.getData).not.toHaveBeenCalled()
  fireEvent.drop(target, { dataTransfer })
  expect(target).toHaveAttribute('data-drop-state', 'moving')
  expect(target).toHaveAttribute('aria-busy', 'true')
  expect(handle).toHaveAttribute('draggable', 'false')
  fireEvent.drop(target, { dataTransfer })
  fireEvent.dragEnd(handle, { dataTransfer })
  expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: 'second' })
  await act(async () => finish())
  expect(target).not.toHaveAttribute('data-drop-state')
  expect(f.props.directory.toggle).toHaveBeenCalledExactlyOnceWith('project:second')
  expect(await screen.findByText('codingAgent.sessionMoved')).toBeInTheDocument()
  expect(f.entry.organization?.pinned_at).toBe(100)
  expect(f.props.select).not.toHaveBeenCalled()
})

test('原分组和置顶区保留拖拽反馈但不改变归属，拖回其他会话只清除项目', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  fireEvent.dragStart(sessionHandle(), { dataTransfer })
  fireEvent.dragOver(projectGroup('Project'), { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('move')
  expect(projectGroup('Project')).not.toHaveAttribute('data-drop-state')
  fireEvent.dragOver(projectGroup('codingAgent.pinned'), { dataTransfer })
  expect(projectGroup('codingAgent.pinned')).not.toHaveAttribute('data-drop-state')
  expect(f.organize).not.toHaveBeenCalled()
  fireEvent.dragOver(projectGroup('codingAgent.otherSessions'), { dataTransfer })
  expect(projectGroup('codingAgent.otherSessions')).toHaveAttribute('data-drop-state', 'target')
  fireEvent.drop(projectGroup('codingAgent.otherSessions'), { dataTransfer })
  await waitFor(() => expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: '' }))
  expect(f.props.select).not.toHaveBeenCalled()
})

test('起拖和列表空白保持移动反馈，放回原位或空白只结束拖拽', () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ }), surface = projectGroup().parentElement!
  fireEvent.dragStart(sessionHandle(row), { dataTransfer })
  expect(fireEvent.dragOver(row, { dataTransfer })).toBe(false)
  expect(dataTransfer.dropEffect).toBe('move')
  expect(fireEvent.drop(row, { dataTransfer })).toBe(false)
  expect(row.closest('[data-dragging]')).toBeNull()
  fireEvent.dragStart(sessionHandle(row), { dataTransfer })
  fireEvent.dragOver(projectGroup(), { dataTransfer })
  expect(projectGroup()).toHaveAttribute('data-drop-state', 'target')
  expect(fireEvent.dragOver(surface, { dataTransfer })).toBe(false)
  expect(dataTransfer.dropEffect).toBe('move')
  expect(projectGroup()).not.toHaveAttribute('data-drop-state')
  expect(fireEvent.drop(surface, { dataTransfer })).toBe(false)
  expect(row.closest('[data-dragging]')).toBeNull()
  expect(f.organize).not.toHaveBeenCalled()
  expect(f.props.select).not.toHaveBeenCalled()
})

test('列表空白不接管外部数据、文件、失效或忙碌时的拖拽', () => {
  const f = dragFixture(), dataTransfer = transfer(), view = render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ }), surface = projectGroup().parentElement!
  dataTransfer.setData('text/plain', 'one')
  expect(fireEvent.dragOver(surface, { dataTransfer })).toBe(true)
  expect(fireEvent.drop(surface, { dataTransfer })).toBe(true)
  fireEvent.dragStart(sessionHandle(row), { dataTransfer })
  dataTransfer.setData('Files', '')
  expect(fireEvent.dragOver(surface, { dataTransfer })).toBe(true)
  expect(fireEvent.drop(surface, { dataTransfer })).toBe(true)
  const internal = transfer()
  fireEvent.dragStart(sessionHandle(row), { dataTransfer: internal })
  f.props.directory.busy = true
  view.rerender(sidebar(f.props))
  expect(fireEvent.dragOver(surface, { dataTransfer: internal })).toBe(true)
  f.props.directory.busy = false
  view.rerender(sidebar({ ...f.props, source: 'another' }))
  expect(fireEvent.dragOver(surface, { dataTransfer: internal })).toBe(true)
  expect(fireEvent.drop(surface, { dataTransfer: internal })).toBe(true)
  expect(f.organize).not.toHaveBeenCalled()
})

test('跨过分组内子元素保持高亮，离开或 Escape 取消后不再接受放下', () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ }), target = projectGroup()
  fireEvent.dragStart(sessionHandle(row), { dataTransfer }); fireEvent.dragOver(target, { dataTransfer })
  const childLeave = createEvent.dragLeave(target, { dataTransfer })
  // jsdom 没有原生 DragEvent，补上真实浏览器会提供的 relatedTarget。
  Object.defineProperty(childLeave, 'relatedTarget', { value: within(target).getByRole('button', { name: 'Second' }) })
  fireEvent(target, childLeave)
  expect(target).toHaveAttribute('data-drop-state', 'target')
  fireEvent.dragLeave(target, { dataTransfer, relatedTarget: document.body })
  expect(target).not.toHaveAttribute('data-drop-state')
  fireEvent.dragOver(target, { dataTransfer }); fireEvent.keyDown(window, { key: 'Escape' })
  expect(target).not.toHaveAttribute('data-drop-state')
  expect(row.closest('[data-dragging]')).toBeNull()
  fireEvent.drop(target, { dataTransfer })
  expect(f.organize).not.toHaveBeenCalled()
})

test('停留在折叠目标后只展开一次，离开和卸载释放悬停定时器', () => {
  vi.useFakeTimers()
  try {
    const f = dragFixture(), dataTransfer = transfer(), view = render(sidebar(f.props))
    const target = projectGroup()
    fireEvent.dragStart(sessionHandle(), { dataTransfer }); fireEvent.dragOver(target, { dataTransfer })
    act(() => vi.advanceTimersByTime(599))
    expect(f.props.directory.toggle).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(f.props.directory.toggle).toHaveBeenCalledExactlyOnceWith('project:second')
    fireEvent.dragOver(target, { dataTransfer }); act(() => vi.advanceTimersByTime(1000))
    expect(f.props.directory.toggle).toHaveBeenCalledTimes(1)
    fireEvent.dragLeave(target, { relatedTarget: document.body, dataTransfer })
    fireEvent.dragOver(target, { dataTransfer }); view.unmount()
    act(() => vi.advanceTimersByTime(1000))
    expect(f.props.directory.toggle).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})

test('外部文本和文件拖入不触发会话移动，伪造的内部身份也不接受', () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  const target = projectGroup()
  dataTransfer.setData('text/plain', 'one')
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(true)
  fireEvent.drop(target, { dataTransfer })
  fireEvent.dragStart(sessionHandle(), { dataTransfer })
  const type = dataTransfer.types.find(value => value !== 'text/plain')!
  dataTransfer.setData('Files', '')
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(true)
  fireEvent.drop(target, { dataTransfer })
  const internal = transfer()
  fireEvent.dragStart(sessionHandle(), { dataTransfer: internal })
  const forged = transfer(); forged.setData(type, 'forged')
  fireEvent.drop(target, { dataTransfer: forged })
  expect(f.organize).not.toHaveBeenCalled()
})

test('移动失败保留原行和选择，解除局部忙碌后允许用户重试', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  f.organize.mockRejectedValueOnce(new Error('fixture failed'))
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ })
  fireEvent.dragStart(sessionHandle(row), { dataTransfer }); fireEvent.drop(projectGroup(), { dataTransfer })
  await waitFor(() => expect(projectGroup()).not.toHaveAttribute('data-drop-state'))
  expect(sessionHandle(row)).toHaveAttribute('draggable', 'true')
  expect(f.entry.organization?.project_id).toBe('project')
  expect(screen.queryByText('codingAgent.sessionMoved')).not.toBeInTheDocument()
  expect(f.props.select).not.toHaveBeenCalled()
  fireEvent.dragStart(sessionHandle(row), { dataTransfer }); fireEvent.drop(projectGroup(), { dataTransfer })
  await waitFor(() => expect(f.organize).toHaveBeenCalledTimes(2))
})

test('来源切换或目标被删除后拒绝旧拖拽，迟到成功不打扰新来源', async () => {
  const f = dragFixture(), dataTransfer = transfer(), view = render(sidebar(f.props))
  fireEvent.dragStart(sessionHandle(), { dataTransfer })
  f.props.directory.state.projects = [f.project]
  fireEvent.drop(projectGroup(), { dataTransfer })
  expect(f.organize).not.toHaveBeenCalled()
  f.props.directory.state.projects.push({ ...f.project, id: 'second', name: 'Second' })
  view.rerender(sidebar(f.props))
  let finish!: () => void
  f.organize.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  fireEvent.dragStart(sessionHandle(), { dataTransfer })
  fireEvent.drop(projectGroup(), { dataTransfer })
  view.rerender(sidebar({ ...f.props, source: 'another' }))
  await act(async () => finish())
  expect(screen.queryByText('codingAgent.sessionMoved')).not.toBeInTheDocument()
  expect(f.props.directory.toggle).not.toHaveBeenCalled()
  fireEvent.drop(projectGroup(), { dataTransfer })
  expect(f.organize).toHaveBeenCalledTimes(1)
})

test('搜索时拖动才展示紧凑目标，结束后移除且不重复展开结果', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  f.props.query = 'Native'
  f.props.directory.window = group => ({ items: group === 'search' ? [{ ...f.entry, organization: f.entry.organization }] : [], loading: false, error: '', at: 0, dirty: false })
  render(sidebar(f.props))
  expect(screen.queryByRole('button', { name: 'Second' })).not.toBeInTheDocument()
  fireEvent.dragStart(sessionHandle(), { dataTransfer })
  expect(screen.getAllByRole('button', { name: /^Native task/ })).toHaveLength(1)
  fireEvent.dragOver(projectGroup(), { dataTransfer }); fireEvent.drop(projectGroup(), { dataTransfer })
  await waitFor(() => expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: 'second' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Second' })).not.toBeInTheDocument())
  expect(f.props.directory.toggle).not.toHaveBeenCalled()
})

test('按最新归属判断目标，其他写入忙碌时不启动拖拽', async () => {
  const f = dragFixture(), dataTransfer = transfer(), view = render(sidebar(f.props))
  fireEvent.dragStart(sessionHandle(), { dataTransfer })
  f.entry.organization = { ...f.entry.organization!, project_id: undefined }
  fireEvent.dragOver(projectGroup('codingAgent.otherSessions'), { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('move')
  fireEvent.drop(projectGroup('Project'), { dataTransfer })
  await waitFor(() => expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: 'project' }))
  await waitFor(() => expect(projectGroup('Project')).not.toHaveAttribute('data-drop-state'))
  f.props.directory.busy = true; view.rerender(sidebar(f.props))
  const handle = sessionHandle()
  expect(handle).toHaveAttribute('draggable', 'false')
  expect(fireEvent.dragStart(handle, { dataTransfer })).toBe(false)
  fireEvent.drop(projectGroup(), { dataTransfer })
  expect(f.organize).toHaveBeenCalledTimes(1)
})

test('项目悬停详情支持键盘打开、置顶和编辑，Escape 关闭且不切换会话', async () => {
  const f = fixture(), user = userEvent.setup()
  render(sidebar(f.props))
  expect(f.props.directory.summary).not.toHaveBeenCalled()
  const project = screen.getByRole('button', { name: 'Project', expanded: true })
  fireEvent.focus(project)
  const preview = await screen.findByRole('dialog', { name: 'codingAgent.projectDetails' })
  expect(await within(preview).findByText('codingAgent.projectSessionCount')).toBeInTheDocument()
  expect(within(preview).getByText('/project')).toBeInTheDocument()
  expect(within(preview).getByText('codingAgent.projectActiveCount')).toBeInTheDocument()
  await user.click(within(preview).getByRole('button', { name: 'codingAgent.pinProject' }))
  expect(f.props.directory.placeProject).toHaveBeenCalledExactlyOnceWith(f.project, { pinned: true })
  fireEvent.keyDown(document, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'codingAgent.projectDetails' })).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'codingAgent.projectActions' }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.editProject' }))
  expect(await screen.findByRole('textbox', { name: 'codingAgent.projectName' })).toHaveValue('Project')
  expect(f.props.select).not.toHaveBeenCalled()
})

test('鼠标停留后才打开项目详情，移入浮层仍可操作，移出后关闭', async () => {
  const f = fixture()
  render(sidebar(f.props))
  const heading = screen.getByRole('button', { name: 'Project' }).parentElement!
  fireEvent.mouseEnter(heading)
  expect(screen.queryByRole('dialog', { name: 'codingAgent.projectDetails' })).not.toBeInTheDocument()
  const preview = await screen.findByRole('dialog', { name: 'codingAgent.projectDetails' })
  fireEvent.mouseLeave(heading, { relatedTarget: preview })
  fireEvent.mouseEnter(preview.closest('.ant-popover')!)
  expect(within(preview).getByRole('button', { name: 'codingAgent.editProject' })).toBeInTheDocument()
  fireEvent.mouseLeave(preview.closest('.ant-popover')!, { relatedTarget: document.body })
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'codingAgent.projectDetails' })).not.toBeInTheDocument())
  expect(f.props.select).not.toHaveBeenCalled()
})

test('项目因滚动、折叠或窄布局不可见后关闭浮层，取消读取并释放观察', async () => {
  const f = fixture(), user = userEvent.setup(), observe = vi.fn(), disconnect = vi.fn()
  let intersection!: IntersectionObserverCallback
  const previous = globalThis.IntersectionObserver
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { intersection = callback }
    observe = observe
    disconnect = disconnect
  })
  try {
    const view = render(sidebar(f.props)), project = screen.getByRole('button', { name: 'Project' })
    const bounds = project.getBoundingClientRect()
    const hidden: IntersectionObserverEntry = { target: project, isIntersecting: false, intersectionRatio: 0, boundingClientRect: bounds, intersectionRect: bounds, rootBounds: null, time: 0 }
    fireEvent.focus(project)
    await screen.findByRole('dialog', { name: 'codingAgent.projectDetails' })
    expect(observe).toHaveBeenLastCalledWith(project)
    const previousIntersection = intersection
    act(() => intersection([hidden], {} as IntersectionObserver))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'codingAgent.projectDetails' })).not.toBeInTheDocument())
    expect(vi.mocked(f.props.directory.summary).mock.calls[0][1].aborted).toBe(true)
    expect(disconnect).toHaveBeenCalledTimes(observe.mock.calls.length)
    await user.click(screen.getByRole('button', { name: 'codingAgent.projectActions' }))
    await screen.findByRole('menuitem', { name: 'codingAgent.pinProject' })
    act(() => previousIntersection([hidden], {} as IntersectionObserver))
    expect(screen.getByRole('menuitem', { name: 'codingAgent.pinProject' })).toBeInTheDocument()
    act(() => intersection([hidden], {} as IntersectionObserver))
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: 'codingAgent.pinProject' })).not.toBeInTheDocument())
    expect(disconnect).toHaveBeenCalledTimes(observe.mock.calls.length)
    view.unmount()
    expect(f.props.select).not.toHaveBeenCalled()
  } finally { vi.stubGlobal('IntersectionObserver', previous) }
})

test('悬停读取失败只影响详情，重试可恢复，关闭后取消未完成请求', async () => {
  const f = fixture(), user = userEvent.setup()
  const read = vi.mocked(f.props.directory.summary)
  read.mockRejectedValueOnce(new Error('fixture preview failed')).mockResolvedValue({ sessions: 2 })
  const view = render(sidebar(f.props))
  fireEvent.focus(screen.getByRole('button', { name: 'Project' }))
  const preview = await screen.findByRole('dialog', { name: 'codingAgent.projectDetails' })
  await user.click(await within(preview).findByRole('button', { name: 'codingAgent.retry' }))
  expect(await within(preview).findByText('codingAgent.projectSessionCount')).toBeInTheDocument()
  expect(f.props.directory.setError).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /^Native task/ })).toBeInTheDocument()
  expect(read.mock.calls[1][2]).toBe(true)
  view.unmount()
  expect(read.mock.calls[1][1].aborted).toBe(true)
})

test('项目拖拽只提交相对顺序，与会话归组拖拽相互隔离', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: 'Second' }), target = screen.getByRole('button', { name: 'Project' }).parentElement!
  fireEvent.dragStart(row, { dataTransfer })
  expect(dataTransfer.effectAllowed).toBe('move')
  expect(sessionHandle()).toHaveAttribute('draggable', 'false')
  fireEvent.dragOver(target, { dataTransfer, clientY: -1 })
  expect(target).toHaveAttribute('data-sort-edge', 'before')
  expect(projectGroup('Project')).not.toHaveAttribute('data-drop-state')
  fireEvent.drop(target, { dataTransfer, clientY: -1 })
  fireEvent.drop(target, { dataTransfer, clientY: -1 })
  await waitFor(() => expect(f.props.directory.placeProject).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'second' }), { before_project_id: 'project' }))
  expect(f.organize).not.toHaveBeenCalled()
  expect(f.props.select).not.toHaveBeenCalled()
})

test('项目起拖、相邻原位置和列表空白保持移动反馈，取消落下不保存顺序', () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: 'Second' }), target = screen.getByRole('button', { name: 'Project' }).parentElement!, surface = projectGroup().parentElement!
  fireEvent.dragStart(row, { dataTransfer })
  expect(fireEvent.dragOver(row, { dataTransfer })).toBe(false)
  expect(dataTransfer.dropEffect).toBe('move')
  const unchanged = createEvent.dragOver(target, { dataTransfer })
  // jsdom 没有原生 DragEvent，显式补齐坐标以验证落回相邻原位置。
  Object.defineProperty(unchanged, 'clientY', { value: 1 })
  expect(fireEvent(target, unchanged)).toBe(false)
  expect(dataTransfer.dropEffect).toBe('move')
  expect(target).not.toHaveAttribute('data-sort-edge')
  fireEvent.dragOver(target, { dataTransfer, clientY: -1 })
  expect(target).toHaveAttribute('data-sort-edge', 'before')
  expect(fireEvent.dragOver(surface, { dataTransfer })).toBe(false)
  expect(dataTransfer.dropEffect).toBe('move')
  expect(target).not.toHaveAttribute('data-sort-edge')
  expect(fireEvent.drop(surface, { dataTransfer })).toBe(false)
  expect(row.closest('[data-dragging]')).toBeNull()
  expect(f.props.directory.placeProject).not.toHaveBeenCalled()
  expect(f.organize).not.toHaveBeenCalled()
})

test('项目排序拒绝跨置顶区域、外部数据和过期目标，Escape 清理指示线', () => {
  const f = dragFixture(), dataTransfer = transfer()
  f.project.pinned_at = 10
  const view = render(sidebar(f.props))
  const row = screen.getByRole('button', { name: 'Second' }), target = screen.getByRole('button', { name: 'Project' }).parentElement!
  dataTransfer.setData('text/plain', 'second')
  fireEvent.drop(target, { dataTransfer, clientY: -1 })
  fireEvent.dragStart(row, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer, clientY: -1 })
  expect(target).not.toHaveAttribute('data-sort-edge')
  expect(dataTransfer.dropEffect).toBe('none')
  fireEvent.drop(target, { dataTransfer, clientY: -1 })
  expect(f.props.directory.placeProject).not.toHaveBeenCalled()
  f.project.pinned_at = 0
  view.rerender(sidebar(f.props))
  fireEvent.dragStart(row, { dataTransfer })
  fireEvent.dragOver(target, { dataTransfer, clientY: -1 })
  expect(target).toHaveAttribute('data-sort-edge', 'before')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(target).not.toHaveAttribute('data-sort-edge')
  fireEvent.drop(target, { dataTransfer, clientY: -1 })
  fireEvent.dragStart(row, { dataTransfer })
  f.props.directory.state.projects = f.props.directory.state.projects.filter(p => p.id !== 'project')
  fireEvent.drop(target, { dataTransfer, clientY: -1 })
  expect(f.props.directory.placeProject).not.toHaveBeenCalled()
})

test('项目菜单提供同区域的上移下移，边界禁用且不改变置顶状态', async () => {
  const f = dragFixture(), user = userEvent.setup()
  render(sidebar(f.props))
  await user.click(screen.getAllByRole('button', { name: 'codingAgent.projectActions' })[0])
  const up = await screen.findByRole('menuitem', { name: 'codingAgent.moveUp' })
  expect(up).toHaveAttribute('aria-disabled', 'true')
  await user.click(screen.getByRole('menuitem', { name: 'codingAgent.moveDown' }))
  expect(f.props.directory.placeProject).toHaveBeenCalledExactlyOnceWith(f.project, { before_project_id: '' })
  expect(f.organize).not.toHaveBeenCalled()
  expect(f.props.directory.toggle).not.toHaveBeenCalled()
})
