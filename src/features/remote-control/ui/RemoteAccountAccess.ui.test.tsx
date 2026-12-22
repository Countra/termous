import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { beforeAll, expect, test, vi } from 'vitest'
import type { RemoteForwardingSource, RemoteLauncher, RemotePolicyEditor, RemotePolicyReceipt, RemoteResult } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { deferred, ok, policyGateway } from '../../../test/remotePolicyEditor'
import { RemoteAccountAccess } from './RemoteAccountAccess'

const bridge = vi.hoisted(() => ({ current: undefined as RemoteLauncher | undefined }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ remoteControl: bridge.current }) }))
beforeAll(async () => { await changeLanguage('zh-CN') })
const view = (generation = 'account', renderCurrent = false, accessCatalogVersion?: string) => <ConfigProvider theme={{ token: { motion: false } }} button={{ autoInsertSpace: false }}><RemoteAccountAccess generation={generation} currentDevice="current" trusted accessCatalogVersion={accessCatalogVersion}>{renderDevice => renderCurrent ? renderDevice({ id: 'current', name: '本机示例', status: 'active', platform: 'windows' }) : null}</RemoteAccountAccess></ConfigProvider>
async function open() {
  fireEvent.click(screen.getByRole('button', { name: '管理访问范围' }))
  await screen.findByRole('switch', { name: '允许远程控制' })
}
function tab(name: RegExp) { fireEvent.click(screen.getByRole('tab', { name })) }

test('本机标签只显示已确认的开关状态，预选完全控制仍需确认', async () => {
  const { api } = policyGateway({ enabled: false, access_mode: 'full', revision: 0 })
  bridge.current = api
  render(view())
  expect(screen.getByRole('heading', { name: '允许远程控制' })).toBeVisible()
  expect(await screen.findByText('未开启')).toBeVisible()
  expect(api.policy).toHaveBeenCalledExactlyOnceWith('account')
  expect(api.editPolicy).not.toHaveBeenCalled()
  await open()
  const toggle = screen.getByRole('switch', { name: '允许远程控制' })
  expect(toggle).toHaveAccessibleDescription(/先选择「自定义」/)
  fireEvent.click(toggle)
  await screen.findByText('允许完全控制？')
  expect(screen.getByText('未开启')).toBeInTheDocument()
  expect(api.changePolicy).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '允许' }))
  await waitFor(() => expect(toggle).toBeEnabled())
  expect(toggle).toBeChecked()
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /close|关闭/i }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByText('已开启')).toBeVisible()
  expect(screen.queryByText(/中开启远控/)).toBeNull()
  expect(api.policy).toHaveBeenCalledTimes(1)
  expect(api.changePolicy).toHaveBeenCalledExactlyOnceWith('account', expect.any(String), 0, { kind: 'enabled', enabled: true })
})

test('本机策略暂不可读时不误报关闭，刷新可恢复，旧账号迟到的响应不覆盖本机状态', async () => {
  const gateway = policyGateway()
  const pending = deferred<Awaited<ReturnType<RemoteLauncher['policy']>>>()
  vi.mocked(gateway.api.policy).mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('unavailable'))
  bridge.current = gateway.api
  const page = (generation: string) => <RemoteAccountAccess generation={generation} currentDevice="current" trusted>
    {(_, refresh) => <button onClick={refresh}>刷新设备</button>}
  </RemoteAccountAccess>
  const rendered = render(page('first'))
  rendered.rerender(page('next'))
  expect(await screen.findByText('状态未知')).toBeVisible()
  expect(screen.queryByText('未开启')).toBeNull()
  expect(screen.queryByText(/中开启远控/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '刷新设备' }))
  expect(await screen.findByText('已开启')).toBeVisible()
  await act(async () => pending.resolve(ok({ ...gateway.policy(), enabled: false })))
  expect(screen.getByText('已开启')).toBeVisible()
  expect(gateway.api.editPolicy).not.toHaveBeenCalled()
})

test('本机设备仅在 Core 提供开发能力时走现有远控入口', async () => {
  const device = { id: 'current', name: '本机示例', online: 'online', trust: 'active',
    advertisement: { protocol: 'termous-remote-v1', host_enabled: true, platform: 'windows', policy_revision: '1' } }
  const { api } = policyGateway({})
  api.devices = vi.fn().mockResolvedValue(ok([device]))
  api.open = vi.fn().mockResolvedValue(ok(true))
  bridge.current = api
  const rendered = render(view('account', true))
  await waitFor(() => expect(api.devices).toHaveBeenCalledWith('account'))
  expect(screen.queryByRole('button', { name: '连接本机实例' })).toBeNull()

  vi.mocked(api.devices).mockResolvedValue(ok([{ ...device, local_debug: true }]))
  rendered.rerender(view('test-account', true))
  fireEvent.click(await screen.findByRole('button', { name: '连接本机实例' }))
  await waitFor(() => expect(api.open).toHaveBeenCalledWith('test-account', 'current', '本机示例'))
})

