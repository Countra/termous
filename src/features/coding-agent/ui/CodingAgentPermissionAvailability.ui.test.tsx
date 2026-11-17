import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSettingsContext } from '#common/coding-agent'
import { CodingAgentPermissionAvailability } from './settings/CodingAgentPermissionAvailability'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const context: CodingAgentSettingsContext = { permissions: [], presets: [{ id: 'full', available: true, options: {} }], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }

test('权限开关只更新受控草稿，支持键盘切换且默认权限不可修改', async () => {
  const user = userEvent.setup(), change = vi.fn()
  function Draft() {
    const [enabled, setEnabled] = useState(true)
    return <CodingAgentPermissionAvailability enabled={enabled} context={context} disabled={false} change={value => { change(value); setEnabled(value) }} />
  }
  render(<Draft />)
  expect(screen.getByRole('switch', { name: 'codingAgent.defaultPermissions' })).toBeDisabled()
  const toggle = screen.getByRole('switch', { name: 'codingAgent.fullAccess' })
  toggle.focus()
  await user.keyboard(' ')
  expect(change).toHaveBeenCalledExactlyOnceWith(false)
  expect(toggle).toHaveAttribute('aria-checked', 'false')
  await user.keyboard(' ')
  expect(change).toHaveBeenLastCalledWith(true)
})

test('保存期间禁止修改，原生限制下仍允许关闭已启用的入口', () => {
  const change = vi.fn(), restricted = { ...context, presets: [{ id: 'full', available: false, reason: 'managed restriction', options: {} }] }
  const { rerender } = render(<CodingAgentPermissionAvailability enabled={false} context={restricted} disabled={false} change={change} />)
  const toggle = screen.getByRole('switch', { name: 'codingAgent.fullAccess' })
  expect(toggle).toBeDisabled()
  expect(screen.getByText('managed restriction')).toBeVisible()
  fireEvent.click(toggle)
  expect(change).not.toHaveBeenCalled()
  rerender(<CodingAgentPermissionAvailability enabled context={restricted} disabled={false} change={change} />)
  expect(toggle).toBeEnabled()
  fireEvent.click(toggle)
  expect(change).toHaveBeenCalledExactlyOnceWith(false)
  rerender(<CodingAgentPermissionAvailability enabled context={restricted} disabled change={change} />)
  expect(toggle).toBeDisabled()
})
