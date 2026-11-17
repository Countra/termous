import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentAccessSettings, CodingAgentSettingsContext } from '#common/coding-agent'
import { CodingAgentApprovalMenu } from './CodingAgentApprovalMenu'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const access: CodingAgentAccessSettings = { profile: ':workspace', sandbox: 'workspace-write', approval: 'on-request', reviewer: 'user', preset: 'ask' }
const context: CodingAgentSettingsContext = {
  permissions: [], approval_policies: ['on-request', 'never'], reviewers: ['user', 'auto_review'], context: {}, compact_scope: '', warnings: [],
  presets: [
    { id: 'ask', available: true, options: { permissions: ':workspace', approval: 'on-request', reviewer: 'user' } },
    { id: 'auto', available: false, reason: 'native-unavailable', options: { permissions: ':workspace', approval: 'on-request', reviewer: 'auto_review' } },
    { id: 'full', available: true, options: { permissions: ':danger-full-access', approval: 'never', reviewer: 'user' } },
  ],
}
const props = { access, context, disabled: false, apply: vi.fn() }
const menu = (value: typeof props & { fullAccessEnabled?: boolean }) => <ConfigProvider theme={{ token: { motion: false } }}><CodingAgentApprovalMenu {...value} /></ConfigProvider>

async function openMenu() {
  const trigger = screen.getByRole('button', { name: 'codingAgent.approvalMenu' })
  fireEvent.click(trigger)
  const dialog = await screen.findByRole('dialog', { name: 'codingAgent.approvalMenu' })
  await waitFor(() => expect(dialog).toBeVisible())
  return { trigger, dialog }
}

test('展示原生选中状态和禁用原因，键盘跳过不可用项，Escape 返回入口', async () => {
  render(menu(props))
  const { trigger, dialog } = await openMenu()
  const ask = within(dialog).getByRole('button', { name: 'codingAgent.preset_ask' })
  const full = within(dialog).getByRole('button', { name: 'codingAgent.preset_full' })
  expect(ask).toHaveAttribute('aria-pressed', 'true')
  expect(within(dialog).getByRole('heading', { name: 'codingAgent.approvalQuestion' })).toBeVisible()
  expect(within(ask).getByText('codingAgent.preset_askHint')).toBeVisible()
  expect(full).toHaveAttribute('data-full-access', 'true')
  expect(within(dialog).getByRole('button', { name: 'codingAgent.preset_auto' })).toBeDisabled()
  expect(within(dialog).getByText('native-unavailable')).toBeVisible()
  await waitFor(() => expect(ask).toHaveFocus())
  fireEvent.keyDown(ask, { key: 'ArrowDown' })
  expect(full).toHaveFocus()
  fireEvent.keyDown(full, { key: 'Home' })
  expect(ask).toHaveFocus()
  fireEvent.keyDown(ask, { key: 'Escape' })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger).toHaveFocus()
})

test('提交中不重复写入，不把成功回执当作已确认权限', async () => {
  let resolve!: () => void
  const apply = vi.fn(() => new Promise<void>((done) => { resolve = done }))
  const { rerender } = render(menu({ ...props, apply }))
  const { trigger, dialog } = await openMenu()
  const full = within(dialog).getByRole('button', { name: 'codingAgent.preset_full' })
  fireEvent.click(full)
  fireEvent.click(full)
  expect(apply).toHaveBeenCalledExactlyOnceWith(context.presets[2].options)
  expect(full).toBeDisabled()
  expect(trigger).toHaveTextContent('codingAgent.preset_ask')
  await act(async () => resolve())
  expect(trigger).toHaveTextContent('codingAgent.preset_ask')
  rerender(menu({ ...props, apply, access: { ...access, preset: 'full' } }))
  expect(trigger).toHaveTextContent('codingAgent.preset_full')
  expect(trigger).toHaveAttribute('data-full-access', 'true')
})

test('原生拒绝保留原选中项和菜单，选择当前项不重置原生策略', async () => {
  const apply = vi.fn().mockRejectedValue(new Error('native rejected'))
  render(menu({ ...props, apply }))
  const { dialog, trigger } = await openMenu()
  const full = within(dialog).getByRole('button', { name: 'codingAgent.preset_full' })
  fireEvent.click(full)
  await waitFor(() => expect(full).not.toBeDisabled())
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const ask = within(dialog).getByRole('button', { name: 'codingAgent.preset_ask' })
  expect(ask).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(ask)
  expect(apply).toHaveBeenCalledTimes(1)
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
})

test('自定义权限保留说明，不伪选标准项，菜单不提供底部设置入口', async () => {
  render(menu({ ...props, access: { ...access, profile: 'team', preset: 'custom' }, disabled: true }))
  const { dialog } = await openMenu()
  expect(within(dialog).getByText('codingAgent.customPermissionHint')).toBeVisible()
  for (const preset of context.presets) {
    const choice = within(dialog).getByRole('button', { name: `codingAgent.preset_${preset.id}` })
    expect(choice).toBeDisabled()
    expect(choice).toHaveAttribute('aria-pressed', 'false')
  }
  expect(within(dialog).getAllByRole('button')).toHaveLength(context.presets.length)
})

test('Full access 可用性变化不改变原生代我审批，关闭后其他模式仍可选择', async () => {
  const apply = vi.fn().mockResolvedValue(undefined)
  const available = { ...context, presets: context.presets.map((preset) => ({ ...preset, available: true })) }
  const value = { ...props, apply, context: available, access: { ...access, reviewer: 'auto_review', preset: 'auto' }, fullAccessEnabled: true }
  const { rerender } = render(menu(value))
  const { trigger, dialog } = await openMenu()
  const full = within(dialog).getByRole('button', { name: 'codingAgent.preset_full' })
  expect(full).not.toBeDisabled()
  expect(full).toHaveAttribute('aria-pressed', 'false')
  expect(trigger).toHaveTextContent('codingAgent.preset_auto')
  rerender(menu({ ...value, fullAccessEnabled: false }))
  expect(full).toBeDisabled()
  expect(trigger).toHaveTextContent('codingAgent.preset_auto')
  fireEvent.click(full)
  expect(apply).not.toHaveBeenCalled()
  const ask = within(dialog).getByRole('button', { name: 'codingAgent.preset_ask' })
  expect(ask).not.toBeDisabled()
  fireEvent.click(ask)
  await waitFor(() => expect(apply).toHaveBeenCalledExactlyOnceWith(available.presets[0].options))
})

test('关闭模式入口后仍如实展示已生效的完全访问，不自动提交降级', async () => {
  const apply = vi.fn()
  render(menu({ ...props, apply, fullAccessEnabled: false, access: { ...access, preset: 'full' } }))
  const { trigger, dialog } = await openMenu()
  expect(trigger).toHaveTextContent('codingAgent.preset_full')
  const full = within(dialog).getByRole('button', { name: 'codingAgent.preset_full' })
  expect(full).toHaveAttribute('aria-pressed', 'true')
  expect(full).toBeDisabled()
  expect(within(full).getByText('codingAgent.fullAccessModeDisabled')).toBeVisible()
  expect(within(dialog).getByText('codingAgent.fullAccessStillActive')).toBeVisible()
  expect(apply).not.toHaveBeenCalled()
})