test('勾选主机后立即切换桌面编辑，不必等待保存，两个写入串行执行', async () => {
  const pending = deferred<RemoteResult<RemotePolicyReceipt>>()
  const gateway = policyGateway({}, { changePolicy: vi.fn().mockReturnValueOnce(pending.promise).mockImplementation(async (_g, _e, revision, change) => gateway.apply(revision, change)) })
  bridge.current = gateway.api; render(view()); await open()
  expect(screen.queryByRole('button', { name: /保存|完成/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: '构建主机' }))
  tab(/桌面访问/)
  const desktop = screen.getByRole('checkbox', { name: /开发桌面/ })
  expect(desktop).toBeEnabled(); fireEvent.click(desktop)
  expect(gateway.api.changePolicy).toHaveBeenCalledTimes(1)
  await act(async () => pending.resolve(gateway.apply(4, { kind: 'hosts', add: ['build'] })))
  await waitFor(() => expect(gateway.api.changePolicy).toHaveBeenCalledTimes(2))
  expect(vi.mocked(gateway.api.changePolicy!).mock.calls[1].slice(2)).toEqual([5, { kind: 'desktops', add: ['rdp'] }])
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(desktop).toBeChecked()
})

test('桌面独立授权，取消主机后仍保留桌面与文件交换', async () => {
  const gateway = policyGateway({ hosts: [{ id: 'build', terminal_file_access: true, connections: [{ id: 'rdp', kind: 'desktop' }, { id: 'rdp', kind: 'desktop_exchange' }] }] })
  bridge.current = gateway.api; render(view()); await open()
  fireEvent.click(screen.getByRole('checkbox', { name: '构建主机' }))
  await waitFor(() => expect(screen.getByRole('checkbox', { name: '构建主机' })).toBeEnabled())
  tab(/桌面访问/)
  expect(screen.getByRole('checkbox', { name: /开发桌面/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /文件交换/ })).toBeChecked()
  expect(gateway.api.configure).not.toHaveBeenCalled()
})

test('未授权主机也能直接选择桌面，总开关关闭时可以预配置', async () => {
  const { api } = policyGateway({ enabled: false, hosts: null, directories: null })
  bridge.current = api; render(view()); await open(); tab(/桌面访问/)
  fireEvent.click(screen.getByRole('checkbox', { name: /开发桌面/ }))
  await waitFor(() => expect(api.changePolicy).toHaveBeenCalledWith('account', expect.any(String), 4, { kind: 'desktops', add: ['rdp'] }))
  expect(screen.getByRole('switch', { name: '允许远程控制' })).not.toBeChecked()
  tab(/主机连接/); expect(screen.getByRole('checkbox', { name: '构建主机' })).not.toBeChecked()
})

test('筛选未授权的转发配置时，可直接返回全部列表', async () => {
  const { api } = policyGateway({}, {}, () => [
    { id: 'build-main', host_id: 'build', host_name: '构建主机', name: '构建服务' },
  ])
  bridge.current = api
  render(view())
  await open()
  tab(/端口转发/)
  const panel = within(screen.getByRole('region', { name: '端口转发' }))
  const filter = panel.getByRole('button', { name: '仅看已选', pressed: false })
  fireEvent.click(filter)
  await waitFor(() => expect(panel.getByText('暂无已选项')).toBeVisible())
  fireEvent.click(panel.getByRole('button', { name: '查看全部' }))
  expect(filter).toHaveAttribute('aria-pressed', 'false')
  expect(panel.getByRole('checkbox', { name: '构建服务' })).toBeInTheDocument()
  expect(api.changePolicy).not.toHaveBeenCalled()
})

