import { App, ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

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
    render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={{ source_id: 'source', session_id: 'Alpha' }} /></App></ConfigProvider>)
    await screen.findByText('Alpha answer')
    await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'alpha draft')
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
  expect(await screen.findByText(failure.message)).toBeVisible()
  expect(screen.getByText('codingAgent.turnFailed · HTTP 403')).toBeVisible()
  expect(api.command).not.toHaveBeenCalled()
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
  expect(screen.getByText('codingAgent.connected')).toBeVisible()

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
  expect(await screen.findByText('codingAgent.disconnected')).toBeVisible()
  expect(await screen.findByRole('button', { name: 'codingAgent.connect' })).toBeVisible()
})
