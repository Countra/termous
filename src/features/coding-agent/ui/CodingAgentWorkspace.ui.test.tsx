import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway, CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import type { CodingAgentEvent, CodingAgentResult } from '#common/coding-agent'
import { TermousApiError } from '#shared/api'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))

test('未连接时隐藏会话侧栏及所有入口，不读取会话或修改项目', async () => {
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { source_id: '', generation: '', state: 'disconnected', capabilities: {} }, sequence: 1, sessions: [], interactions: [], closing: false }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    subscribe: vi.fn(() => () => undefined), discover: vi.fn().mockResolvedValue([]), command: vi.fn(),
  }
  const workspace = { state: vi.fn().mockResolvedValue({ revision: 1, projects: [] }), directory: vi.fn(), subscribe: vi.fn(() => () => undefined), saveProject: vi.fn() }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} workspaceApi={workspace as unknown as CodingAgentWorkspaceGateway} /></App></ConfigProvider>)
  await screen.findByRole('button', { name: /^Codex/ })
  expect(screen.queryByRole('navigation', { name: 'codingAgent.history' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'codingAgent.history' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'codingAgent.showSessions' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'codingAgent.hideSessions' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'codingAgent.newProject' })).not.toBeInTheDocument()
  expect(workspace.saveProject).not.toHaveBeenCalled()
  expect(workspace.directory).not.toHaveBeenCalled()
  expect(api.command).not.toHaveBeenCalled()
})

test('首次读取安装设置失败时在首页重试，成功前不探测默认安装', async () => {
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { source_id: '', generation: '', state: 'disconnected', capabilities: {} }, sequence: 1, sessions: [], interactions: [], closing: false }),
    settings: vi.fn().mockRejectedValueOnce(new Error('settings unavailable')).mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '/chosen/codex', recent_directories: [] } }),
    subscribe: vi.fn(() => () => undefined),
    discover: vi.fn().mockResolvedValue([{ id: 'chosen', kind: 'selected', path: '/chosen/codex', version: 'codex-cli fixture', available: true }]),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} /></App></ConfigProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('settings unavailable')
  const entry = screen.getByRole('button', { name: 'Codex' })
  expect(entry).toHaveAccessibleDescription('codingAgent.engineUnavailable')
  expect(entry).toBeDisabled()
  expect(api.discover).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.retry' }))
  await waitFor(() => expect(entry).toBeEnabled())
  expect(api.discover).toHaveBeenCalledExactlyOnceWith('/chosen/codex', expect.any(AbortSignal))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('切换历史保留各自草稿，详情抽屉不恢复执行且没有组件身份冲突', async () => {
  const user = userEvent.setup()
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const scope = { source_id: 'source', generation: 'one' }
  const sessions = ['Alpha', 'Beta'].map((title) => ({ id: title, title, preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 1 }))
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { ...scope, state: 'connected', capabilities: {} }, sequence: 1, sessions, interactions: [], closing: false }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    subscribe: vi.fn(() => () => undefined), discover: vi.fn(), command: vi.fn(),
    sessions: vi.fn().mockResolvedValue({ items: sessions }),
    session: vi.fn(async (_scope, id) => sessions.find((s) => s.id === id)),
    history: vi.fn(async (_scope, id) => ({ items: [{ id: 'answer', turn_id: 'turn', kind: 'agentMessage', text: `${id} answer` }], mode: 'items', truncated: false })),
    models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]), queue: vi.fn().mockResolvedValue({ items: [] }),
  }
  try {
    render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} /></App></ConfigProvider>)
    const home = await screen.findByRole('region', { name: 'codingAgent.sessionHomeTitle' })
    expect(within(home).getByRole('heading', { name: 'codingAgent.sessionHomeTitle' })).toBeVisible()
    expect(within(home).getAllByRole('button')).toHaveLength(1)
    expect(api.history).not.toHaveBeenCalled()
    await user.click(within(home).getByRole('button', { name: 'codingAgent.newSession' }))
    const creation = await screen.findByRole('dialog', { name: 'codingAgent.newSession' })
    await waitFor(() => expect(within(creation).getByRole('textbox')).toBeVisible())
    await user.click(within(creation).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(creation).not.toBeInTheDocument())
    await user.click(await screen.findByRole('button', { name: /^Alpha/ }))
    await screen.findByText('Alpha answer')
    expect(screen.queryByRole('heading', { name: 'codingAgent.sessionHomeTitle' })).not.toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'alpha draft')
    await user.click(screen.getByRole('button', { name: 'codingAgent.hideSessions' }))
    expect(screen.queryByRole('navigation', { name: 'codingAgent.history' })).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('alpha draft')
    expect(window.localStorage.getItem('termous.coding-agent.sidebar-collapsed')).toBe('true')
    await user.click(screen.getByRole('button', { name: 'codingAgent.showSessions' }))
    expect(screen.getByRole('navigation', { name: 'codingAgent.history' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Beta/ }))
    await screen.findByText('Beta answer')
    expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: /^Alpha/ }))
    expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('alpha draft')
    fireEvent.click(screen.getAllByRole('button', { name: 'codingAgent.details' })[0])
    await screen.findByRole('dialog')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(api.command).not.toHaveBeenCalled()
    expect(api.discover).not.toHaveBeenCalled()
    expect(errors.mock.calls).toEqual([])
  } finally { errors.mockRestore() }
})

