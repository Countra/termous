import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App, ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentDirectoryEntry } from '#common/coding-workspace'
import type { CodingAgentDirectoryState } from '../../model/useCodingAgentDirectory'
import { CodingAgentDirectorySidebar } from './CodingAgentDirectorySidebar'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))

function fixture() {
  const entry: CodingAgentDirectoryEntry = { session: { id: 'one', title: 'Native task', preview: '', directory: '/project', status: 'idle', loaded: false, created_at: 1, updated_at: 2 }, availability: 'available', organization: { engine_id: 'codex', source_id: 'source', session_id: 'one', origin: 'termous', project_id: 'project', revision: 2, summary: { id: 'one', title: '', preview: '', directory: '', status: '', loaded: false, created_at: 1, updated_at: 2 } } }
  const project = { id: 'project', name: 'Project', directories: [{ id: 'dir', path: '/project' }], revision: 1, created_at: 1, updated_at: 1 }
  const organize = vi.fn().mockResolvedValue(undefined)
  const directory = {
    state: { revision: 2, projects: [project] }, expanded: new Set(['pinned', 'project:project', 'other']), error: '', busy: false,
    window: (group: string) => ({ items: group === 'project:project' ? [entry] : [], loading: false, error: '', at: 0, dirty: false }),
    setError: vi.fn(), organize, toggle: vi.fn(), load: vi.fn(), saveProject: vi.fn(), deleteProject: vi.fn(),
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
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.properties' }))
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
  return { effectAllowed: 'none', dropEffect: 'none', get types() { return [...values.keys()] }, setData: (type: string, value: string) => values.set(type, value), getData: vi.fn((type: string) => values.get(type) ?? '') }
}
function sidebar(props: ReturnType<typeof fixture>['props']) {
  return <ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentDirectorySidebar {...props} /></App></ConfigProvider>
}
function projectGroup(name = 'Second') { return screen.getByRole('button', { name }).closest('section')! }

test('拖到折叠项目时局部高亮并只提交一次，保持当前会话和置顶状态', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  f.entry.organization!.pinned_at = 100
  f.props.directory.window = group => ({ items: group === 'pinned' ? [{ ...f.entry, organization: f.entry.organization }] : [], loading: false, error: '', at: 0, dirty: false })
  let finish!: () => void
  f.organize.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ }), target = projectGroup()
  expect(row).toHaveAttribute('draggable', 'true')
  expect(row).toHaveAccessibleDescription('codingAgent.dragSessionHint')
  expect(screen.getByRole('button', { name: 'codingAgent.unpin' })).not.toHaveAttribute('draggable')
  fireEvent.dragStart(row, { dataTransfer })
  expect(dataTransfer.effectAllowed).toBe('move')
  expect(row.closest('[data-dragging]')).not.toBeNull()
  fireEvent.dragOver(target, { dataTransfer })
  expect(target).toHaveAttribute('data-drop-state', 'target')
  expect(dataTransfer.getData).not.toHaveBeenCalled()
  fireEvent.drop(target, { dataTransfer })
  expect(target).toHaveAttribute('data-drop-state', 'moving')
  expect(target).toHaveAttribute('aria-busy', 'true')
  expect(row).toHaveAttribute('draggable', 'false')
  fireEvent.drop(target, { dataTransfer })
  fireEvent.dragEnd(row, { dataTransfer })
  expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: 'second' })
  await act(async () => finish())
  expect(target).not.toHaveAttribute('data-drop-state')
  expect(f.props.directory.toggle).toHaveBeenCalledExactlyOnceWith('project:second')
  expect(await screen.findByText('codingAgent.sessionMoved')).toBeInTheDocument()
  expect(f.entry.organization?.pinned_at).toBe(100)
  expect(f.props.select).not.toHaveBeenCalled()
})

