import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, test, vi } from 'vitest'
import type { HostAccessCatalog, HostAsset } from '#entities/host-asset'
import type { RemoteDesktopAccessProfile } from '#entities/remote-desktop'
import type { HostAccessWorkspaceGateway } from '#features/host-access'
import { unconfiguredLocalServices, type LocalConnectionsGateway, type LocalServiceCandidate } from '../model/localConnections'
import { LocalConnectionsSettings } from './LocalConnectionsSettings'

vi.mock('react-i18next', async () => {
  const { default: zh } = await import('../../../shared/i18n/locales/zh-CN/translation.json')
  const t = (key: string, values?: { protocol?: string; name?: string }) => {
    if (key === 'hosts.access.desktop.deleteDescription') {
      return zh.hosts.access.desktop.deleteDescription.replace('{{protocol}}', values?.protocol ?? '').replace('{{name}}', values?.name ?? '')
    }
    return values?.protocol ? `${key} ${values.protocol}` : key
  }
  return { useTranslation: () => ({ t }) }
})

const time = '2026-12-01T08:00:00Z'
const host: HostAsset = { id: 'device', name: 'Device', group_id: '', platform: 'windows', tags: [],
  favorite: false, created_at: time, updated_at: time }
const vnc: LocalServiceCandidate = { id: 'vnc', protocol: 'vnc', address: '127.0.0.1', port: 5900 }
const rdp: LocalServiceCandidate = { id: 'rdp', protocol: 'rdp', address: '127.0.0.1', port: 3391, username: 'operator' }
const profile: RemoteDesktopAccessProfile = {
  id: 'profile-vnc', host_id: host.id, name: 'Local viewer', description: '', protocol: 'vnc', protocol_config_version: 1,
  route: 'direct', route_config_version: 1, vnc: { target_host: '127.0.0.1', port: 5900, shared: true,
    default_display_mode: 'fit', default_view_only: false },
  is_default: true, sort_order: 0, created_at: time, updated_at: time, target_auth: null,
}

test('服务匹配按协议和直连端点计算，同端点多个配置只在最后一个移除后恢复', () => {
  const mapped: RemoteDesktopAccessProfile = {
    ...profile,
    vnc: { ...profile.vnc, target_host: '::ffff:127.0.0.1' },
  }
  const tunnel: RemoteDesktopAccessProfile = {
    ...profile, id: 'tunnel', route: 'ssh_tunnel', ssh_profile_id: 'test-jump',
  }
  const other = { ...vnc, id: 'localhost-v6', address: '::1' }
  const state: HostAccessCatalog = { host, ssh: [], files: [], remote_desktops: [] }
  expect(unconfiguredLocalServices([vnc, other], { ...state, remote_desktops: [profile, mapped] })).toEqual([other])
  expect(unconfiguredLocalServices([vnc, other], { ...state, remote_desktops: [mapped] })).toEqual([other])
  expect(unconfiguredLocalServices([vnc, other], { ...state, remote_desktops: [tunnel] })).toEqual([vnc, other])
})

