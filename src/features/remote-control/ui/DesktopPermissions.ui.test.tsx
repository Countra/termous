import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { RemotePolicy } from '#common/contracts'
import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { desktopPolicySaved, sharedDesktopPermissions } from '../model/desktopPermissions'
import { DesktopPermissionReminder } from './DesktopPermissionReminder'
import { DesktopPermissions } from './DesktopPermissions'

const fixture = vi.hoisted(() => ({
  permissions: { check: vi.fn(), request: vi.fn(), recheck: vi.fn(), openSettings: vi.fn() },
  policy: vi.fn(),
  status: vi.fn(),
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'zh-CN' } }) }))
vi.mock('#shared/bridge', async importActual => ({
  ...await importActual<typeof import('#shared/bridge')>(),
  getTermousBridge: () => ({
    platform: 'darwin', desktopPermissions: fixture.permissions, remoteControl: { policy: fixture.policy },
  }),
}))
vi.mock('#entities/remote-control', async importActual => ({
  ...await importActual<typeof import('#entities/remote-control')>(),
  useRemoteConnectionStatus: fixture.status,
}))

const { check, recheck, request, openSettings } = fixture.permissions
const policy: RemotePolicy = { revision: 1, enabled: true, hosts: [], directories: [], access_mode: 'custom' }

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  check.mockResolvedValue({ screen: 'denied', input: 'allowed' })
  fixture.policy.mockResolvedValue({ ok: true, value: policy })
  fixture.status.mockReturnValue({ snapshot: { available: true, instance_id: 'core', generation: 'one' } })
})
afterEach(() => { vi.restoreAllMocks() })

test('打开和返回前台只做静默检查，明确申请后转为系统设置，不重复申请', async () => {
  request.mockResolvedValue({ screen: 'denied', input: 'allowed' })
  openSettings.mockResolvedValue(false)
  render(<DesktopPermissions />)
  const button = await screen.findByRole('button', { name: '屏幕录制 · 申请权限' })
  expect(check).toHaveBeenCalledWith(true)
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(request).toHaveBeenCalledWith('screen')
  const settings = await screen.findByRole('button', { name: '屏幕录制 · 打开系统设置' })
  // 申请回执先切换文案，按钮退出加载状态后才会响应下一次点击。
  await waitFor(() => {
    expect(settings).toBeEnabled()
    expect(settings).not.toHaveClass('ant-btn-loading')
  })
  fireEvent.click(settings)
  expect(openSettings).toHaveBeenCalledExactlyOnceWith('screen')
  expect(await screen.findByRole('alert')).toHaveTextContent('隐私与安全性')
  check.mockResolvedValue({ screen: 'allowed', input: 'allowed' })
  fireEvent.focus(window)
  await waitFor(() => expect(screen.getAllByText('检查通过')).toHaveLength(2))
  expect(request).toHaveBeenCalledTimes(1)
  expect(recheck).not.toHaveBeenCalled()
})

test('系统先归还焦点、后收到申请结果时只补一次静默检查', async () => {
  let reply!: () => void
  request.mockReturnValue(new Promise(resolve => { reply = () => resolve({ screen: 'denied', input: 'allowed' }) }))
  render(<DesktopPermissions />)
  fireEvent.click(await screen.findByRole('button', { name: '屏幕录制 · 申请权限' }))
  check.mockResolvedValue({ screen: 'allowed', input: 'allowed' })
  fireEvent.focus(window)
  fireEvent.focus(window)
  expect(check).toHaveBeenCalledTimes(1)
  await act(async () => reply())
  await waitFor(() => expect(screen.getAllByText('检查通过')).toHaveLength(2))
  expect(check).toHaveBeenCalledTimes(2)
  expect(request).toHaveBeenCalledTimes(1)
  expect(recheck).not.toHaveBeenCalled()
})

test('旧 Core 不支持授权检查时保留设置入口，不提供系统申请', async () => {
  check.mockResolvedValue({ screen: 'unavailable', input: 'unavailable', error: 'unsupported' })
  render(<DesktopPermissions />)
  expect(await screen.findByRole('button', { name: '屏幕录制 · 打开系统设置' })).toBeInTheDocument()
  expect(screen.queryByText('申请权限')).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})

test('系统采集已拒绝时不能按预检已允许显示，手动复查后等待下一次真实采集', async () => {
  check.mockResolvedValue({ screen: 'allowed', input: 'allowed', captureDenied: true })
  recheck.mockResolvedValue({ screen: 'allowed', input: 'allowed' })
  render(<DesktopPermissions />)
  expect(await screen.findByText(/系统拒绝了采集/)).toHaveTextContent('远程桌面')
  expect(screen.getByRole('button', { name: '屏幕录制 · 打开系统设置' })).toBeInTheDocument()
  expect(screen.queryByText('申请权限')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '重新检查' }))
  expect(await screen.findByText(/下次共享时验证/)).toBeInTheDocument()
  expect(recheck).toHaveBeenCalledTimes(1)
  expect(request).not.toHaveBeenCalled()
})

test('仅对当前账户明确启用的设备桌面提醒，其他账户的策略不触发检查', async () => {
  expect(sharedDesktopPermissions({ ...policy, access_mode: 'full' })).toEqual({ screen: true, input: true })
  expect(sharedDesktopPermissions({ ...policy, enabled: false, access_mode: 'full' })).toEqual({ screen: false, input: false })
  const open = vi.fn()
  const props = { generation: 'one', onOpen: open }
  const view = render(<DesktopPermissionReminder {...props} blocked />)
  await waitFor(() => expect(fixture.policy).toHaveBeenCalledWith('one'))
  const saved = { ...policy, revision: 2, host_desktop: { observe: true, control: false } }
  act(() => desktopPolicySaved('two', saved))
  view.rerender(<DesktopPermissionReminder {...props} blocked={false} />)
  expect(check).not.toHaveBeenCalled()
  act(() => desktopPolicySaved('one', saved))
  const review = await screen.findByRole('button', { name: '检查权限' })
  expect(check).toHaveBeenCalledWith(false)
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(review)
  expect(open).toHaveBeenCalledTimes(1)
  fireEvent.blur(window)
  fireEvent.focus(window)
  expect(check).toHaveBeenCalledTimes(1)
})

test('连接状态过期不触发检查，策略撤回后丢弃已在途的权限结果', async () => {
  const status = { snapshot: { available: true, instance_id: 'core', generation: 'one' } }
  fixture.status.mockReturnValue({ ...status, stale: true })
  const view = render(<DesktopPermissionReminder generation="one" blocked={false} onOpen={vi.fn()} />)
  expect(fixture.policy).not.toHaveBeenCalled()
  let reply!: () => void
  check.mockReturnValue(new Promise(resolve => { reply = () => resolve({ screen: 'denied', input: 'denied' }) }))
  fixture.status.mockReturnValue(status)
  fixture.policy.mockResolvedValue({ ok: true, value: { ...policy, access_mode: 'full' } })
  view.rerender(<DesktopPermissionReminder generation="one" blocked={false} onOpen={vi.fn()} />)
  await waitFor(() => expect(check).toHaveBeenCalledWith(true))
  act(() => desktopPolicySaved('one', { ...policy, revision: 2, enabled: false }))
  await act(async () => reply())
  expect(screen.queryByText('检查权限')).not.toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
})
