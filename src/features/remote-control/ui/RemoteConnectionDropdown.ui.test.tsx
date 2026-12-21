import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import type { ComponentProps } from 'react'
import { beforeAll, expect, test, vi } from 'vitest'
import type { RemoteConnectionStatusRow, RemoteConnectionStatusSnapshot, RemoteConnectionStatusState, RemoteDevice, RemoteFileTransferBridge, RemoteLauncher, RemoteResult, RemoteTransferDestination } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { deferred, ok } from '../../../test/remotePolicyEditor'
import { RemoteConnectionDropdown } from './RemoteConnectionDropdown'

const bridge = vi.hoisted(() => ({ api: {} as Partial<RemoteLauncher>, copy: vi.fn(), transfer: undefined as Partial<RemoteFileTransferBridge> | undefined }))
vi.mock('#shared/bridge', () => ({
  getTermousBridge: () => ({ remoteControl: bridge.api, remoteFileTransfer: bridge.transfer, clipboard: { writeText: bridge.copy } }),
}))
beforeAll(async () => { await changeLanguage('zh-CN') })

function renderConnections(props: Partial<ComponentProps<typeof RemoteConnectionDropdown>> = {}) {
  return render(<ConfigProvider theme={{ token: { motion: false } }} button={{ autoInsertSpace: false }}>
    <App><RemoteConnectionDropdown generation="account" account={{ authenticated: true, device_id: 'self', device_status: 'active', phase: 'ready' }}
      onView={vi.fn()} onOpenAccount={vi.fn()} {...props} /></App>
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
  expect(trigger).toHaveTextContent(/^1$/)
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

const onlineDevice: RemoteDevice = {
  id: 'target', name: '开发电脑', online: 'online', trust: 'active',
  advertisement: { protocol: 'termous-remote-v1', host_enabled: true, platform: 'windows', policy_revision: '1' },
}

function quickConnect(snapshot: Partial<RemoteConnectionStatusSnapshot> = {}) {
  const devices = vi.fn<RemoteLauncher['devices']>()
  const open = vi.fn<RemoteLauncher['open']>()
  const viewConnection = vi.fn<NonNullable<RemoteLauncher['viewConnection']>>().mockResolvedValue(ok(null))
  const value: RemoteConnectionStatusSnapshot = {
    instance_id: 'core', generation: 'account', revision: 1, available: true, signaling: 'online',
    connections: [], close_results: [], ...snapshot,
  }
  bridge.api = {
    devices, open, viewConnection,
    connectionStatus: receive => { receive({ snapshot: value, stale: false }); return () => undefined },
  }
  return { devices, open, viewConnection }
}

test('在线设备整行悬停时显示对应设备的详情，键盘可固定并复制 ID', async () => {
  const { devices, open } = quickConnect()
  const otherDevice = { ...onlineDevice, id: 'target-2', advertisement: { ...onlineDevice.advertisement, platform: 'linux' } }
  devices.mockResolvedValue(ok([onlineDevice, otherDevice]))
  bridge.copy.mockClear().mockResolvedValue(undefined)
  renderConnections()

  const dropdown = screen.getByRole('button', { name: '远控连接，已连接 0 条' })
  fireEvent.click(dropdown)
  const [first, second] = await screen.findAllByRole('listitem')
  const detail = within(second).getByRole('button', { name: '设备详情 · 开发电脑' })
  fireEvent.mouseEnter(within(second).getByRole('button', { name: '连接 · 开发电脑' }))
  const card = await screen.findByRole('region', { name: '设备详情 · 开发电脑' })
  await waitFor(() => expect(card).toBeVisible())
  expect(within(card).getByText('Linux')).toBeVisible()
  expect(within(card).getByText(otherDevice.id)).toBeVisible()
  expect(within(first).getByRole('button', { name: '设备详情 · 开发电脑' })).toHaveAttribute('aria-expanded', 'false')

  fireEvent.click(detail, { detail: 0 })
  const copyId = within(card).getByRole('button', { name: '复制设备 ID' })
  await waitFor(() => expect(copyId).toHaveFocus())
  fireEvent.click(copyId)
  await waitFor(() => expect(bridge.copy).toHaveBeenCalledExactlyOnceWith(otherDevice.id))
  fireEvent.keyDown(copyId, { key: 'Escape' })
  expect(detail).toHaveFocus()
  expect(dropdown).toHaveAttribute('aria-expanded', 'true')
  expect(open).not.toHaveBeenCalled()
})

test('悬停卡片关闭时恢复复制焦点，菜单内按 Esc 优先关闭详情', async () => {
  const { devices } = quickConnect()
  devices.mockResolvedValue(ok([onlineDevice]))
  renderConnections()
  const dropdown = screen.getByRole('button', { name: '远控连接，已连接 0 条' })
  fireEvent.click(dropdown)
  const detail = await screen.findByRole('button', { name: '设备详情 · 开发电脑' })
  fireEvent.mouseEnter(detail)
  const card = await screen.findByRole('region', { name: '设备详情 · 开发电脑' })
  const copyId = within(card).getByRole('button', { name: '复制设备 ID' })
  copyId.focus()
  fireEvent.mouseLeave(card)
  await waitFor(() => expect(detail).toHaveFocus())
  expect(dropdown).toHaveAttribute('aria-expanded', 'true')

  fireEvent.mouseEnter(detail)
  await waitFor(() => expect(detail).toHaveAttribute('aria-expanded', 'true'))
  const refresh = screen.getByRole('button', { name: '刷新在线设备' })
  refresh.focus()
  fireEvent.keyDown(refresh, { key: 'Escape' })
  expect(detail).toHaveAttribute('aria-expanded', 'false')
  expect(dropdown).toHaveAttribute('aria-expanded', 'true')
  expect(refresh).toHaveFocus()
})

test('滚动或切换标签时收起在线设备详情', async () => {
  const { devices } = quickConnect()
  devices.mockResolvedValue(ok([onlineDevice]))
  renderConnections()
  fireEvent.click(screen.getByRole('button', { name: '远控连接，已连接 0 条' }))

  const detail = await screen.findByRole('button', { name: '设备详情 · 开发电脑' })
  fireEvent.click(detail, { detail: 0 })
  await waitFor(() => expect(screen.getByRole('button', { name: '复制设备 ID' })).toHaveFocus())
  fireEvent.scroll(screen.getByRole('list').parentElement!)
  expect(screen.getByRole('button', { name: '刷新在线设备' })).toHaveFocus()
  await waitFor(() => expect(screen.queryByRole('region', { name: '设备详情 · 开发电脑' })).not.toBeInTheDocument())

  fireEvent.click(detail)
  await waitFor(() => expect(screen.getByRole('region', { name: '设备详情 · 开发电脑' })).toBeVisible())
  fireEvent.click(screen.getByRole('tab', { name: '当前连接' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: '设备详情 · 开发电脑' })).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('tab', { name: '在线设备' }))
  expect(await screen.findByRole('button', { name: '设备详情 · 开发电脑' })).toHaveAttribute('aria-expanded', 'false')
})

test('刷新后设备离线时清除详情，设备恢复上线后可重新查看', async () => {
  const { devices } = quickConnect()
  devices.mockResolvedValueOnce(ok([onlineDevice])).mockResolvedValueOnce(ok([])).mockResolvedValue(ok([onlineDevice]))
  renderConnections()
  fireEvent.click(screen.getByRole('button', { name: '远控连接，已连接 0 条' }))

  const detail = await screen.findByRole('button', { name: '设备详情 · 开发电脑' })
  fireEvent.click(detail, { detail: 0 })
  await waitFor(() => expect(screen.getByRole('button', { name: '复制设备 ID' })).toHaveFocus())
  fireEvent.click(screen.getByRole('button', { name: '刷新在线设备' }))
  await waitFor(() => expect(screen.getByText('暂无可远控设备')).toBeVisible())
  expect(screen.queryByRole('region', { name: '设备详情 · 开发电脑' })).not.toBeInTheDocument()
  const refresh = screen.getByRole('button', { name: '刷新在线设备' })
  expect(refresh).toHaveFocus()

  fireEvent.click(refresh)
  expect(await screen.findByRole('button', { name: '设备详情 · 开发电脑' })).toHaveAttribute('aria-expanded', 'false')
})

test('默认展示可远控设备，排除本机以及离线、未授权或不兼容设备', async () => {
  const { devices, open } = quickConnect()
  const opening = deferred<RemoteResult<boolean>>()
  devices.mockResolvedValue(ok([
    onlineDevice,
    { ...onlineDevice, id: 'self', name: '本机' },
    { ...onlineDevice, id: 'loopback', name: '调试本机', local_debug: true },
    { ...onlineDevice, id: 'offline', name: '离线电脑', online: 'offline' },
    { ...onlineDevice, id: 'unknown', name: '未知电脑', online: 'unknown' },
    { ...onlineDevice, id: 'pending', name: '待授权电脑', trust: 'pending' },
    { ...onlineDevice, id: 'off', name: '未开启远控', advertisement: { ...onlineDevice.advertisement, host_enabled: false } },
    { ...onlineDevice, id: 'older', name: '协议不兼容', advertisement: { ...onlineDevice.advertisement, protocol: 'legacy' } },
  ]))
  open.mockReturnValue(opening.promise)
  renderConnections()
  expect(devices).not.toHaveBeenCalled()

  const trigger = screen.getByRole('button', { name: '远控连接，已连接 0 条' })
  expect(trigger).toHaveTextContent(/^$/)
  fireEvent.click(trigger)
  expect(await screen.findByRole('tab', { name: '在线设备', selected: true })).toBeInTheDocument()
  const panel = within(screen.getByRole('tabpanel', { name: '在线设备' }))
  const connect = await panel.findByRole('button', { name: '连接 · 开发电脑' })
  expect(panel.getAllByRole('listitem')).toHaveLength(1)
  expect(devices).toHaveBeenCalledExactlyOnceWith('account')

  fireEvent.click(connect)
  expect(connect).toHaveAttribute('aria-busy', 'true')
  fireEvent.click(connect)
  expect(open).toHaveBeenCalledExactlyOnceWith('account', 'target', '开发电脑')
  await act(async () => opening.resolve(ok(true)))
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(trigger).toHaveFocus()
})

test.each([
  [false, undefined, '登录后可连接设备', '登录'],
  [true, 'pending', '本机等待授权', '管理设备'],
  [true, 'revoked', '本机授权已撤销', '管理设备'],
] as const)('未取得本机远控资格时提供账号入口 %s %s', async (authenticated, device_status, title, action) => {
  const { devices, open } = quickConnect()
  const onOpenAccount = vi.fn()
  renderConnections({ generation: undefined, account: { authenticated, device_status, phase: authenticated ? 'blocked' : 'signed_out' }, onOpenAccount })

  fireEvent.click(screen.getByRole('button', { name: '远控连接' }))
  await waitFor(() => expect(screen.getByText(title)).toBeVisible())
  fireEvent.click(screen.getByRole('button', { name: action }))
  expect(onOpenAccount).toHaveBeenCalledOnce()
  expect(devices).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
})

test('云服务未配置时显示不可用状态', async () => {
  const { devices } = quickConnect()
  renderConnections({ generation: undefined, account: { authenticated: false, phase: 'unconfigured' } })
  fireEvent.click(screen.getByRole('button', { name: '远控连接' }))
  await waitFor(() => expect(screen.getByText('远控服务暂不可用')).toBeVisible())
  expect(screen.queryByRole('button', { name: '登录' })).not.toBeInTheDocument()
  expect(devices).not.toHaveBeenCalled()
})

test.each(['ArrowDown', ' '])('键盘以 %j 展开后可切到在线设备并定位已有窗口', async key => {
  const { devices, open, viewConnection } = quickConnect({ connections: [{
    direction: 'outbound', phase: 'connected', device: { id: onlineDevice.id, name: onlineDevice.name },
    connection_id: 'existing', connection_generation: '1', can_focus: true,
  }] })
  devices.mockResolvedValue(ok([onlineDevice]))
  renderConnections()
  const trigger = screen.getByRole('button', { name: '远控连接，已连接 1 条' })
  fireEvent.keyDown(trigger, { key })
  const current = await screen.findByRole('tab', { name: /当前连接/, selected: true })
  await waitFor(() => expect(current).toHaveFocus())
  expect(devices).not.toHaveBeenCalled()
  fireEvent.keyDown(current, { key: 'ArrowRight', code: 'ArrowRight' })
  const online = screen.getByRole('tab', { name: /在线设备/ })
  await waitFor(() => expect(online).toHaveFocus())
  fireEvent.keyDown(online, { key: 'Enter', code: 'Enter' })
  expect(online).toHaveAttribute('aria-selected', 'true')
  fireEvent.click(await screen.findByRole('button', { name: '打开窗口 · 开发电脑' }))
  await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
  expect(viewConnection).toHaveBeenCalledExactlyOnceWith({
    instance_id: 'core', generation: 'account', connection_id: 'existing', connection_generation: '1', operation_id: undefined,
  })
  expect(open).not.toHaveBeenCalled()
})

test('窗口在派发前失效时保留菜单且不另建连接', async () => {
  const { devices, open, viewConnection } = quickConnect({ connections: [{
    direction: 'outbound', phase: 'connected', device: { id: onlineDevice.id },
    connection_id: 'existing', connection_generation: '1', can_focus: true,
  }] })
  devices.mockResolvedValue(ok([onlineDevice]))
  viewConnection.mockResolvedValue({ ok: false, code: 'remote_connection_unavailable' })
  renderConnections()
  const trigger = screen.getByRole('button', { name: '远控连接，已连接 1 条' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('tab', { name: '在线设备' }))
  fireEvent.click(await screen.findByRole('button', { name: '打开窗口 · 开发电脑' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/暂不可用/)
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(open).not.toHaveBeenCalled()
})

test('设备查询失败提供重试，空目录显示空状态，关闭期间丢弃旧结果', async () => {
  const { devices } = quickConnect()
  const first = deferred<RemoteResult<RemoteDevice[]>>()
  const refreshing = deferred<RemoteResult<RemoteDevice[]>>()
  const onOpenAccount = vi.fn()
  devices.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ ok: false, code: 'remote_account_unavailable' })
    .mockResolvedValueOnce(ok([])).mockReturnValueOnce(refreshing.promise)
  renderConnections({ onOpenAccount })
  const trigger = screen.getByRole('button', { name: '远控连接，已连接 0 条' })
  fireEvent.click(trigger)
  await screen.findByText('正在查询在线设备…')
  fireEvent.keyDown(screen.getByRole('tabpanel', { name: '在线设备' }), { key: 'Escape' })
  expect(trigger).toHaveFocus()
  fireEvent.click(trigger)
  await waitFor(() => expect(screen.getByText('无法读取在线设备')).toBeVisible())
  await act(async () => first.resolve(ok([onlineDevice])))
  expect(screen.queryByRole('button', { name: '连接 · 开发电脑' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  await waitFor(() => expect(screen.getByText('暂无可远控设备')).toBeVisible())
  expect(devices).toHaveBeenCalledTimes(3)

  const refresh = screen.getByRole('button', { name: '刷新在线设备' })
  refresh.focus()
  fireEvent.click(refresh)
  fireEvent.click(refresh)
  expect(devices).toHaveBeenCalledTimes(4)
  expect(refresh).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByText('暂无可远控设备')).toBeVisible()
  await act(async () => refreshing.resolve(ok([])))
  expect(refresh).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: '管理设备' }))
  expect(onOpenAccount).toHaveBeenCalledOnce()
  expect(trigger).toHaveFocus()
})

test('连接失败后保留菜单并刷新列表，移除已离线设备', async () => {
  const { devices, open } = quickConnect()
  devices.mockResolvedValueOnce(ok([onlineDevice])).mockResolvedValueOnce(ok([{ ...onlineDevice, online: 'offline' }]))
  open.mockResolvedValue({ ok: false, code: 'remote_host_unavailable' })
  renderConnections()
  const trigger = screen.getByRole('button', { name: '远控连接，已连接 0 条' })
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('button', { name: '连接 · 开发电脑' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('被控电脑已离线或尚未开启远控。')
  await waitFor(() => expect(screen.getByText('暂无可远控设备')).toBeVisible())
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(screen.queryByRole('button', { name: '连接 · 开发电脑' })).not.toBeInTheDocument()
  expect(devices).toHaveBeenCalledTimes(2)
})

test('刷新失败保留列表和焦点，恢复在线状态后可重新发起连接', async () => {
  const { devices, open } = quickConnect()
  devices.mockResolvedValueOnce(ok([onlineDevice]))
    .mockResolvedValueOnce({ ok: false, code: 'network_unavailable' })
    .mockResolvedValue(ok([onlineDevice]))
  open.mockResolvedValue(ok(true))
  renderConnections()
  fireEvent.click(screen.getByRole('button', { name: '远控连接，已连接 0 条' }))
  const connect = await screen.findByRole('button', { name: '连接 · 开发电脑' })
  const refresh = screen.getByRole('button', { name: '刷新在线设备' })
  connect.focus()
  fireEvent.click(refresh)
  await waitFor(() => expect(screen.getByText('在线状态更新失败')).toBeVisible())
  expect(connect).toHaveFocus()
  expect(connect).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(connect)
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(refresh)
  await waitFor(() => expect(connect).toHaveAttribute('aria-disabled', 'false'))
  expect(connect).toHaveFocus()
  fireEvent.click(connect)
  expect(open).toHaveBeenCalledExactlyOnceWith('account', 'target', '开发电脑')
})

test('同名设备的直传入口只标识活跃连接并打开选中的连接', async ({ onTestFinished }) => {
  const directoryPreference = 'termous.remote-file-transfer.directories-collapsed.v1'
  localStorage.removeItem(directoryPreference)
  const inbound: RemoteConnectionStatusRow = {
    direction: 'inbound', phase: 'connected', file_transfer: true, connection_id: 'link-a', connection_generation: '1',
    device: { id: 'a', name: '开发电脑' }, transfer_activity: { tasks: 2, transferring: true },
  }
  const outbound: RemoteConnectionStatusRow = {
    ...inbound, direction: 'outbound', connection_id: 'link-b', connection_generation: '2', device: { id: 'b', name: '开发电脑' },
    transfer_activity: undefined,
  }
  quickConnect({ connections: [inbound, outbound] })
  const view = vi.fn<RemoteFileTransferBridge['view']>().mockResolvedValue(ok({ available: true, tasks: [] }))
  const result = deferred<RemoteResult<RemoteTransferDestination>>()
  const destination = vi.fn<RemoteFileTransferBridge['destination']>().mockReturnValue(result.promise)
  const send = vi.fn<RemoteFileTransferBridge['send']>().mockResolvedValue(ok(null))
  bridge.transfer = { view, destination, send, directory: async () => ok({ path: '/home/local/Downloads', default: true }) }
  onTestFinished(() => { bridge.transfer = undefined; localStorage.removeItem(directoryPreference) })
  renderConnections()

  const trigger = screen.getByRole('button', { name: '远控连接，已连接 2 条' })
  fireEvent.click(trigger)
  const transfers = await screen.findAllByRole('button', { name: '文件直传 · 开发电脑' })
  expect(transfers[0]).toHaveAttribute('aria-description', '传输中 · 2 项任务')
  expect(transfers[1]).not.toHaveAttribute('aria-description')
  fireEvent.click(transfers[1])
  const dialog = await screen.findByRole('dialog', { name: '文件直传 开发电脑' })
  const selected = { generation: 'account', connection_id: 'link-b', connection_generation: '2' }
  expect(view).toHaveBeenCalledWith(selected)
  expect(destination).toHaveBeenCalledWith(selected)
  const remoteFolder = within(dialog).getByRole('region', { name: '远程目标目录' })
  const localFolder = within(dialog).getByRole('region', { name: '本机接收目录' })
  expect(await within(localFolder).findByText('/home/local/Downloads')).toBeInTheDocument()
  expect(within(remoteFolder).getByText('正在读取目录…')).toBeInTheDocument()
  expect(await within(dialog).findByRole('button', { name: '发送文件' })).toBeEnabled()
  const files = [new File(['one'], 'one.txt'), new File(['two'], 'two.txt')]
  const dataTransfer = { files, types: ['Files'], dropEffect: 'none' }
  fireEvent.dragOver(localFolder, { dataTransfer })
  expect(within(dialog).getByText('松开发送给 开发电脑')).toBeInTheDocument()
  await act(async () => { fireEvent.drop(localFolder, { dataTransfer }) })
  expect(send).toHaveBeenCalledWith(selected, 'drop')
  expect(within(dialog).queryByText('松开发送给 开发电脑')).not.toBeInTheDocument()
  fireEvent.paste(document.body, { clipboardData: { files } })
  fireEvent.paste(dialog, { clipboardData: { files: [], types: ['text/plain'] } })
  expect(send).toHaveBeenCalledTimes(1)
  await act(async () => { fireEvent.paste(dialog, { clipboardData: { files } }) })
  expect(send).toHaveBeenLastCalledWith(selected, 'clipboard')
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: '发送文件' })) })
  expect(send).toHaveBeenLastCalledWith(selected)
  const path = 'D:\\Team projects\\December releases\\Remote delivery\\Final archives'
  await act(async () => result.resolve(ok({ path })))
  expect(within(remoteFolder).getByText(path)).toBeInTheDocument()
  expect(within(remoteFolder).queryByRole('button')).not.toBeInTheDocument()
  expect(within(localFolder).getByRole('button', { name: '更换目录' })).toBeEnabled()
  expect(trigger).toHaveAttribute('aria-expanded', 'false')

  const folders = within(dialog).getByRole('button', { name: '传输目录' })
  expect(folders).toHaveAttribute('aria-expanded', 'true')
  fireEvent.click(folders)
  expect(folders).toHaveAttribute('aria-expanded', 'false')
  expect(within(dialog).queryByText(path)).not.toBeInTheDocument()
  expect(within(dialog).queryByRole('button', { name: '更换目录' })).not.toBeInTheDocument()
  expect(within(dialog).getByRole('button', { name: '发送文件' })).toBeEnabled()
  expect(localStorage.getItem(directoryPreference)).toBe('true')

  fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }))
  expect(trigger).toHaveFocus()
  fireEvent.click(trigger)
  fireEvent.click((await screen.findAllByRole('button', { name: '文件直传 · 开发电脑' }))[0])
  const reopened = within(await screen.findByRole('dialog', { name: '文件直传 开发电脑' }))
  const reopenFolders = reopened.getByRole('button', { name: '传输目录' })
  expect(reopenFolders).toHaveAttribute('aria-expanded', 'false')
  expect(destination).toHaveBeenCalledTimes(1)
  fireEvent.click(reopenFolders)
  expect(reopenFolders).toHaveAttribute('aria-expanded', 'true')
  expect(await reopened.findByText(path)).toBeInTheDocument()
  expect(destination).toHaveBeenLastCalledWith({ generation: 'account', connection_id: 'link-a', connection_generation: '1' })
  expect(localStorage.getItem(directoryPreference)).toBe('false')

  act(() => {
    localStorage.setItem(directoryPreference, 'true')
    window.dispatchEvent(new StorageEvent('storage', { key: directoryPreference, newValue: 'true', storageArea: localStorage }))
  })
  expect(reopenFolders).toHaveAttribute('aria-expanded', 'false')
  expect(reopened.queryByText(path)).not.toBeInTheDocument()
  expect(reopened.getByRole('button', { name: '发送文件' })).toBeEnabled()
})
