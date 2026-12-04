import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import { beforeAll, expect, test, vi } from 'vitest'
import type { RemoteConnectionStatusRow, RemoteConnectionStatusSnapshot, RemoteConnectionStatusState, RemoteLauncher } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { RemoteConnectionDropdown } from './RemoteConnectionDropdown'

const bridge = vi.hoisted(() => ({ api: {} as Partial<RemoteLauncher>, copy: vi.fn() }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ remoteControl: bridge.api, clipboard: { writeText: bridge.copy } }) }))
beforeAll(async () => { await changeLanguage('zh-CN') })

function renderConnections(onView = vi.fn()) {
  return render(<ConfigProvider theme={{ token: { motion: false } }} button={{ autoInsertSpace: false }}>
    <App><RemoteConnectionDropdown generation="account" onView={onView} /></App>
  </ConfigProvider>)
}

test('按连接区分同名设备，在按钮旁确认后只断开选中连接', async () => {
  const inbound: RemoteConnectionStatusRow = { direction: 'inbound', phase: 'connected', connection_id: 'link-a', connection_generation: '1', device: { id: 'device-a', name: '开发电脑', platform: 'windows' }, controlling: true }
  const outbound: RemoteConnectionStatusRow = { direction: 'outbound', phase: 'recovering', connection_id: 'link-b', connection_generation: '2', device: { id: 'device-b', name: '开发电脑' }, can_focus: true }
  const initial: RemoteConnectionStatusSnapshot = { instance_id: 'core', generation: 'account', revision: 1, available: true, signaling: 'offline', connections: [inbound, outbound], close_results: [] }
  let receive: (state: RemoteConnectionStatusState) => void = () => undefined
  bridge.api.connectionStatus = cb => { receive = cb; receive({ snapshot: initial, stale: false }); return () => undefined }
  bridge.api.stopConnection = vi.fn().mockResolvedValue({ ok: true, value: { connection_id: 'link-a', closed: false, notification: 'pending' } })
  renderConnections()

  const trigger = screen.getByRole('button', { name: '远控连接，已连接 1 条' })
  fireEvent.click(trigger)
  const host = within(await screen.findByRole('region', { name: '接入本机' }))
  await waitFor(() => expect(host.getByText('开发电脑')).toBeVisible())
  expect(screen.queryByText('device-a')).not.toBeInTheDocument()
  expect(host.getByText('正在控制')).toBeVisible()
  expect(screen.getByText('正在恢复')).toBeVisible()
  const disconnect = host.getByRole('button', { name: '断开连接 · 开发电脑' })
  fireEvent.click(disconnect)
  expect(bridge.api.stopConnection).not.toHaveBeenCalled()
  const cancel = await screen.findByRole('button', { name: '取消' })
  await waitFor(() => expect(cancel).toHaveFocus())
  expect(screen.getByText('断开「开发电脑」？')).toBeVisible()
  expect(screen.getByText(/远控访问和传输将中止/)).toBeVisible()
  expect(host.queryByText(/远控访问和传输将中止/)).not.toBeInTheDocument()
  fireEvent.keyDown(cancel, { key: 'Escape' })
  expect(disconnect).toHaveFocus()
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(bridge.api.stopConnection).not.toHaveBeenCalled()

  fireEvent.click(disconnect)
  await act(async () => fireEvent.click(await screen.findByRole('button', { name: '断开连接' })))
  expect(bridge.api.stopConnection).toHaveBeenCalledWith({ instance_id: 'core', generation: 'account', connection_id: 'link-a', connection_generation: '1', operation_id: undefined })
  expect(host.getByText('正在断开')).toBeVisible()

  act(() => receive({ snapshot: { ...initial, revision: 2, connections: [outbound], close_results: [{ connection_id: 'link-a', closed: true, notification: 'unconfirmed' }] }, stale: false }))
  const warning = '本机已断开与「开发电脑」的连接，远端状态待确认'
  expect(await screen.findByText(warning)).toBeVisible()
  expect(within(screen.getByRole('region', { name: '远控连接' })).queryByText(warning)).not.toBeInTheDocument()
  expect(screen.getByText('开发电脑')).toBeVisible()
  act(() => receive({ snapshot: initial, stale: true }))
  expect(screen.queryByText('正在控制')).not.toBeInTheDocument()
  const action = screen.getAllByRole('button', { name: '断开连接 · 开发电脑' })[0]
  expect(action).toBeDisabled()
  fireEvent.keyDown(screen.getByText('正在同步连接状态'), { key: 'Escape' })
  expect(trigger).toHaveFocus()
})

