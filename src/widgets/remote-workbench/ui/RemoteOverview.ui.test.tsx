import { fireEvent, render, screen, within } from '@testing-library/react'
import { create } from '@bufbuild/protobuf'
import { InventorySchema } from '@termous/remote-protocol'
import { expect, test, vi } from 'vitest'
import { remoteCopy } from '#features/remote-control'
import { RemoteOverview } from './RemoteOverview'

const emptyFilters = { hosts: '', sessions: '' }

test('本机桌面和本机 RDP 分别打开各自入口', () => {
  const copy = remoteCopy('en-US')
  const inventory = create(InventorySchema, {
    localHostId: 'device',
    hosts: [
      { id: 'device', connections: [{ id: 'rdp', name: 'rdp', kind: 'desktop', engine: 'rdp', available: true }] },
      { id: 'host', name: 'Storage', connections: [{ id: 'ssh', name: 'deploy', kind: 'ssh', available: true }] },
    ],
  })
  const start = vi.fn()
  const openDeviceDesktop = vi.fn()
  render(<RemoteOverview inventory={inventory} copy={copy} deviceName="Host" filters={emptyFilters} disabled={false}
    name={session => session.name} open={vi.fn()} create={start} showResources={vi.fn()} openDeviceDesktop={openDeviceDesktop} />)
  const device = within(screen.getByRole('region', { name: copy.localConnections }))
  const hosts = within(screen.getByRole('region', { name: copy.hostConnections }))
  expect(hosts.getByRole('button', { name: copy.terminal })).toHaveAttribute('aria-pressed', 'true')
  expect(hosts.queryByText('rdp', { exact: true })).not.toBeInTheDocument()
  fireEvent.click(device.getByRole('button', { name: copy.deviceDesktop }))
  expect(openDeviceDesktop).toHaveBeenCalledOnce()
  const rdp = device.getByRole('button', { name: `Open desktop · ${copy.localConnections} · rdp` })
  expect(within(rdp).getByText('RDP', { exact: true })).toBeVisible()
  fireEvent.click(rdp)
  expect(start).toHaveBeenCalledExactlyOnceWith('rdp', 'desktop')
  fireEvent.click(hosts.getByRole('button', { name: copy.desktop }))
  expect(device.getByRole('button', { name: copy.deviceDesktop })).toBeVisible()
})

test('仅有 RDP 时直接显示桌面连接，撤权即移除入口', () => {
  const copy = remoteCopy('zh-CN')
  const props = {
    copy, deviceName: '主机', filters: emptyFilters, disabled: false,
    name: () => '', open: vi.fn(), create: vi.fn(), showResources: vi.fn(),
  }
  const inventory = create(InventorySchema, {
    localHostId: 'device',
    hosts: [{ id: 'device', name: 'Local', connections: [{ id: 'rdp', name: 'Windows', kind: 'desktop', engine: 'rdp', available: true }] }],
  })
  const view = render(<RemoteOverview {...props} inventory={inventory} />)
  expect(screen.queryByRole('button', { name: copy.deviceDesktop })).not.toBeInTheDocument()
  expect(screen.queryByRole('region', { name: copy.hostConnections })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: `${copy.newDesktop} · ${copy.localConnections} · Windows` }))
  expect(props.create).toHaveBeenCalledOnce()
  view.rerender(<RemoteOverview {...props} inventory={create(InventorySchema, { hosts: inventory.hosts })} />)
  expect(screen.queryByRole('region', { name: copy.localConnections })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: `${copy.newDesktop} · Local · Windows` })).toBeEnabled()
  view.rerender(<RemoteOverview {...props} inventory={create(InventorySchema)} />)
  expect(screen.queryByRole('region', { name: copy.localConnections })).not.toBeInTheDocument()
})

test('快捷连接保留多引擎配置身份并拒绝打开失效授权', () => {
  const inventory = create(InventorySchema, { hosts: [{ id: 'host', name: 'Storage', connections: [
    { id: 'ssh', name: 'deploy', kind: 'ssh', available: true },
    { id: 's3', name: 'Releases', kind: 'files', engine: 's3', available: true },
    { id: 'dav', name: 'Documents', kind: 'files', engine: 'webdav', available: false },
  ] }] })
  const start = vi.fn()
  const props = { inventory, copy: remoteCopy('en-US'), deviceName: 'Desktop', filters: emptyFilters, disabled: false,
    name: () => '', open: vi.fn(), create: start, showResources: vi.fn() }
  const view = render(<RemoteOverview {...props} />)
  fireEvent.click(screen.getByRole('button', { name: 'Open terminal · Storage · deploy' }))
  expect(start).toHaveBeenLastCalledWith('ssh', 'ssh')
  fireEvent.click(screen.getByRole('button', { name: 'Files' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open files · Storage · Releases' }))
  expect(start).toHaveBeenLastCalledWith('s3', 'files')
  expect(screen.getByRole('button', { name: 'Open files · Storage · Documents' })).toBeDisabled()
  view.rerender(<RemoteOverview {...props} filters={{ ...emptyFilters, hosts: 's3' }} disabled />)
  expect(screen.getByRole('button', { name: 'Open files · Storage · Releases' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Open files · Storage · Documents' })).not.toBeInTheDocument()
})

test('桌面概览正确显示观看状态及版本不支持原因', () => {
  const copy = remoteCopy('en-US')
  const inventory = create(InventorySchema, {
    hosts: [{ id: 'host', name: 'Desktop host', connections: [{ id: 'rdp', name: 'Windows', kind: 'desktop', engine: 'rdp', available: false, reason: 'desktop_capability_unsupported' }] }],
    sessions: [{ id: 'desktop', kind: 'desktop', engine: 'vnc', state: 'streaming', name: 'Desktop' }],
  })
  render(<RemoteOverview inventory={inventory} copy={copy} deviceName="Host" filters={emptyFilters} disabled={false}
    name={session => session.name} open={vi.fn()} create={vi.fn()} showResources={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'View session · Desktop' })).toHaveTextContent(copy.connected)
  fireEvent.click(screen.getByRole('button', { name: 'Desktop' }))
  const unavailable = screen.getByRole('button', { name: 'Open desktop · Desktop host · Windows' })
  expect(unavailable).toBeDisabled()
  expect(unavailable).toHaveAttribute('title', copy.desktopUnsupported)
})

test('已有会话可按所属主机和文件引擎搜索，搜索忽略首尾空格', () => {
  const inventory = create(InventorySchema, {
    hosts: [{ id: 'host', name: 'Storage' }],
    sessions: [{ id: 'files', hostId: 'host', name: 'Releases', kind: 'files', engine: 's3', state: 'connected' }],
  })
  const props = { inventory, copy: remoteCopy('en-US'), deviceName: 'Desktop', disabled: false,
    name: (session: { name: string }) => session.name, open: vi.fn(), create: vi.fn(), showResources: vi.fn() }
  const view = render(<RemoteOverview {...props} filters={{ hosts: 'does not match', sessions: ' S3 ' }} />)
  expect(screen.getByRole('button', { name: 'View session · Releases' })).toBeVisible()
  view.rerender(<RemoteOverview {...props} filters={{ ...emptyFilters, sessions: 'Storage' }} />)
  fireEvent.click(screen.getByRole('button', { name: 'View session · Releases' }))
  expect(props.open).toHaveBeenCalledWith(inventory.sessions[0])
})
