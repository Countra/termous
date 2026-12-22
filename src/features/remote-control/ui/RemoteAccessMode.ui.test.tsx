import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { beforeAll, expect, test, vi } from 'vitest'
import type { RemoteLauncher, RemotePolicyReceipt, RemoteResult } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { deferred, policyGateway } from '../../../test/remotePolicyEditor'
import { RemoteAccountAccess } from './RemoteAccountAccess'

const bridge = vi.hoisted(() => ({ current: undefined as RemoteLauncher | undefined }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ remoteControl: bridge.current }) }))
beforeAll(async () => { await changeLanguage('zh-CN') })
function view(accessCatalogVersion?: string) {
  return <ConfigProvider theme={{ token: { motion: false } }} button={{ autoInsertSpace: false }}>
    <RemoteAccountAccess generation="account" currentDevice="current" trusted accessCatalogVersion={accessCatalogVersion}>
      {() => null}
    </RemoteAccountAccess>
  </ConfigProvider>
}
async function open() { fireEvent.click(screen.getByRole('button', { name: '管理访问范围' })); await screen.findByRole('radio', { name: '完全控制' }) }

test('实际启用完全控制时确认一次，模式往返保持自定义范围且不关闭弹窗', async () => {
  const { api } = policyGateway({ hosts: [{ id: 'build', terminal_file_access: true }] })
  bridge.current = api; render(view()); await open()
  fireEvent.click(screen.getByRole('radio', { name: '完全控制' }))
  await screen.findByText('允许完全控制？')
  expect(api.changePolicy).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '允许' }))
  await waitFor(() => expect(api.changePolicy).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(screen.getByRole('radio', { name: '自定义' })).toBeEnabled())
  fireEvent.click(screen.getByRole('radio', { name: '自定义' }))
  await waitFor(() => expect(api.changePolicy).toHaveBeenCalledTimes(2))
  expect(screen.getByRole('checkbox', { name: '构建主机' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: '生产主机' })).not.toBeChecked()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

test('总开关关闭时切换模式不提前授权，开启完全控制才确认', async () => {
  const { api } = policyGateway({ enabled: false })
  bridge.current = api; render(view()); await open()
  fireEvent.click(screen.getByRole('radio', { name: '完全控制' }))
  await waitFor(() => expect(api.changePolicy).toHaveBeenCalledTimes(1))
  expect(screen.queryByText('允许完全控制？')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('switch', { name: '允许远程控制' }))
  await screen.findByText('允许完全控制？'); fireEvent.click(screen.getByRole('button', { name: '取消' }))
  expect(api.changePolicy).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('switch', { name: '允许远程控制' })).not.toBeChecked()
})

test('权限刷新会取消原有的完全控制确认，不能沿用到新的策略', async () => {
  const gateway = policyGateway({ enabled: false, access_mode: 'full' })
  bridge.current = gateway.api
  const page = render(view('before'))
  await open()
  const toggle = screen.getByRole('switch', { name: '允许远程控制' })
  fireEvent.click(toggle)
  await screen.findByRole('button', { name: '允许' })
  gateway.apply(4, { kind: 'mode', mode: 'custom' })
  page.rerender(view('after'))
  await waitFor(() => expect(screen.getByRole('radio', { name: '自定义' })).toBeChecked())
  expect(screen.queryByRole('button', { name: '允许' })).toBeNull()
  expect(toggle).not.toBeChecked()
  expect(gateway.api.changePolicy).not.toHaveBeenCalled()
})

test('总开关待确认期间不能依据乐观状态切换访问模式', async () => {
  const pending = deferred<RemoteResult<RemotePolicyReceipt>>()
  const gateway = policyGateway({}, { changePolicy: vi.fn(() => pending.promise) })
  bridge.current = gateway.api
  render(view())
  await open()
  fireEvent.click(screen.getByRole('switch', { name: '允许远程控制' }))
  const full = screen.getByRole('radio', { name: '完全控制' })
  expect(full).toBeDisabled()
  await act(async () => pending.resolve(gateway.apply(4, { kind: 'enabled', enabled: false })))
  expect(full).toBeEnabled()
  expect(gateway.api.changePolicy).toHaveBeenCalledTimes(1)
})

test('控制安全桌面只提示尚未打开的前置权限', async () => {
  const { api } = policyGateway({ host_desktop: { observe: true, control: true, secure_capture: false, secure_control: false } })
  bridge.current = api; render(view()); await open()
  fireEvent.click(screen.getByRole('tab', { name: /设备桌面/ }))
  const secure = screen.getByRole('switch', { name: '允许控制安全桌面' })
  expect(secure).toBeDisabled()
  expect(secure).toHaveAccessibleDescription('请先开启「观看安全桌面」。')
  expect(api.changePolicy).not.toHaveBeenCalled()
})

test('设备桌面权限依赖原子提交，关闭观看一并撤销控制与安全桌面', async () => {
  const { api } = policyGateway({ host_desktop: { observe: true, control: true, secure_capture: true, secure_control: true } })
  bridge.current = api; render(view()); await open()
  fireEvent.click(screen.getByRole('tab', { name: /设备桌面/ }))
  fireEvent.click(screen.getByRole('switch', { name: '允许观看设备桌面' }))
  await waitFor(() => expect(api.changePolicy).toHaveBeenCalledWith('account', expect.any(String), 4, { kind: 'host_desktop', host_desktop: { observe: false, control: false, secure_capture: false, secure_control: false } }))
  expect(screen.getByRole('switch', { name: '允许控制鼠标和键盘' })).toBeDisabled()
  expect(screen.getByRole('switch', { name: '允许控制鼠标和键盘' })).toHaveAccessibleDescription(/先开启「观看设备桌面」/)
  expect(screen.getByRole('switch', { name: '允许控制安全桌面' })).toHaveAccessibleDescription(/观看安全桌面/)
  expect(within(screen.getByRole('dialog')).queryByText('立即生效')).not.toBeInTheDocument()
})

test('命令片段直接选择权限，完全控制继承管理权限', async () => {
  const { api } = policyGateway({ snippet_access: 'off' })
  bridge.current = api; render(view()); await open()
  fireEvent.click(screen.getByRole('tab', { name: '命令片段' }))
  const group = within(screen.getByRole('radiogroup', { name: '命令片段权限' }))
  expect(group.getByRole('radio', { name: '关闭' })).toBeChecked()
  fireEvent.click(group.getByRole('radio', { name: '仅查看' }))
  await waitFor(() => expect(api.changePolicy).toHaveBeenCalledWith('account', expect.any(String), 4, { kind: 'snippets', snippet_access: 'read' }))
  await waitFor(() => expect(group.getByRole('radio', { name: '仅查看' })).toBeEnabled())
  fireEvent.click(screen.getByRole('radio', { name: '完全控制' }))
  await screen.findByText('允许完全控制？')
  fireEvent.click(screen.getByRole('button', { name: '允许' }))
  await screen.findByText('完全控制模式已授予查看和管理权限。')
  expect(group.getByRole('radio', { name: '查看和管理' })).toBeChecked()
  expect(group.getByRole('radio', { name: '关闭' })).toBeDisabled()
  await waitFor(() => expect(screen.getByRole('radio', { name: '自定义' })).toBeEnabled())
  fireEvent.click(screen.getByRole('radio', { name: '自定义' }))
  await waitFor(() => expect(group.getByRole('radio', { name: '仅查看' })).toBeChecked())
})