test('原分组和置顶区不接受归组，拖回其他会话只清除项目', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  fireEvent.dragStart(screen.getByRole('button', { name: /^Native task/ }), { dataTransfer })
  fireEvent.dragOver(projectGroup('Project'), { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('none')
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

test('跨过分组内子元素保持高亮，离开或 Escape 取消后不再接受放下', () => {
  const f = dragFixture(), dataTransfer = transfer()
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ }), target = projectGroup()
  fireEvent.dragStart(row, { dataTransfer }); fireEvent.dragOver(target, { dataTransfer })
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
    const row = screen.getByRole('button', { name: /^Native task/ }), target = projectGroup()
    fireEvent.dragStart(row, { dataTransfer }); fireEvent.dragOver(target, { dataTransfer })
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
  fireEvent.dragStart(screen.getByRole('button', { name: /^Native task/ }), { dataTransfer })
  const type = dataTransfer.types.find(value => value !== 'text/plain')!
  dataTransfer.setData('Files', '')
  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(true)
  fireEvent.drop(target, { dataTransfer })
  const internal = transfer()
  fireEvent.dragStart(screen.getByRole('button', { name: /^Native task/ }), { dataTransfer: internal })
  const forged = transfer(); forged.setData(type, 'forged')
  fireEvent.drop(target, { dataTransfer: forged })
  expect(f.organize).not.toHaveBeenCalled()
})

test('移动失败保留原行和选择，解除局部忙碌后允许用户重试', async () => {
  const f = dragFixture(), dataTransfer = transfer()
  f.organize.mockRejectedValueOnce(new Error('fixture failed'))
  render(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ })
  fireEvent.dragStart(row, { dataTransfer }); fireEvent.drop(projectGroup(), { dataTransfer })
  await waitFor(() => expect(projectGroup()).not.toHaveAttribute('data-drop-state'))
  expect(row).toHaveAttribute('draggable', 'true')
  expect(f.entry.organization?.project_id).toBe('project')
  expect(screen.queryByText('codingAgent.sessionMoved')).not.toBeInTheDocument()
  expect(f.props.select).not.toHaveBeenCalled()
  fireEvent.dragStart(row, { dataTransfer }); fireEvent.drop(projectGroup(), { dataTransfer })
  await waitFor(() => expect(f.organize).toHaveBeenCalledTimes(2))
})

test('来源切换或目标被删除后拒绝旧拖拽，迟到成功不打扰新来源', async () => {
  const f = dragFixture(), dataTransfer = transfer(), view = render(sidebar(f.props))
  fireEvent.dragStart(screen.getByRole('button', { name: /^Native task/ }), { dataTransfer })
  f.props.directory.state.projects = [f.project]
  fireEvent.drop(projectGroup(), { dataTransfer })
  expect(f.organize).not.toHaveBeenCalled()
  f.props.directory.state.projects.push({ ...f.project, id: 'second', name: 'Second' })
  view.rerender(sidebar(f.props))
  let finish!: () => void
  f.organize.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  fireEvent.dragStart(screen.getByRole('button', { name: /^Native task/ }), { dataTransfer })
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
  fireEvent.dragStart(screen.getByRole('button', { name: /^Native task/ }), { dataTransfer })
  expect(screen.getAllByRole('button', { name: /^Native task/ })).toHaveLength(1)
  fireEvent.dragOver(projectGroup(), { dataTransfer }); fireEvent.drop(projectGroup(), { dataTransfer })
  await waitFor(() => expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: 'second' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Second' })).not.toBeInTheDocument())
  expect(f.props.directory.toggle).not.toHaveBeenCalled()
})

test('按最新归属判断目标，其他写入忙碌时不启动拖拽', async () => {
  const f = dragFixture(), dataTransfer = transfer(), view = render(sidebar(f.props))
  fireEvent.dragStart(screen.getByRole('button', { name: /^Native task/ }), { dataTransfer })
  f.entry.organization = { ...f.entry.organization!, project_id: undefined }
  fireEvent.dragOver(projectGroup('codingAgent.otherSessions'), { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('none')
  fireEvent.drop(projectGroup('Project'), { dataTransfer })
  await waitFor(() => expect(f.organize).toHaveBeenCalledExactlyOnceWith('one', { project_id: 'project' }))
  await waitFor(() => expect(projectGroup('Project')).not.toHaveAttribute('data-drop-state'))
  f.props.directory.busy = true; view.rerender(sidebar(f.props))
  const row = screen.getByRole('button', { name: /^Native task/ })
  expect(row).toHaveAttribute('draggable', 'false')
  expect(fireEvent.dragStart(row, { dataTransfer })).toBe(false)
  fireEvent.drop(projectGroup(), { dataTransfer })
  expect(f.organize).toHaveBeenCalledTimes(1)
})