test('历史会话显示最新失败原因，不被列表摘要覆盖，也不自动继续执行', async () => {
  const user = userEvent.setup()
  const session = { id: 'failed', title: 'Failed turn', preview: '', directory: '/fixture', status: 'notLoaded', loaded: false, created_at: 1, updated_at: 1 }
  const failure = { turn_id: 'turn', message: 'This account only allows Codex official clients', http_status: 403, will_retry: false }
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }, sequence: 1, sessions: [], interactions: [], closing: false }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    subscribe: vi.fn(() => () => undefined), command: vi.fn(),
    sessions: vi.fn().mockResolvedValue({ items: [session] }),
    session: vi.fn().mockResolvedValue({ ...session, failure }),
    history: vi.fn().mockResolvedValue({ items: [], mode: 'turns', truncated: false }),
    models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={{ source_id: 'source', session_id: 'failed' }} /></App></ConfigProvider>)
  const timeline = await screen.findByRole('region', { name: 'codingAgent.history' })
  const node = await within(timeline).findByRole('button', { name: 'codingAgent.turnFailed · HTTP 403' })
  expect(node).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText(failure.message)).not.toBeInTheDocument()
  await user.click(node)
  expect(within(timeline).getByText(failure.message)).toBeVisible()
  expect(within(timeline).getByText('codingAgent.providerForbidden')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(api.command).not.toHaveBeenCalled()
})

