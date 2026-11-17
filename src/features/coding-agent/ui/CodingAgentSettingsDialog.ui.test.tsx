import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSession, CodingAgentSettings, CodingAgentSettingsContext } from '#common/coding-agent'
import { CodingAgentSettingsDialog } from './CodingAgentSettingsDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, values?: { value?: string; defaultValue?: string }) => values?.value ? `${key}: ${values.value}` : values?.defaultValue ?? key }) }))

const context: CodingAgentSettingsContext = { context: { window: 258000, compact_limit: 240000 }, compact_scope: 'body_after_prefix', native_permissions: { sandbox: 'read-only', approval: 'never', reviewer: 'auto_review' }, permissions: [{ id: ':workspace', description: '', allowed: true, options: { permissions: ':workspace' } }], presets: [], approval_policies: ['on-request', 'never'], reviewers: ['user', 'auto_review'], warnings: [] }
const connection = { source_id: 'source', generation: 'one', state: 'connected', capabilities: {}, context_config: { window: 258000 } }
const saved = { installation_id: 'source', executable: 'codex', recent_directories: [], codex: { context: {}, defaults: {} } }
const session: CodingAgentSession = { id: 'session', directory: '/workspace', title: '', preview: '', created_at: 1, updated_at: 1, status: 'idle', loaded: true, execution_settings: { model: 'native-model', effort: 'high', mode: 'plan', access: { profile: ':workspace', sandbox: 'workspace-write', approval: 'on-request', reviewer: 'user', preset: 'ask' } }, usage: { context_window: 245000, input_tokens: null, output_tokens: null, total_tokens: null, cached_input_tokens: null } }

const presetContext: CodingAgentSettingsContext = { ...context, presets: [
  { id: 'ask', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'user' } },
  { id: 'full', available: true, options: { permissions: ':danger-full-access', approval: 'never', reviewer: 'user' } },
] }

test('权限卡片修改完整组合，应用后仍等待原生确认', async () => {
  const apply = vi.fn().mockResolvedValue(undefined), save = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={saved} connection={connection} context={presetContext} session={session} initialTab="session" loading={false} retry={vi.fn()} busy={false} save={save} apply={apply} close={vi.fn()} /></ConfigProvider>)
  const ask = screen.getByRole('button', { name: 'ask' }), full = screen.getByRole('button', { name: 'full' })
  await waitFor(() => expect(ask).toBeVisible())
  expect(ask).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(full)
  expect(full).toHaveAttribute('aria-pressed', 'true')
  expect(apply).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.applySession' }))
  await waitFor(() => expect(apply).toHaveBeenCalledExactlyOnceWith(presetContext.presets[1].options))
  await waitFor(() => expect(ask).toHaveAttribute('aria-pressed', 'true'))
  expect(screen.getByText('codingAgent.settingsSubmitted')).toBeVisible()
  expect(save).not.toHaveBeenCalled()
})

test('新会话预设只保存默认值，清除原有沙箱字段且不应用到当前会话', async () => {
  const apply = vi.fn(), save = vi.fn().mockResolvedValue(undefined)
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={{ ...saved, codex: { context: {}, defaults: { sandbox: 'read-only' } } }} connection={connection} context={presetContext} session={session} initialTab="session" loading={false} retry={vi.fn()} busy={false} save={save} apply={apply} close={vi.fn()} /></ConfigProvider>)
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.newSessionDefaults' }))
  const advanced = screen.getByText('codingAgent.advancedPermissions').closest('details')
  expect(advanced).toHaveAttribute('open')
  fireEvent.click(screen.getByRole('button', { name: 'ask' }))
  expect(advanced).toHaveAttribute('open')
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ codex: { defaults: presetContext.presets[0].options } }))
  expect(apply).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.resetInherit' }))
  expect(screen.getByRole('button', { name: 'ask' })).toHaveAttribute('aria-pressed', 'false')
})

test('离线设置只保存当前分组，并明确下次连接生效', async () => {
  const save = vi.fn().mockResolvedValue(undefined), apply = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={{ installation_id: 'source', executable: 'codex', recent_directories: [], codex: { context: {}, defaults: { sandbox: 'read-only' } } }} connection={{ source_id: '', generation: '', state: 'disconnected', capabilities: {} }} loading={false} retry={vi.fn()} busy={false} save={save} apply={apply} close={vi.fn()} /></ConfigProvider>)
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' }), { target: { value: '258000' } })
  fireEvent.change(screen.getByRole('spinbutton', { name: 'codingAgent.compactLimit' }), { target: { value: '300000' } })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(save).toHaveBeenCalledWith({ codex: { context: { window: 258000, compact_limit: 300000 } } }))
  await waitFor(() => expect(screen.getByText('codingAgent.savedNextConnection')).toBeVisible())
  expect(apply).not.toHaveBeenCalled()
})

