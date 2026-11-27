import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, expect, test, vi } from 'vitest'
import type { RemotePolicyEditor } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { remoteCopy } from '../model/copy'
import { codingScopeItemKey } from '../model/policyEditor'
import { RemoteCodingAccess } from './RemoteCodingAccess'

const copy = remoteCopy('en-US')
const scope = { device_ids: ['phone'], project_ids: ['one'], device_version: 'version', legacy: false }
const view: RemotePolicyEditor = {
  policy: { revision: 1, enabled: true, access_mode: 'custom', hosts: [], directories: [] },
  hosts: [], desktops: [],
  coding_devices: [{ id: 'phone', name: 'Phone', status: 'online' }, { id: 'pad', name: 'Tablet', status: 'offline' }],
  coding_projects: [{ id: 'one', name: 'First' }, { id: 'two', name: 'Second' }],
}

beforeAll(async () => { await changeLanguage('en-US') })

function panel(selection = scope, pending = new Set<string>()) {
  const change = vi.fn()
  const onRefresh = vi.fn()
  const props = { copy, pending, disabled: false, change, onRefresh }
  const result = render(<RemoteCodingAccess {...props} view={view} scope={selection} />)
  return { ...result, props, change, onRefresh }
}

test('设备和项目共用搜索与筛选，勾选直接修改授权范围', async () => {
  const user = userEvent.setup()
  const { change } = panel()
  expect(screen.getByRole('checkbox', { name: /Phone/ })).toBeChecked()
  expect(screen.queryByRole('button', { name: copy.save })).toBeNull()
  const search = screen.getByRole('textbox', { name: copy.codingSearch })
  await user.type(search, 'tablet')
  expect(screen.queryByRole('checkbox', { name: /Phone/ })).toBeNull()
  expect(screen.queryByRole('checkbox', { name: 'First' })).toBeNull()
  await user.click(screen.getByRole('checkbox', { name: /Tablet/ }))
  expect(change).toHaveBeenLastCalledWith({ kind: 'coding_scope_item', list: 'device_ids', id: 'pad', checked: true })
  await user.clear(search)
  await user.click(screen.getByRole('checkbox', { name: 'Second' }))
  expect(change).toHaveBeenLastCalledWith({ kind: 'coding_scope_item', list: 'project_ids', id: 'two', checked: true })
  await user.click(screen.getByRole('button', { name: 'Selected only' }))
  expect(screen.queryByRole('checkbox', { name: 'Second' })).toBeNull()
  expect(screen.getByRole('checkbox', { name: 'First' })).toBeChecked()
})

test('无已选项时可用键盘查看全部，搜索无结果时保留已选筛选', async () => {
  const user = userEvent.setup()
  const { rerender, props, change } = panel({ ...scope, device_ids: [], project_ids: [] })
  const filter = screen.getByRole('button', { name: 'Selected only', pressed: false })
  const search = screen.getByRole('textbox', { name: copy.codingSearch })
  await user.tab()
  expect(search).toHaveFocus()
  await user.tab()
  expect(filter).toHaveFocus()
  await user.keyboard(' ')
  expect(filter).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('status')).toHaveTextContent('No items selected')
  await user.click(screen.getByRole('button', { name: 'Show all' }))
  expect(filter).toHaveAttribute('aria-pressed', 'false')
  expect(search).toHaveFocus()
  expect(screen.getByRole('checkbox', { name: 'Second' })).toBeInTheDocument()

  rerender(<RemoteCodingAccess {...props} view={view} scope={{ ...scope, project_ids: [] }} />)
  await user.click(filter)
  expect(within(screen.getByRole('region', { name: copy.codingProjects })).getByText('No items selected')).toBeVisible()
  await user.type(search, 'missing')
  expect(screen.getByRole('status')).toHaveTextContent('No matches')
  await user.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(filter).toHaveAttribute('aria-pressed', 'true')
  expect(search).toHaveFocus()
  expect(screen.getByRole('checkbox', { name: /Phone/ })).toBeChecked()
  expect(screen.queryByRole('checkbox', { name: /Tablet/ })).toBeNull()
  expect(change).not.toHaveBeenCalled()
})

test('单项保存时阻止重复勾选，其他项目仍可编辑', async () => {
  const user = userEvent.setup()
  const { change } = panel(scope, new Set([codingScopeItemKey('device_ids', 'phone')]))
  const phone = screen.getByRole('checkbox', { name: /Phone/ })
  expect(phone).toHaveAttribute('aria-busy', 'true')
  await user.click(phone)
  expect(change).not.toHaveBeenCalled()
  await user.click(screen.getByRole('checkbox', { name: 'Second' }))
  expect(change).toHaveBeenCalledExactlyOnceWith({ kind: 'coding_scope_item', list: 'project_ids', id: 'two', checked: true })
})

test('可信设备暂不可核对时仍可立即取消已有选择', async () => {
  const user = userEvent.setup()
  const { change, onRefresh } = panel({ ...scope, device_version: '' })
  expect(screen.getByRole('checkbox', { name: 'Second' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: copy.refresh }))
  expect(onRefresh).toHaveBeenCalledOnce()
  await user.click(screen.getByRole('checkbox', { name: /Phone/ }))
  expect(change).toHaveBeenCalledExactlyOnceWith({ kind: 'coding_scope_item', list: 'device_ids', id: 'phone', checked: false })
})

test('需要重新选择范围的旧授权，完成两组选择并确认后才替换', async () => {
  const user = userEvent.setup()
  const { change } = panel({ ...scope, device_ids: [], project_ids: [], legacy: true })
  expect(screen.getByText(copy.codingLegacyHint)).toBeInTheDocument()
  await user.click(screen.getByRole('checkbox', { name: /Phone/ }))
  expect(screen.getByRole('button', { name: copy.codingReplaceLegacy })).toBeDisabled()
  await user.click(screen.getByRole('checkbox', { name: 'First' }))
  expect(change).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: copy.codingReplaceLegacy }))
  const buttons = await vi.waitFor(() => {
    const matches = screen.getAllByRole('button', { name: copy.codingReplaceLegacy })
    expect(matches).toHaveLength(2)
    return matches
  })
  await user.click(buttons[1])
  expect(change).toHaveBeenCalledExactlyOnceWith({ kind: 'coding_scope', coding_scope: {
    device_ids: ['phone'], project_ids: ['one'], device_version: 'version',
  } })
})

test('可直接转换的旧授权仍用即时勾选，完全控制显示范围摘要', async () => {
  const { rerender, props, change } = panel({ ...scope, legacy: true })
  await userEvent.click(screen.getByRole('checkbox', { name: /Phone/ }))
  expect(change).toHaveBeenCalledExactlyOnceWith({ kind: 'coding_scope_item', list: 'device_ids', id: 'phone', checked: false })
  rerender(<RemoteCodingAccess {...props} view={{ ...view, policy: { ...view.policy, access_mode: 'full' } }} scope={scope} />)
  expect(screen.getByText(copy.codingFull)).toBeInTheDocument()
  expect(screen.queryByRole('checkbox')).toBeNull()
})