test('右键其他会话查看属性并重命名，当前对话和草稿保持原位', async () => {
  const user = userEvent.setup(), scope = { source_id: 'source', generation: 'one' }
  let sessions = ['Alpha', 'Beta'].map(id => ({ id, title: id, preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 2 }))
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { ...scope, state: 'connected', capabilities: {} }, sequence: 1, sessions, interactions: [], closing: false }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    subscribe: vi.fn(() => () => undefined), sessions: vi.fn(async () => ({ items: sessions })),
    session: vi.fn(async (_scope, id) => sessions.find(value => value.id === id)),
    history: vi.fn(async (_scope, id) => ({ items: [{ id: 'answer', turn_id: 'turn', kind: 'agentMessage', text: `${id} answer` }], mode: 'items', truncated: false })),
    models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]), queue: vi.fn().mockResolvedValue({ items: [] }),
    command: vi.fn(async (_action, id, body) => {
      sessions = sessions.map(value => value.id === id ? { ...value, title: body.title } : value)
      return { operation: { state: 'completed' }, session: sessions.find(value => value.id === id) }
    }),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={{ ...scope, session_id: 'Alpha' }} /></App></ConfigProvider>)
  await screen.findByText('Alpha answer')
  const draft = screen.getByPlaceholderText('codingAgent.placeholder')
  await user.type(draft, 'keep alpha draft')
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Beta/ }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.properties' }))
  const properties = await screen.findByRole('dialog', { name: 'codingAgent.properties' })
  await waitFor(() => expect(properties).toBeVisible())
  expect(api.session).toHaveBeenLastCalledWith(scope, 'Beta', expect.any(AbortSignal))
  expect(within(properties).getByText('Beta', { selector: 'strong' })).toBeVisible()
  expect(api.history.mock.calls.every(call => call[1] === 'Alpha')).toBe(true)
  expect(api.command).not.toHaveBeenCalled()
  await user.click(within(properties).getByRole('button', { name: 'codingAgent.close' }))
  await waitFor(() => expect(properties).not.toBeInTheDocument())
  fireEvent.contextMenu(screen.getByRole('button', { name: /^Beta/ }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.rename' }))
  const rename = await screen.findByRole('dialog', { name: 'codingAgent.rename' })
  await waitFor(() => expect(rename).toBeVisible())
  const input = within(rename).getByRole('textbox', { name: 'codingAgent.sessionName' })
  await user.clear(input); await user.type(input, 'Renamed Beta')
  await user.click(within(rename).getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(rename).not.toBeInTheDocument())
  expect(api.command).toHaveBeenCalledExactlyOnceWith('rename', 'Beta', expect.objectContaining({ ...scope, title: 'Renamed Beta' }))
  expect(screen.getByRole('button', { name: /^Renamed Beta/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /^Alpha/ })).toHaveAttribute('aria-current', 'true')
  expect(screen.getByText('Alpha answer')).toBeVisible()
  expect(draft).toHaveValue('keep alpha draft')
})

