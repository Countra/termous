import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSettingsContext } from '#common/coding-agent'
import { CodingAgentPermissionAvailability } from './CodingAgentPermissionAvailability'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const saved = { installation_id: 'source', executable: '', recent_directories: [], codex: { context: { window: 258000 }, defaults: { reviewer: 'auto_review' }, mode_availability: { full_access: true } } }
const context: CodingAgentSettingsContext = { permissions: [], presets: [{ id: 'full', available: true, options: {} }], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }

test('开关只提交可用性，等待保存回读且阻止重复提交', async () => {
  let finish!: () => void
  const save = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))
  const props = { saved, context, busy: false, save }
  const view = (value: typeof props) => <ConfigProvider theme={{ token: { motion: false } }}><CodingAgentPermissionAvailability {...value} /></ConfigProvider>
  const { rerender } = render(view(props))
  expect(screen.getByRole('switch', { name: 'codingAgent.defaultPermissions' })).toBeDisabled()
  const toggle = screen.getByRole('switch', { name: 'codingAgent.fullAccess' })
  fireEvent.click(toggle)
  fireEvent.click(toggle)
  expect(save).toHaveBeenCalledExactlyOnceWith({ codex: { mode_availability: { full_access: false } } })
  expect(toggle).toHaveAttribute('aria-checked', 'true')
  expect(toggle).toBeDisabled()
  await act(async () => finish())
  rerender(view({ ...props, saved: { ...saved, codex: { ...saved.codex, mode_availability: { full_access: false } } } }))
  expect(toggle).toHaveAttribute('aria-checked', 'false')
  expect(toggle).not.toBeDisabled()
})

test('保存失败保留原值并支持键盘重试，其他设置提交期间禁用', async () => {
  const user = userEvent.setup()
  const save = vi.fn().mockRejectedValueOnce(new Error('revision conflict')).mockResolvedValue(undefined)
  const props = { saved, context, busy: false, save }
  const { rerender } = render(<CodingAgentPermissionAvailability {...props} />)
  const toggle = screen.getByRole('switch', { name: 'codingAgent.fullAccess' })
  toggle.focus()
  await user.keyboard(' ')
  expect(await screen.findByRole('alert')).toHaveTextContent('revision conflict')
  expect(toggle).toHaveAttribute('aria-checked', 'true')
  await waitFor(() => expect(toggle).not.toBeDisabled())
  toggle.focus()
  await user.keyboard(' ')
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  rerender(<CodingAgentPermissionAvailability {...props} busy />)
  expect(toggle).toBeDisabled()
})

test('本地开关不能解除原生限制，已有启用偏好仍允许关闭', async () => {
  const save = vi.fn().mockResolvedValue(undefined)
  const restricted = { ...context, presets: [{ id: 'full', available: false, reason: 'managed restriction', options: {} }] }
  const { rerender } = render(<CodingAgentPermissionAvailability saved={{ ...saved, codex: { ...saved.codex, mode_availability: { full_access: false } } }} context={restricted} busy={false} save={save} />)
  const toggle = screen.getByRole('switch', { name: 'codingAgent.fullAccess' })
  expect(toggle).toBeDisabled()
  expect(screen.getByText('managed restriction')).toBeVisible()
  fireEvent.click(toggle)
  expect(save).not.toHaveBeenCalled()
  rerender(<CodingAgentPermissionAvailability saved={saved} context={restricted} busy={false} save={save} />)
  expect(toggle).not.toBeDisabled()
  fireEvent.click(toggle)
  await waitFor(() => expect(save).toHaveBeenCalledExactlyOnceWith({ codex: { mode_availability: { full_access: false } } }))
})