test('转发权限按现有配置勾选，支持分组筛选、即时反馈和保存失败回读', async () => {
  const pending = deferred<RemoteResult<RemotePolicyReceipt>>()
  let sources: RemoteForwardingSource[] = [
    { id: 'build-main', host_id: 'build', host_name: '构建主机', name: '构建服务' },
    { id: 'build-monitor', host_id: 'build', host_name: '构建主机', name: '构建监控' },
    { id: 'prod-bastion', host_id: 'prod', host_name: '生产主机', name: '生产跳板' },
  ]
  const gateway = policyGateway({ forwarding_grants: [
    { host_id: 'build', ssh_profile_id: 'build-main' },
    { host_id: 'prod', ssh_profile_id: 'prod-bastion' },
    { host_id: 'prod', ssh_profile_id: 'prod-retired' },
  ] }, {}, () => sources)
  vi.mocked(gateway.api.changePolicy!).mockReturnValueOnce(pending.promise)
  bridge.current = gateway.api
  const rendered = render(view('account', false, 'before'))
  await open()
  tab(/端口转发/)
  const panel = within(screen.getByRole('region', { name: '端口转发' }))
  await waitFor(() => expect(panel.getByText('已授权 2 / 3')).toBeVisible())
  expect(panel.getByRole('checkbox', { name: /生产跳板/ })).toBeChecked()
  expect(panel.queryByText('prod-retired')).toBeNull()

  const search = panel.getByRole('textbox', { name: '搜索主机或 SSH 配置' })
  const build = within(panel.getByRole('region', { name: '构建主机' }))
  const grantGroup = '授权本组 · 构建主机'
  const revokeGroup = '移除本组授权 · 构建主机'
  expect(build.getByRole('heading', { name: '构建主机' })).toBeVisible()
  expect(build.getByText('已授权 1 / 2')).toBeVisible()
  fireEvent.change(search, { target: { value: '构建主机' } })
  expect(panel.getByRole('checkbox', { name: /构建服务/ })).toBeChecked()
  expect(panel.queryByRole('checkbox', { name: /生产跳板/ })).toBeNull()
  expect(build.queryByRole('button', { name: grantGroup })).toBeNull()
  fireEvent.change(search, { target: { value: '' } })

  const selected = panel.getByRole('button', { name: '仅看已选', pressed: false })
  fireEvent.click(selected)
  expect(selected).toHaveAttribute('aria-pressed', 'true')
  expect(panel.getByRole('checkbox', { name: '构建服务' })).toBeChecked()
  expect(panel.queryByRole('checkbox', { name: '构建监控' })).toBeNull()
  expect(build.queryByRole('button', { name: grantGroup })).toBeNull()
  fireEvent.click(selected)

  const group = build.getByRole('button', { name: grantGroup })
  fireEvent.click(group)
  const monitor = build.getByRole('checkbox', { name: '构建监控' })
  expect(monitor).toBeChecked()
  expect(monitor).toHaveAttribute('aria-busy', 'true')
  expect(group).toHaveAccessibleName(revokeGroup)
  expect(group).toHaveAttribute('aria-disabled', 'true')
  expect(panel.queryByText('正在更新')).toBeNull()
  fireEvent.click(group)
  fireEvent.click(monitor)
  expect(gateway.api.changePolicy).toHaveBeenCalledExactlyOnceWith('account', expect.any(String), 4, { kind: 'forwarding', add: ['build-monitor'] })
  await act(async () => pending.resolve(gateway.apply(4, { kind: 'forwarding', add: ['build-monitor'] })))
  expect(monitor).toHaveAttribute('aria-busy', 'false')
  expect(panel.getByRole('status')).toHaveTextContent('已授权 3 / 3')

  vi.mocked(gateway.api.changePolicy!).mockResolvedValueOnce({ ok: false, code: 'remote_policy_changed' })
  fireEvent.click(monitor)
  await screen.findByText('访问设置已变化，已停止后续修改。')
  await waitFor(() => expect(monitor).toBeChecked())

  sources = sources.filter(source => source.id !== 'prod-bastion')
  rendered.rerender(view('account', false, 'after'))
  await waitFor(() => expect(panel.getByRole('status')).toHaveTextContent('已授权 2 / 2'))
  expect(panel.queryByRole('region', { name: '生产主机' })).toBeNull()
})