test('断开需明确确认，失败展示原因，重试成功后回到连接入口', async () => {
  const user = userEvent.setup()
  const connection = { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }
  let disconnected = false
  let finish!: () => void
  const api = {
    snapshot: vi.fn(async () => ({ connection: { ...connection, state: disconnected ? 'disconnected' : 'connected' }, sequence: disconnected ? 2 : 1, sessions: [], interactions: [], closing: false })),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    subscribe: vi.fn(() => () => undefined), sessions: vi.fn().mockResolvedValue({ items: [] }),
    models: vi.fn().mockResolvedValue([]), discover: vi.fn().mockResolvedValue([]),
    disconnect: vi.fn().mockRejectedValueOnce(new Error('断开请求失败，请重试')).mockImplementationOnce(() => new Promise<void>((resolve) => { finish = () => { disconnected = true; resolve() } })),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} /></App></ConfigProvider>)
  await user.click(await screen.findByRole('button', { name: 'codingAgent.disconnect' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'codingAgent.cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(api.disconnect).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'codingAgent.disconnect' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'codingAgent.confirm' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('断开请求失败，请重试')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(screen.getByRole('img', { name: 'codingAgent.connected' })).toBeVisible()

  await user.click(screen.getByRole('button', { name: 'codingAgent.disconnect' }))
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect(dialog).toBeVisible())
  await user.click(within(dialog).getByRole('button', { name: 'codingAgent.confirm' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(dialog).toBeVisible()
  expect(api.disconnect).toHaveBeenCalledTimes(2)
  expect(api.disconnect).toHaveBeenLastCalledWith({ source_id: 'source', generation: 'one' })
  finish()
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(await screen.findByRole('heading', { name: 'codingAgent.title' })).toBeVisible()
  expect(await screen.findByRole('button', { name: /^Codex/ })).toBeVisible()
})


test('项目点击直接继续，写入占用保留历史并可以重试或在原项目创建分支', async () => {
  const user = userEvent.setup()
  const scope = { source_id: 'source', generation: 'one' }
  const session = { id: 'one', title: 'Project session', preview: '', directory: '/project', status: 'notLoaded', loaded: false, created_at: 1, updated_at: 1 }
  const fork = { ...session, id: 'fork', title: 'Branched session', status: 'idle', loaded: true }
  const project = { id: 'project', name: 'Project', directories: [], revision: 1, created_at: 1, updated_at: 1 }
  const occupancy = new TermousApiError('active writer', 'CODING_AGENT_SESSION_IN_USE', 409)
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { ...scope, state: 'connected', capabilities: {} }, sequence: 1, sessions: [], interactions: [], closing: false }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    subscribe: vi.fn(() => () => undefined), models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]),
    queue: vi.fn().mockResolvedValue({ items: [] }),
    session: vi.fn(async (_scope, id) => id === fork.id ? fork : session),
    history: vi.fn(async () => ({ items: [{ id: 'answer', turn_id: 'turn', kind: 'agentMessage', text: 'Saved answer' }], mode: 'items', truncated: false })),
    command: vi.fn().mockRejectedValue(occupancy), operation: vi.fn(),
  }
  const workspace = {
    state: vi.fn().mockResolvedValue({ revision: 1, projects: [project] }),
    directory: vi.fn(async (_scope, query) => ({ revision: 1, items: query.view === 'project' ? [{ session, availability: 'available', organization: { engine_id: 'codex', source_id: 'source', session_id: session.id, origin: 'termous', project_id: project.id, revision: 1, summary: session } }] : [] })),
    subscribe: vi.fn(() => () => undefined), summary: vi.fn().mockResolvedValue({ sessions: 1, active_sessions: 0 }),
    create: vi.fn().mockResolvedValue({ session: fork, operation: { ...scope, id: 'fork-op', session_id: fork.id, action: 'fork', state: 'completed' } }),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} workspaceApi={workspace as unknown as CodingAgentWorkspaceGateway} target={{ source_id: 'source', session_id: session.id }} /></App></ConfigProvider>)
  await screen.findByText('Saved answer')
  expect(screen.getByRole('button', { name: 'codingAgent.resume' })).toBeVisible()
  expect(api.command).not.toHaveBeenCalled()
  const group = await screen.findByRole('button', { name: 'Project' })
  if (group.getAttribute('aria-expanded') === 'false') await user.click(group)
  const row = await screen.findByRole('button', { name: /^Project session/ })
  let finishResume!: (error: Error) => void
  api.command.mockImplementationOnce(() => new Promise((_resolve, reject) => { finishResume = reject }))
  await user.click(row)
  expect(api.command).toHaveBeenCalledExactlyOnceWith('resume', session.id, expect.objectContaining({ ...scope, confirmed: true }))
  expect(screen.getByText('codingAgent.continuingSession')).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  finishResume(occupancy)
  expect(await screen.findByText('codingAgent.sessionInUse')).toBeVisible()
  expect(screen.getByText('Saved answer')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'codingAgent.retry' }))
  expect(api.command).toHaveBeenCalledTimes(2)
  expect(api.operation).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.fork' }))
  expect(workspace.create).toHaveBeenCalledExactlyOnceWith('fork', session.id, expect.objectContaining({ project_id: project.id }))
  expect(await screen.findByText('Branched session')).toBeVisible()
  expect(screen.queryByText('codingAgent.sessionInUse')).not.toBeInTheDocument()
})

