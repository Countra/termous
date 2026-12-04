import { App as AntdApp, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { HostAsset } from '#entities/host-asset'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import { SessionProfileQuickConnect } from './SessionProfileQuickConnect'
import styles from './SessionQuickConnect.module.scss'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const host: HostAsset = {
  id: 'server', name: 'Production server', platform: 'linux', group_id: '',
  tags: [], favorite: true, note: 'Release server', created_at: '', updated_at: '',
}
const profile: SSHAccessProfile = {
  id: 'deploy-profile', host_id: host.id, name: 'Deployment route',
  address: '2001:db8::10', port: 2202, username: 'deploy', auth_method: 'private_key',
  credential_id: 'credential', fingerprint_policy: 'confirm_on_change',
  is_default: false, sort_order: 1, last_connected_at: '2026-10-16T00:00:00Z', created_at: '', updated_at: '',
}

function renderMenu(options: { onConnect?: (profileId: string) => Promise<void>; actionBusy?: boolean; profiles?: SSHAccessProfile[] } = {}) {
  const onConnect = vi.fn(options.onConnect ?? (async () => undefined))
  const onOpenLauncher = vi.fn()
  const menu = (active: boolean) => <ConfigProvider theme={{ token: { motion: false, zIndexPopupBase: 3000 } }}>
    <AntdApp><SessionProfileQuickConnect intent="terminal" hosts={[host]} sshAccessProfiles={options.profiles ?? [profile]}
      triggerLabel="new-ssh" active={active} actionBusy={options.actionBusy} onOpenLauncher={onOpenLauncher} onConnect={onConnect} /></AntdApp>
  </ConfigProvider>
  const view = render(menu(true))
  return { ...view, onConnect, onOpenLauncher, setActive: (active: boolean) => view.rerender(menu(active)) }
}

async function detailsTooltip(trigger: HTMLElement) {
  let tooltip: HTMLElement | null = null
  await waitFor(() => {
    tooltip = document.getElementById(trigger.getAttribute('aria-describedby') ?? '')
    expect(tooltip).toBeVisible()
  })
  return tooltip!
}

test('同一主机的默认和非默认 SSH 配置都可选中，连接提交点击行的 Profile ID', async () => {
  const user = userEvent.setup()
  const { onConnect } = renderMenu({ profiles: [profile, {
    ...profile, id: 'default-profile', name: 'Default SSH', username: 'root', port: 22, is_default: true, sort_order: 0,
  }] })
  await user.click(screen.getByRole('button', { name: 'new-ssh' }))
  const dialog = within(await screen.findByRole('dialog', { name: 'workbench.quickConnect.profiles.terminal' }))
  expect(dialog.getByRole('button', { name: /Default SSH/ })).toBeEnabled()
  const secondary = dialog.getByRole('button', { name: /Deployment route/ })
  expect(secondary).toBeEnabled()
  await user.type(dialog.getByRole('textbox'), 'Production server{Enter}')
  expect(onConnect).not.toHaveBeenCalled()
  await user.click(secondary)
  expect(onConnect).toHaveBeenCalledExactlyOnceWith('deploy-profile')
})

test('切离工作站时关闭快捷连接菜单并清空查询', async () => {
  const user = userEvent.setup()
  const { setActive, onConnect } = renderMenu()
  const trigger = screen.getByRole('button', { name: 'new-ssh' })
  await user.click(trigger)
  await user.type(await screen.findByRole('textbox'), 'Deployment')
  setActive(false)
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  setActive(true)
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await user.click(trigger)
  expect(await screen.findByRole('textbox')).toHaveValue('')
  expect(onConnect).not.toHaveBeenCalled()
})

test('SSH 更多连接收起快捷菜单并清空搜索，打开完整连接页而不发起连接', async () => {
  const user = userEvent.setup()
  const { onConnect, onOpenLauncher } = renderMenu()
  const trigger = screen.getByRole('button', { name: 'new-ssh' })
  await user.click(trigger)
  await user.type(await screen.findByRole('textbox'), 'no-match')
  await user.click(screen.getByRole('button', { name: 'workbench.quickConnect.moreConnections' }))
  expect(onOpenLauncher).toHaveBeenCalledTimes(1)
  expect(onConnect).not.toHaveBeenCalled()
  await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
  await user.click(trigger)
  // 重开后先等待入场准备完成，同时确认搜索重置与候选项可见。
  await waitFor(() => {
    expect(screen.getByRole('textbox')).toHaveValue('')
    expect(screen.getByRole('button', { name: /Deployment route/ })).toBeVisible()
  })
})

test('SSH 连接进行中禁用更多连接，完成后恢复入口', async () => {
  const user = userEvent.setup()
  let finish!: () => void
  const pending = new Promise<void>((resolve) => { finish = resolve })
  const { onOpenLauncher } = renderMenu({ onConnect: () => pending })
  const trigger = screen.getByRole('button', { name: 'new-ssh' })
  await user.click(trigger)
  await user.click(await screen.findByRole('button', { name: /Deployment route/ }))
  const more = screen.getByRole('button', { name: 'workbench.quickConnect.moreConnections' })
  expect(more).toBeDisabled()
  await user.click(more)
  expect(onOpenLauncher).not.toHaveBeenCalled()
  await act(async () => finish())
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await user.click(trigger)
  expect(await screen.findByRole('button', { name: 'workbench.quickConnect.moreConnections' })).toBeEnabled()
})

test('工作站操作繁忙时禁用更多连接入口', async () => {
  const user = userEvent.setup()
  const { onOpenLauncher } = renderMenu({ actionBusy: true })
  await user.click(screen.getByRole('button', { name: 'new-ssh' }))
  const more = await screen.findByRole('button', { name: 'workbench.quickConnect.moreConnections' })
  expect(more).toBeDisabled()
  await user.click(more)
  expect(onOpenLauncher).not.toHaveBeenCalled()
})

test('SSH 悬停展示完整 IPv6 端点、认证与最近访问，查看详情不触发连接', async () => {
  const user = userEvent.setup()
  const { onConnect } = renderMenu()
  await user.click(screen.getByRole('button', { name: 'new-ssh' }))
  const row = await screen.findByRole('button', { name: /Deployment route/ })
  await user.hover(row)
  const tooltip = await detailsTooltip(row)
  expect(within(tooltip).getByText('deploy@[2001:db8::10]:2202')).toBeVisible()
  expect(within(tooltip).getByText('hosts.auth.private_key')).toBeVisible()
  expect(within(tooltip).getByText('Release server')).toBeVisible()
  expect(within(tooltip).getByText('workbench.hostLauncher.lastConnected')).toBeVisible()
  expect(row).toHaveAttribute('aria-describedby', tooltip.id)
  expect(onConnect).not.toHaveBeenCalled()

  fireEvent.scroll(row.closest(`.${styles.list}`)!)
  await waitFor(() => expect(tooltip).not.toBeInTheDocument())
})

test('SSH 键盘聚焦可查看详情，关闭后重开不会残留浮卡', async () => {
  const user = userEvent.setup()
  renderMenu()
  const trigger = screen.getByRole('button', { name: 'new-ssh' })
  await user.click(trigger)
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus())
  const row = await screen.findByRole('button', { name: /Deployment route/ })
  await act(async () => row.focus())
  const tooltip = await detailsTooltip(row)
  await user.click(trigger)
  await waitFor(() => expect(tooltip).not.toBeInTheDocument())
  await user.click(trigger)
  await waitFor(() => expect(screen.getByRole('button', { name: /Deployment route/ })).toBeVisible())
  expect(screen.queryByText('Release server')).not.toBeInTheDocument()
})