function renderSettings(configurations: RemoteDesktopAccessProfile[] = [], candidates = [vnc], hasHost = true) {
  let catalog: HostAccessCatalog = { host, ssh: [], files: [], remote_desktops: configurations }
  const access: HostAccessWorkspaceGateway = {
    loadCatalog: vi.fn(async () => catalog), listSSHProfiles: vi.fn(async () => []),
    updateHostAsset: vi.fn(), createSSHProfile: vi.fn(), updateSSHProfile: vi.fn(), deleteSSHProfile: vi.fn(),
    setDefaultSSHProfile: vi.fn(), inspectSSHProfileReferences: vi.fn(), createFileProfile: vi.fn(),
    updateFileProfile: vi.fn(), inspectFileProfileReferences: vi.fn(), deleteFileProfile: vi.fn(), setDefaultFileProfile: vi.fn(),
    createRemoteDesktopProfile: vi.fn(async input => {
      const next: RemoteDesktopAccessProfile = { ...profile, ...input, id: `profile-${input.protocol}` } as RemoteDesktopAccessProfile
      catalog = { ...catalog, remote_desktops: [...catalog.remote_desktops, next] }
      return next
    }),
    updateRemoteDesktopProfile: vi.fn(), saveRemoteDesktopTargetAuth: vi.fn(), deleteRemoteDesktopTargetAuth: vi.fn(),
    deleteRemoteDesktopProfile: vi.fn(async id => {
      catalog = { ...catalog, remote_desktops: catalog.remote_desktops.filter(item => item.id !== id) }
    }),
    setDefaultRemoteDesktopProfile: vi.fn(), loadSSHProfileReachability: vi.fn(),
    refreshSSHProfileReachability: vi.fn(), sshProfileReachabilityEventsUrl: vi.fn(),
  }
  const gateway = {
    localConnections: vi.fn(async () => hasHost ? { host_id: host.id, host } : { host_id: '' }),
    ensureLocalHost: vi.fn(async () => ({ host_id: host.id, host })),
    discoverLocalServices: vi.fn<LocalConnectionsGateway['discoverLocalServices']>().mockResolvedValue(candidates),
    quickAddLocalConnection: vi.fn(async () => {
      catalog = { ...catalog, remote_desktops: [profile] }
      return { created: true, host_id: host.id, profile_id: profile.id }
    }),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}>
    <LocalConnectionsSettings gateway={gateway} access={access} disabled={false} getHostIconUrl={() => ''} refreshCatalog={vi.fn()}
      credentialCreationGateway={{ create: vi.fn(), refresh: vi.fn(), createKeyGateway: vi.fn() }}
      data={{ hosts: [], hostAssets: [host], groups: [], proxies: [], credentials: [], sshAccessProfiles: [],
        hostIcons: [], sessions: [], fileSessions: [], forwards: [], remoteDesktopSessions: [] }} />
  </ConfigProvider>)
  return { access, gateway }
}

async function deleteProfile() {
  fireEvent.click(await screen.findByRole('button', { name: 'app.edit Local viewer' }))
  fireEvent.click(await screen.findByRole('button', { name: 'app.delete' }))
  const dialog = await screen.findByRole('region', { name: 'hosts.access.deleteProfileTitle' })
  fireEvent.click(within(dialog).getByRole('button', { name: 'app.delete' }))
}

test('可添加服务排在已配置连接之前，已配置项分行提供协议、地址与编辑入口', async () => {
  renderSettings([profile], [vnc, rdp])
  const suggestions = await screen.findByRole('region', { name: 'localConnections.services' })
  const saved = screen.getByRole('region', { name: 'localConnections.saved' })
  expect(suggestions.compareDocumentPosition(saved) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(within(suggestions).getByRole('button', { name: 'localConnections.configureService RDP' })).toBeVisible()
  expect(within(suggestions).queryByRole('button', { name: 'localConnections.addService VNC' })).not.toBeInTheDocument()
  const row = within(saved).getByRole('listitem')
  expect(within(row).getByText('Local viewer')).toBeVisible()
  expect(within(row).getByText('VNC')).toBeVisible()
  expect(within(row).getByText('127.0.0.1:5900')).toBeVisible()
  expect(within(row).getByRole('button', { name: 'app.edit Local viewer' })).toBeEnabled()
})

test('快捷添加后隐藏建议，删除匹配配置后复用有效探测结果', async () => {
  const { gateway, access } = renderSettings()
  const add = await screen.findByRole('button', { name: 'localConnections.addService VNC' })
  fireEvent.click(add)
  const edit = await screen.findByRole('button', { name: 'app.edit Local viewer' })
  await waitFor(() => expect(edit).toHaveFocus())
  expect(screen.queryByRole('region', { name: 'localConnections.services' })).not.toBeInTheDocument()
  await deleteProfile()
  expect(await screen.findByRole('button', { name: 'localConnections.addService VNC' })).toBeVisible()
  expect(access.deleteRemoteDesktopProfile).toHaveBeenCalledWith(profile.id, time)
  expect(gateway.discoverLocalServices).toHaveBeenCalledOnce()
})

test('删除最后一个匹配配置时重新核验过期结果', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
  try {
    const { gateway } = renderSettings([profile])
    const edit = await screen.findByRole('button', { name: 'app.edit Local viewer' })
    expect(screen.queryByRole('button', { name: 'localConnections.addService VNC' })).not.toBeInTheDocument()
    expect(edit).toBeEnabled()
    let complete!: (value: LocalServiceCandidate[]) => void
    gateway.discoverLocalServices.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
    clock.mockReturnValue(32_000)
    await deleteProfile()
    await waitFor(() => expect(gateway.discoverLocalServices).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('region', { name: 'localConnections.services' })).not.toBeInTheDocument()
    await act(async () => complete([]))
    expect(screen.queryByRole('button', { name: 'localConnections.addService VNC' })).not.toBeInTheDocument()
  } finally {
    clock.mockRestore()
  }
})