test('断开接口先返回终态时按设备反馈，重新展开只显示当前连接', async () => {
  const row: RemoteConnectionStatusRow = {
    direction: 'outbound', phase: 'connected', connection_id: 'link-a', connection_generation: '1', device: { id: 'a', name: '开发机' },
  }
  const remaining: RemoteConnectionStatusRow = { ...row, connection_id: 'link-b', device: { id: 'b', name: '测试机' } }
  const initial: RemoteConnectionStatusSnapshot = { instance_id: 'core', generation: 'account', revision: 1,
    available: true, signaling: 'online', connections: [row, remaining], close_results: [] }
  let receive: (state: RemoteConnectionStatusState) => void = () => undefined
  bridge.api.connectionStatus = cb => { receive = cb; receive({ snapshot: initial, stale: false }); return () => undefined }
  const receipt = { connection_id: 'link-a', closed: true, notification: 'sent' as const }
  bridge.api.stopConnection = vi.fn().mockResolvedValue({ ok: true, value: receipt })
  renderConnections()

  const trigger = screen.getByRole('button', { name: '远控连接，已连接 2 条' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: '断开连接 · 开发机' }))
  fireEvent.click(await screen.findByRole('button', { name: '断开连接' }))
  const message = '已断开与「开发机」的连接'
  expect(await screen.findByText(message)).toBeVisible()

  act(() => receive({ snapshot: { ...initial, revision: 2, connections: [remaining], close_results: [receipt] }, stale: false }))
  const panel = await screen.findByRole('region', { name: '远控连接' })
  fireEvent.keyDown(panel, { key: 'Escape' })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await waitFor(() => expect(panel).not.toBeVisible())
  fireEvent.click(trigger)
  const reopened = within(await screen.findByRole('region', { name: '远控连接' }))
  await waitFor(() => expect(reopened.getByText('已连接 1 条')).toBeVisible())
  expect(reopened.getByText('测试机')).toBeVisible()
  expect(reopened.queryByText('开发机')).not.toBeInTheDocument()
  expect(reopened.queryByText(message)).not.toBeInTheDocument()
  expect(screen.getAllByText(message)).toHaveLength(1)
})

test('悬停列表项的状态区也能打开详情，键盘可复制 ID 并返回原行', async () => {
  const deviceId = 'ac6294a6-9b36-40ac-bfb3-198e9bef098d'
  const row: RemoteConnectionStatusRow = { direction: 'inbound', phase: 'connected', connection_id: 'link', connection_generation: '1',
    device: { id: deviceId, name: deviceId, platform: 'windows' }, desktop_access: true }
  const snapshot: RemoteConnectionStatusSnapshot = { instance_id: 'core', generation: 'account', revision: 1,
    available: true, signaling: 'online', connections: [row], close_results: [] }
  bridge.api.connectionStatus = receive => { receive({ snapshot, stale: false }); return () => undefined }
  bridge.copy.mockResolvedValue(undefined)
  renderConnections()

  const dropdown = screen.getByRole('button', { name: '远控连接，已连接 1 条' })
  fireEvent.click(dropdown)
  const section = within(await screen.findByRole('region', { name: '接入本机' }))
  const detail = section.getByRole('button', { name: '设备详情 · 未命名设备' })
  expect(screen.queryByText(deviceId)).not.toBeInTheDocument()
  expect(section.getByRole('button', { name: '查看桌面访问 · 未命名设备' })).toBeEnabled()
  fireEvent.mouseEnter(section.getByText('已连接'))
  const card = within(await screen.findByRole('region', { name: '设备详情 · 未命名设备' }))
  await waitFor(() => expect(card.getByText(deviceId)).toBeVisible())
  expect(section.queryByText(deviceId)).not.toBeInTheDocument()

  fireEvent.click(detail, { detail: 0 })
  const copy = card.getByRole('button', { name: '复制设备 ID' })
  await waitFor(() => expect(copy).toHaveFocus())
  fireEvent.click(copy)
  await waitFor(() => expect(bridge.copy).toHaveBeenCalledWith(deviceId))
  expect(await card.findByText('已复制')).toBeVisible()
  fireEvent.keyDown(copy, { key: 'Escape' })
  expect(detail).toHaveFocus()
  expect(dropdown).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(detail, { key: 'Escape' })
  expect(dropdown).toHaveFocus()
})
