import { App, ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentSettingsPatch } from '#common/coding-agent'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test('通用权限只在全局确认后保存并同步菜单，不执行任务', async () => {
  // rc-util 在 test 环境复用标题 ID；使用真实 useId，避免隐藏菜单抢占新弹窗的可访问名称。
  vi.stubEnv('NODE_ENV', 'development')
  onTestFinished(() => { vi.unstubAllEnvs() })
  const session = { id: 'fixture', title: 'Fixture', preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 1, execution_settings: { access: { profile: ':workspace', sandbox: 'workspace-write', approval: 'on-request', reviewer: 'auto_review', preset: 'auto' } } }
  const saved = { installation_id: 'source', executable: '', recent_directories: [], codex: { context: { window: 258000 }, defaults: { reviewer: 'auto_review' }, mode_availability: { full_access: true } } }
  const presets = [
    { id: 'ask', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'user' } },
    { id: 'auto', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'auto_review' } },
    { id: 'full', available: true, options: { permissions: ':danger-full-access', approval: 'never', reviewer: 'user' } },
  ]
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }, sequence: 1, sessions: [session], interactions: [], closing: false }),
    settingsContext: vi.fn().mockResolvedValue({ presets, permissions: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: saved }),
    saveSettings: vi.fn(async (_revision: number, patch: CodingAgentSettingsPatch) => ({ revision: 2, value: { ...saved, codex: { ...saved.codex, ...patch.codex } } })),
    subscribe: vi.fn(() => () => undefined), command: vi.fn(),
    sessions: vi.fn().mockResolvedValue({ items: [session] }), session: vi.fn().mockResolvedValue(session),
    history: vi.fn().mockResolvedValue({ items: [], mode: 'items', truncated: false }),
    models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]), queue: vi.fn().mockResolvedValue({ items: [] }),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={{ source_id: 'source', session_id: session.id }} /></App></ConfigProvider>)
  const menu = await screen.findByRole('button', { name: 'codingAgent.approvalMenu' })
  await waitFor(() => expect(menu).toHaveTextContent('codingAgent.preset_auto'))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.settingsTitle' }))
  let dialog = await screen.findByRole('dialog', { name: 'codingAgent.settingsTitle' })
  await waitFor(() => expect(dialog).toBeVisible())
  expect(within(dialog).getByRole('tab', { name: 'codingAgent.generalSettings' })).toHaveAttribute('aria-selected', 'true')
  fireEvent.click(within(dialog).getByRole('switch', { name: 'codingAgent.fullAccess' }))
  expect(api.saveSettings).not.toHaveBeenCalled()
  expect(within(dialog).getByRole('switch', { name: 'codingAgent.fullAccess' })).toHaveAttribute('aria-checked', 'false')
  fireEvent.click(within(dialog).getByRole('tab', { name: 'codingAgent.currentSession' }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(api.saveSettings).toHaveBeenCalledExactlyOnceWith(1, { codex: { mode_availability: { full_access: false } } }))
  await waitFor(() => expect(dialog).not.toBeInTheDocument())
  fireEvent.click(menu)
  const popup = await screen.findByRole('dialog', { name: 'codingAgent.approvalMenu' })
  expect(within(popup).getByRole('button', { name: 'codingAgent.preset_full' })).toBeDisabled()
  expect(within(popup).getByRole('button', { name: 'codingAgent.preset_auto' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.keyDown(popup, { key: 'Escape' })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.settingsTitle' }))
  dialog = await screen.findByRole('dialog', { name: 'codingAgent.settingsTitle' })
  expect(within(dialog).getByRole('switch', { name: 'codingAgent.fullAccess' })).toHaveAttribute('aria-checked', 'false')
  fireEvent.click(within(dialog).getByRole('tab', { name: 'codingAgent.currentSession' }))
  expect(within(dialog).getByRole('tab', { name: 'codingAgent.currentSession' })).toHaveAttribute('aria-selected', 'true')
  expect(api.command).not.toHaveBeenCalled()
  expect(api.saveSettings).toHaveBeenCalledOnce()
})