test('添加菜单只提供三类配置，远程桌面在表单中切换协议并保留探测预填', async () => {
  const { access, gateway } = renderSettings([], [rdp])
  await screen.findByRole('button', { name: 'localConnections.configureService RDP' })
  const trigger = screen.getByRole('button', { name: 'localConnections.add' })
  fireEvent.click(trigger)
  expect(screen.getByRole('heading', { name: 'localConnections.saved' })).toBeVisible()
  const menu = await screen.findByRole('menu')
  expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual([
    'SSH', 'hosts.access.desktop.title', 'hosts.access.file.title',
  ])
  fireEvent.keyDown(menu, { key: 'Escape' })
  expect(trigger).toHaveFocus()
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(trigger)
  fireEvent.click(await screen.findByRole('menuitem', { name: 'hosts.access.desktop.title' }))
  const create = await screen.findByRole('button', { name: 'app.create' })
  expect(screen.getByRole('heading', { name: 'hosts.access.desktop.title' })).toHaveFocus()
  expect(screen.getByRole('radio', { name: 'RDP' })).toBeChecked()
  fireEvent.change(screen.getByRole('textbox', { name: 'hosts.access.profileName' }), { target: { value: 'Windows' } })
  fireEvent.click(screen.getByRole('radio', { name: 'remoteDesktop.targetAuth.saveOption' }))
  fireEvent.change(screen.getByLabelText('remoteDesktop.rdp.targetAuth.password'), { target: { value: 'fixture-password' } })
  fireEvent.click(screen.getByRole('radio', { name: 'VNC' }))
  expect(screen.getByRole('textbox', { name: 'remoteDesktop.targetAddress' })).toHaveValue('127.0.0.1')
  expect(screen.getByRole('spinbutton', { name: 'remoteDesktop.port' })).toHaveValue('5900')
  fireEvent.click(screen.getByRole('radio', { name: 'RDP' }))
  expect(screen.getByRole('textbox', { name: 'hosts.access.profileName' })).toHaveValue('Windows')
  expect(screen.getByRole('radio', { name: 'remoteDesktop.targetAuth.promptOption' })).toBeChecked()
  expect(create).toBeEnabled()
  fireEvent.click(create)
  expect(await screen.findByRole('heading', { name: 'localConnections.saved' })).toBeVisible()
  expect(access.createRemoteDesktopProfile).toHaveBeenCalledWith(expect.objectContaining({
    protocol: 'rdp', route: 'direct',
    rdp: expect.objectContaining({ target_host: '127.0.0.1', port: 3391, username: 'operator' }),
  }))
  expect(gateway.quickAddLocalConnection).not.toHaveBeenCalled()
  expect(screen.queryByRole('region', { name: 'localConnections.services' })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'localConnections.profileActions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'app.delete' }))
  const dialog = await screen.findByRole('region', { name: 'hosts.access.deleteProfileTitle' })
  expect(dialog).toHaveTextContent('将删除 RDP 连接「Windows」。')
  fireEvent.click(within(dialog).getByRole('button', { name: 'app.delete' }))
  await waitFor(() => expect(access.deleteRemoteDesktopProfile).toHaveBeenCalledWith('profile-rdp', time))
})

test('从菜单添加首个连接时仅在选中类型后创建本机主机，返回列表后恢复焦点', async () => {
  const { gateway } = renderSettings([], [], false)
  const trigger = await screen.findByRole('button', { name: 'localConnections.add' })
  await waitFor(() => expect(trigger).toBeEnabled())
  fireEvent.click(trigger)
  expect(gateway.ensureLocalHost).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole('menuitem', { name: 'hosts.access.desktop.title' }))
  expect(await screen.findByRole('textbox', { name: 'remoteDesktop.targetAddress' })).toHaveValue('127.0.0.1')
  expect(screen.getByRole('radio', { name: 'VNC' })).toBeChecked()
  expect(gateway.ensureLocalHost).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'localConnections.backToList' }))
  expect(await screen.findByRole('button', { name: 'localConnections.add' })).toHaveFocus()
})