test('保存失败保留输入，恢复继承只替换新会话默认值', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('conflict')).mockResolvedValue(undefined)
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog initialTab="defaults" saved={{ installation_id: '', executable: '', recent_directories: [], codex: { context: { window: 258000 }, defaults: { permissions: ':workspace' } } }} connection={{ source_id: '', generation: '', state: 'disconnected', capabilities: {} }} loading={false} retry={vi.fn()} busy={false} save={save} apply={vi.fn()} close={vi.fn()} /></ConfigProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.resetInherit' }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(screen.getByText('conflict')).toBeVisible())
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(save).toHaveBeenLastCalledWith({ codex: { defaults: {} } }))
})

test('明确展示当前会话和工作区原生配置值，读取不转成覆盖', async () => {
  const save = vi.fn().mockResolvedValue(undefined), apply = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={saved} connection={connection} context={context} session={session} initialTab="session" loading={false} retry={vi.fn()} busy={false} save={save} apply={apply} close={vi.fn()} /></ConfigProvider>)
  await waitFor(() => expect(screen.getByText('native-model')).toBeVisible())
  expect(screen.getByText('high')).toBeVisible()
  expect(screen.getByText('plan')).toBeVisible()
  expect(screen.getByText('codingAgent.confirmedNativeValue: codingAgent.workspaceWrite (:workspace)')).toBeVisible()
  expect(screen.getByText('codingAgent.confirmedNativeValue: on-request')).toBeVisible()
  expect(screen.getByText('codingAgent.confirmedNativeValue: user')).toBeVisible()
  expect(screen.getByRole('button', { name: 'codingAgent.applySession' })).toBeDisabled()
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.newSessionDefaults' }))
  expect(screen.getByText('codingAgent.nativeConfiguredValue: codingAgent.readOnly (read-only)')).toBeVisible()
  expect(screen.getByText('codingAgent.nativeConfiguredValue: never')).toBeVisible()
  expect(screen.getByText('codingAgent.nativeConfiguredValue: auto_review')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(save).toHaveBeenCalledWith({ codex: { defaults: {} } }))
  expect(apply).not.toHaveBeenCalled()
})

test('只提交主动选择的审批字段，不回写其他原生权限', async () => {
  const apply = vi.fn().mockResolvedValue(undefined)
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={saved} connection={connection} context={context} session={session} initialTab="session" loading={false} retry={vi.fn()} busy={false} save={vi.fn()} apply={apply} close={vi.fn()} /></ConfigProvider>)
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'codingAgent.approval' }))
  fireEvent.click(await screen.findByText('never', { selector: '.ant-select-item-option-content' }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.applySession' }))
  await waitFor(() => expect(apply).toHaveBeenCalledExactlyOnceWith({ approval: 'never' }))
})