test('按主机批量授权只提交当前主机的连接，切换到转发页时保留独立勾选', async () => {
  const ssh = { id: 'deploy', host_id: 'build', host_name: '构建主机', name: '部署会话' }
  const files = { id: 'shared', host_id: 'build', host_name: '构建主机', name: '构建产物' }
  const gateway = policyGateway({
    hosts: [{ id: 'build', terminal_file_access: true, connections: [{ kind: 'ssh', id: ssh.id }] }],
  }, {}, () => [ssh])
  const read = gateway.api.editPolicy!
  gateway.api.editPolicy = vi.fn(async (generation, editor) => {
    const result = await read(generation, editor)
    return result.ok ? ok({ ...result.value, host_connections: [
      { ...ssh, kind: 'ssh' as const, engine: 'ssh' },
      { ...files, kind: 'files' as const, engine: 'sftp' },
    ] }) : result
  })
  bridge.current = gateway.api
  render(view())
  await open()

  const host = within(screen.getByRole('region', { name: '构建主机' }))
  expect(host.getByRole('checkbox', { name: /部署会话.*SSH/ })).toBeChecked()
  expect(host.getByRole('checkbox', { name: /构建产物.*SFTP/ })).not.toBeChecked()
  const group = host.getByRole('button', { name: '授权本组 · 构建主机' })
  fireEvent.click(group)
  expect(host.getByRole('checkbox', { name: /构建产物.*SFTP/ })).toBeChecked()
  await waitFor(() => expect(group).toHaveAttribute('aria-busy', 'false'))
  expect(gateway.api.changePolicy).toHaveBeenCalledWith('account', expect.any(String), 4, {
    kind: 'host_connections', connections: { add: [{ host_id: 'build', kind: 'files', id: files.id }] },
  })

  tab(/端口转发/)
  expect(screen.getByRole('checkbox', { name: '部署会话' })).not.toBeChecked()
  tab(/主机连接/)
  fireEvent.click(group)
  await waitFor(() => expect(gateway.api.changePolicy).toHaveBeenCalledWith('account', expect.any(String), 5, {
    kind: 'host_connections', connections: { remove: [
      { host_id: 'build', kind: 'ssh', id: ssh.id },
      { host_id: 'build', kind: 'files', id: files.id },
    ] },
  }))
})

test('失败使用弹出消息，不重放；分类切换保留搜索', async () => {
  const { api } = policyGateway({}, { changePolicy: vi.fn(async () => ({ ok: false as const, code: 'remote_policy_changed' })) })
  const read = api.editPolicy!
  const refresh = deferred<RemoteResult<RemotePolicyEditor>>()
  api.editPolicy = vi.fn().mockImplementationOnce(read).mockReturnValueOnce(refresh.promise).mockImplementation(read)
  bridge.current = api; render(view()); await open()
  fireEvent.change(screen.getByRole('textbox', { name: '搜索主机' }), { target: { value: '构建' } })
  fireEvent.click(screen.getByRole('checkbox', { name: '构建主机' }))
  await screen.findByText('访问设置已变化，已停止后续修改。')
  expect(within(screen.getByRole('dialog')).queryByText('访问设置已变化，已停止后续修改。')).not.toBeInTheDocument()
  await waitFor(() => expect(api.editPolicy).toHaveBeenCalledTimes(2))
  await act(async () => refresh.resolve({ ok: false, code: 'remote_unavailable' }))
  expect(screen.getByRole('checkbox', { name: '构建主机' })).toBeDisabled()
  fireEvent.click(await screen.findByRole('button', { name: '刷新' }))
  await waitFor(() => expect(screen.getByRole('checkbox', { name: '构建主机' })).toBeEnabled())
  tab(/桌面访问/); tab(/主机连接/)
  expect(screen.getByRole('textbox', { name: '搜索主机' })).toHaveValue('构建')
  expect(api.changePolicy).toHaveBeenCalledTimes(1)
})

test('切换账号关闭编辑器，迟到的目录选择不能提交', async () => {
  const selected = deferred<RemoteResult<string | null>>()
  const { api } = policyGateway({}, { selectPolicyDirectory: vi.fn(() => selected.promise) })
  bridge.current = api; const rendered = render(view()); await open(); tab(/此电脑的目录/)
  fireEvent.click(screen.getByRole('button', { name: '添加读写目录' }))
  rendered.rerender(view('next-account'))
  await act(async () => selected.resolve(ok('old-selection')))
  expect(api.changePolicy).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(api.closePolicyEditor).toHaveBeenCalled()
})

test('批量选择跳过不可用主机，选完后仍能一次清空', async () => {
  const gateway = policyGateway()
  const read = gateway.api.editPolicy!
  gateway.api.editPolicy = vi.fn(async (generation, editor) => {
    const result = await read(generation, editor)
    if (result.ok) result.value.hosts[1].status = 'unavailable'
    return result
  })
  bridge.current = gateway.api
  render(view()); await open()
  fireEvent.click(screen.getByRole('checkbox', { name: '全选' }))
  await waitFor(() => expect(screen.getByRole('checkbox', { name: '取消选择' })).toBeEnabled())
  expect(screen.getByRole('checkbox', { name: '生产主机' })).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: '取消选择' }))
  await waitFor(() => expect(gateway.api.changePolicy).toHaveBeenCalledTimes(2))
  expect(vi.mocked(gateway.api.changePolicy!).mock.calls[1][3]).toEqual({ kind: 'hosts', remove: ['build'] })
})