test('快速切换项目会话分别继续，重复点击不重发，迟到回执不会改变当前会话', async () => {
  const user = userEvent.setup()
  const scope = { source_id: 'source', generation: 'one' }
  const project = { id: 'project', name: 'Project', directories: [], revision: 1, created_at: 1, updated_at: 1 }
  const sessions = ['first', 'second'].map(id => ({ id, title: `Project ${id}`, preview: '', directory: '/project', status: 'notLoaded', loaded: false, created_at: 1, updated_at: 1 }))
  const replies = new Map<string, (value: CodingAgentResult) => void>()
  const snapshot = { connection: { ...scope, state: 'connected' as const, capabilities: {} }, sequence: 1, sessions: [], interactions: [], closing: false }
  let emit!: (event: CodingAgentEvent) => void
  const api = {
    snapshot: vi.fn().mockResolvedValue(snapshot),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    subscribe: vi.fn((listener: typeof emit) => { emit = listener; return () => undefined }), models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]),
    queue: vi.fn().mockResolvedValue({ items: [] }),
    session: vi.fn(async (_scope, id) => sessions.find(session => session.id === id)),
    history: vi.fn(async (_scope, id) => ({ items: [{ id: 'answer', turn_id: 'turn', kind: 'agentMessage', text: `History ${id}` }], mode: 'items', truncated: false })),
    command: vi.fn((_action, id: string) => new Promise<CodingAgentResult>(resolve => { replies.set(id, resolve) })),
  }
  const workspace = {
    state: vi.fn().mockResolvedValue({ revision: 1, projects: [project] }),
    directory: vi.fn(async (_scope, query) => ({ revision: 1, items: query.view === 'project' ? sessions.map(session => ({ session, availability: 'available', organization: { engine_id: 'codex', source_id: 'source', session_id: session.id, origin: 'termous', project_id: project.id, revision: 1, summary: session } })) : [] })),
    subscribe: vi.fn(() => () => undefined), summary: vi.fn().mockResolvedValue({ sessions: 2, active_sessions: 0 }),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} workspaceApi={workspace as unknown as CodingAgentWorkspaceGateway} /></App></ConfigProvider>)
  const group = await screen.findByRole('button', { name: 'Project' })
  if (group.getAttribute('aria-expanded') === 'false') await user.click(group)
  const first = await screen.findByRole('button', { name: /^Project first/ })
  const second = screen.getByRole('button', { name: /^Project second/ })
  await user.click(first)
  await user.click(second)
  await user.click(second)
  expect(api.command.mock.calls.map(([action, id]) => [action, id])).toEqual([['resume', 'first'], ['resume', 'second']])
  expect(await screen.findByText('History second')).toBeVisible()
  const historyReads = api.history.mock.calls.length
  await act(async () => replies.get('first')?.({ session: { ...sessions[0], loaded: true, status: 'idle' }, operation: { ...scope, id: 'first-op', session_id: 'first', action: 'resume', state: 'completed', created_at: '2026-11-19T00:00:00Z' } }))
  expect(screen.getByText('History second')).toBeVisible()
  expect(screen.queryByText('History first')).not.toBeInTheDocument()
  expect(screen.getByText('codingAgent.continuingSession')).toBeVisible()
  expect(api.history).toHaveBeenCalledTimes(historyReads)
  await user.click(first)
  await user.click(second)
  expect(api.command).toHaveBeenCalledTimes(2)

  const reconnected = { ...scope, generation: 'two' }
  act(() => emit({ ...reconnected, sequence: 2, type: 'connection', snapshot: { ...snapshot, connection: { ...snapshot.connection, ...reconnected }, sequence: 2 } }))
  expect(await screen.findByRole('button', { name: 'codingAgent.resume' })).toBeEnabled()
  expect(api.command).toHaveBeenCalledTimes(2)
  await act(async () => replies.get('second')?.({ session: { ...sessions[1], title: 'Old connection', loaded: true }, operation: { ...scope, id: 'second-op', session_id: 'second', action: 'resume', state: 'completed', created_at: '2026-11-19T00:00:00Z' } }))
  expect(screen.getByRole('button', { name: 'codingAgent.resume' })).toBeEnabled()
  expect(screen.queryByText('Old connection')).not.toBeInTheDocument()
})