test('上下文区分配置读取、连接覆盖和会话统计，继承草稿不会固化原生数字', async () => {
  const save = vi.fn().mockResolvedValue(undefined)
  const props = { saved, connection, context, session, loading: false, retry: vi.fn(), busy: false, save, apply: vi.fn(), close: vi.fn() }
  const { rerender } = render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog {...props} /></ConfigProvider>)
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  await waitFor(() => expect(screen.getByText(`codingAgent.nativeConfiguredValue: ${(258000).toLocaleString()} tokens`)).toBeVisible())
  expect(screen.getByText(`codingAgent.nativeConfiguredValue: ${(240000).toLocaleString()} tokens`)).toBeVisible()
  expect(screen.getByText(`${(245000).toLocaleString()} tokens`)).toBeVisible()
  expect(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' })).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ codex: { context: { window: undefined, compact_limit: undefined } } }))
  await waitFor(() => expect(screen.getByText('codingAgent.savedNextConnection')).toBeVisible())
  fireEvent.change(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' }), { target: { value: '300000' } })
  rerender(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog {...props} context={{ ...context, context: { window: 270000 } }} /></ConfigProvider>)
  expect(screen.getByText(`codingAgent.nativeConfiguredValue: ${(270000).toLocaleString()} tokens`)).toBeVisible()
  expect(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' })).toHaveValue('300000')
  expect(screen.getByText('codingAgent.nativeConfiguredValue: codingAgent.nativeValueUnavailable')).toBeVisible()
})

test('原生缺少统计与阈值时不使用连接覆盖伪造读取值', async () => {
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={saved} connection={connection} context={{ ...context, context: {} }} loading={false} retry={vi.fn()} busy={false} save={vi.fn()} apply={vi.fn()} close={vi.fn()} /></ConfigProvider>)
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.contextSettings' }))
  expect(screen.getAllByText('codingAgent.nativeConfiguredValue: codingAgent.nativeValueUnavailable')).toHaveLength(2)
  await waitFor(() => expect(screen.getByText(`${(258000).toLocaleString()} tokens`)).toBeVisible())
  expect(screen.getByRole('spinbutton', { name: 'codingAgent.contextWindow' })).toHaveValue('')
})

test.each(['session', 'defaults'] as const)('关闭入口阻止 %s 中待提交的完全访问草稿，保留草稿供调整', async (initialTab) => {
  const save = vi.fn(), apply = vi.fn()
  const props = { saved, connection, context: presetContext, session, initialTab, loading: false, retry: vi.fn(), busy: false, save, apply, close: vi.fn() }
  const view = (value: CodingAgentSettings) => <ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog {...props} saved={value} /></ConfigProvider>
  const { rerender } = render(view(saved))
  const full = screen.getByRole('button', { name: 'full' })
  await waitFor(() => expect(full).toBeVisible())
  fireEvent.click(full)
  rerender(view({ ...saved, codex: { ...saved.codex, mode_availability: { full_access: false } } }))
  expect(full).toHaveAttribute('aria-pressed', 'true')
  const submit = screen.getByRole('button', { name: initialTab === 'session' ? 'codingAgent.applySession' : 'codingAgent.save' })
  expect(submit).toBeDisabled()
  fireEvent.click(submit)
  expect(save).not.toHaveBeenCalled()
  expect(apply).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'ask' }))
  expect(submit).not.toBeDisabled()
})

test('关闭入口不抹除已有完全访问默认值，保存时仍原样保留', async () => {
  const save = vi.fn().mockResolvedValue(undefined), apply = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={{ ...saved, codex: { ...saved.codex, defaults: presetContext.presets[1].options, mode_availability: { full_access: false } } }} connection={connection} context={presetContext} initialTab="defaults" loading={false} retry={vi.fn()} busy={false} save={save} apply={apply} close={vi.fn()} /></ConfigProvider>)
  const full = screen.getByRole('button', { name: 'full' })
  await waitFor(() => expect(full).toBeVisible())
  expect(full).toHaveAttribute('aria-pressed', 'true')
  expect(full).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.save' }))
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ codex: { defaults: presetContext.presets[1].options } }))
  expect(apply).not.toHaveBeenCalled()
})

test('never 时审核方不参与审批，恢复按需审批后保留原审核方草稿', async () => {
  const apply = vi.fn().mockResolvedValue(undefined)
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentSettingsDialog saved={saved} connection={connection} context={context} session={session} initialTab="session" loading={false} retry={vi.fn()} busy={false} save={vi.fn()} apply={apply} close={vi.fn()} /></ConfigProvider>)
  const policy = screen.getByRole('combobox', { name: 'codingAgent.approval' })
  const reviewer = screen.getByRole('combobox', { name: 'codingAgent.reviewer' })
  await waitFor(() => expect(reviewer).toBeVisible())
  fireEvent.mouseDown(reviewer)
  fireEvent.click(await screen.findByText('auto_review', { selector: '.ant-select-item-option-content' }))
  fireEvent.mouseDown(policy)
  fireEvent.click(await screen.findByText('never', { selector: '.ant-select-item-option-content' }))
  expect(reviewer).toBeDisabled()
  expect(screen.getByText('codingAgent.reviewerInactiveHint')).toBeVisible()
  fireEvent.mouseDown(policy)
  fireEvent.click(await screen.findByText('on-request', { selector: '.ant-select-item-option-content' }))
  expect(reviewer).not.toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.applySession' }))
  await waitFor(() => expect(apply).toHaveBeenCalledExactlyOnceWith({ approval: 'on-request', reviewer: 'auto_review' }))
})
