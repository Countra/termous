import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import type { CodingAgentEvent } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test('全局权限刷新后同步菜单，独立会话设置随连接代次切换', async () => {
  // 使用真实 useId，避免 rc-util 在测试中复用菜单的可访问名称 ID。
  vi.stubEnv('NODE_ENV', 'development')
  onTestFinished(() => { vi.unstubAllEnvs() })
  const session = { id: 'fixture', title: 'Fixture', preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 1, execution_settings: { access: { profile: ':workspace', sandbox: 'workspace-write', approval: 'on-request', reviewer: 'auto_review', preset: 'auto' } } }
  const saved = { installation_id: 'source', executable: '', recent_directories: [], codex: { context: { window: 258000 }, defaults: { reviewer: 'auto_review' }, mode_availability: { full_access: true } } }
  const presets = [
    { id: 'ask', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'user' } },
    { id: 'auto', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'auto_review' } },
    { id: 'full', available: true, options: { permissions: ':danger-full-access', approval: 'never', reviewer: 'user' } },
  ]
  const initial = { connection: { engine_id: 'codex', source_id: 'source', generation: 'one', state: 'connected' as const, capabilities: {} }, sequence: 1, sessions: [session], interactions: [], closing: false }
  let onEvent!: (event: CodingAgentEvent) => void
  const api = {
    snapshot: vi.fn().mockResolvedValue(initial),
    settingsContext: vi.fn().mockResolvedValue({ presets, permissions: [], context: { window: 512000, compact_limit: 327000 }, compact_scope: 'body_after_prefix', warnings: ['approval catalog warning'], approval_policies: [], reviewers: [] }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: saved }),
    saveSettings: vi.fn(),
    subscribe: vi.fn((callback: typeof onEvent) => { onEvent = callback; return () => undefined }),
    command: vi.fn().mockResolvedValue({ session, operation: { state: 'completed' } }),
    sessions: vi.fn().mockResolvedValue({ items: [session] }), session: vi.fn().mockResolvedValue(session),
    history: vi.fn().mockResolvedValue({ items: [], mode: 'items', truncated: false }),
    models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]), queue: vi.fn().mockResolvedValue({ items: [] }),
  }
  const openGlobalSettings = vi.fn(() => {
    expect(screen.queryByRole('dialog', { name: 'codingAgent.sessionSettings' })).not.toBeInTheDocument()
  })
  const tree = (settingsVersion: number) => <ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} settingsVersion={settingsVersion} onOpenSettings={openGlobalSettings} target={{ source_id: 'source', session_id: session.id }} /></App></ConfigProvider>
  const view = render(tree(0))
  const menu = await screen.findByRole('button', { name: 'codingAgent.approvalMenu' })
  await waitFor(() => expect(menu).toHaveTextContent('codingAgent.preset_auto'))
  api.settings.mockResolvedValue({ revision: 2, value: { ...saved, codex: { ...saved.codex, mode_availability: { full_access: false } } } })
  view.rerender(tree(1))
  fireEvent.click(menu)
  const popup = await screen.findByRole('dialog', { name: 'codingAgent.approvalMenu' })
  await waitFor(() => expect(within(popup).getByRole('button', { name: 'codingAgent.preset_full' })).toBeDisabled())
  expect(within(popup).getByRole('button', { name: 'codingAgent.preset_auto' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.keyDown(popup, { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: / · codingAgent\.sessionActions$/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'codingAgent.sessionSettings' }))
  const dialogName = 'codingAgent.sessionSettings'
  const dialog = await screen.findByRole('dialog', { name: dialogName })
  await waitFor(() => expect(dialog).toBeVisible())
  expect(screen.getByRole('button', { name: 'codingAgent.approvalMenu' })).toBe(menu)
  expect(within(dialog).getByText('Codex')).toBeInTheDocument()
  expect(within(dialog).getByRole('tablist')).toHaveAttribute('aria-orientation', 'vertical')
  const parameters = within(dialog).getByRole('tab', { name: 'codingAgent.sessionParameters', selected: true })
  expect(within(dialog).getByRole('tabpanel')).toHaveTextContent('Fixture')
  expect(within(dialog).queryByRole('switch', { name: 'codingAgent.fullAccess' })).not.toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
  fireEvent.click(within(dialog).getByRole('tab', { name: 'codingAgent.contextSettings' }))
  const contextPanel = within(dialog).getByRole('tabpanel', { name: 'codingAgent.contextSettings' })
  expect(await within(contextPanel).findByText('codingAgent.workspaceContextConfig')).toBeVisible()
  expect(within(contextPanel).getAllByText('codingAgent.nativeValueUnavailable')).toHaveLength(2)
  expect(within(contextPanel).getByText(`${(512000).toLocaleString()} tokens`)).toBeVisible()
  expect(within(contextPanel).getByText(`${(327000).toLocaleString()} tokens`)).toBeVisible()
  expect(within(contextPanel).getByText('codingAgent.compactScopeValues.body_after_prefix')).toBeVisible()
  expect(within(contextPanel).queryByRole('spinbutton')).not.toBeInTheDocument()
  const usage = { input_tokens: 390000, output_tokens: 10000, cached_input_tokens: null, total_tokens: 400000, context_window: 258000,
    last: { input_tokens: 128000, output_tokens: 1000, cached_input_tokens: null, total_tokens: 129000, reasoning_output_tokens: null, cache_write_input_tokens: null } }
  act(() => onEvent({ ...initial.connection, type: 'usage', session_id: session.id, sequence: 2, usage }))
  expect(within(contextPanel).getByText('258.00K tokens')).toHaveAttribute('title', `${(258000).toLocaleString()} tokens`)
  expect(within(contextPanel).getByText('129.00K tokens')).toHaveAttribute('title', `${(129000).toLocaleString()} tokens`)
  expect(within(contextPanel).getByText('50%')).toBeVisible()
  expect(within(contextPanel).queryByText('400.00K tokens')).not.toBeInTheDocument()
  fireEvent.click(parameters)
  fireEvent.keyDown(parameters, { key: 'ArrowDown' })
  const permissions = within(dialog).getByRole('tab', { name: 'codingAgent.sessionPermissions', selected: true })
  expect(permissions).toHaveFocus()
  expect(within(dialog).getByText('approval catalog warning')).toBeVisible()
  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.preset_ask' }))
  fireEvent.click(parameters)
  expect(within(dialog).getByRole('button', { name: 'codingAgent.save' })).toBeEnabled()
  const footer = within(dialog).getByRole('contentinfo')
  const reset = within(footer).getByRole('button', { name: 'codingAgent.resetChanges' })
  expect(reset).toBeEnabled()
  fireEvent.click(reset)
  expect(reset).toBeDisabled()
  expect(within(footer).getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
  fireEvent.click(permissions)
  expect(within(dialog).getByRole('button', { name: 'codingAgent.preset_auto' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.preset_ask' }))
  expect(api.command).not.toHaveBeenCalled()

  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.globalSettings' }))
  expect(openGlobalSettings).not.toHaveBeenCalled()
  fireEvent.click(await within(dialog).findByRole('button', { name: 'codingAgent.discardChanges' }))
  await waitFor(() => expect(openGlobalSettings).toHaveBeenCalledExactlyOnceWith())
  expect(screen.getByRole('button', { name: 'codingAgent.approvalMenu' })).toBe(menu)

  fireEvent.click(screen.getByRole('button', { name: dialogName }))
  const reopened = await screen.findByRole('dialog', { name: dialogName })
  expect(within(reopened).getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
  fireEvent.click(within(reopened).getByRole('tab', { name: 'codingAgent.sessionPermissions' }))
  await waitFor(() => expect(within(reopened).getByRole('button', { name: 'codingAgent.preset_ask' })).toBeEnabled())
  fireEvent.click(within(reopened).getByRole('button', { name: 'codingAgent.preset_ask' }))
  fireEvent.click(within(reopened).getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(reopened).not.toBeInTheDocument())
  expect(api.command).toHaveBeenCalledExactlyOnceWith('settings', session.id, expect.objectContaining({
    source_id: 'source', generation: 'one', options: presets[0].options,
  }))
  fireEvent.click(screen.getByRole('button', { name: dialogName }))
  const switching = await screen.findByRole('dialog', { name: dialogName })
  fireEvent.click(within(switching).getByRole('tab', { name: 'codingAgent.sessionPermissions' }))
  await waitFor(() => expect(within(switching).getByRole('button', { name: 'codingAgent.preset_ask' })).toBeEnabled())
  let rejectSettings!: (cause: Error) => void
  api.command.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSettings = reject }))
  fireEvent.click(within(switching).getByRole('button', { name: 'codingAgent.preset_ask' }))
  fireEvent.click(within(switching).getByRole('button', { name: 'codingAgent.save' }))
  expect(api.command).toHaveBeenCalledTimes(2)
  const nextConnection = { ...initial.connection, generation: 'two' }
  act(() => onEvent({ ...nextConnection, type: 'connection', sequence: 3, snapshot: { ...initial, connection: nextConnection, sequence: 3 } }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'codingAgent.approvalMenu' })).toBeInTheDocument())
  expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument()
  await act(async () => rejectSettings(new Error('old connection settings failed')))
  expect(screen.queryByText('old connection settings failed')).not.toBeInTheDocument()
  expect(api.command).toHaveBeenCalledTimes(2)
  expect(api.saveSettings).not.toHaveBeenCalled()
})
