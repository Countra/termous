import { renderWithFeedback as render } from '../../../test/renderWithFeedback'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeAll, expect, test, vi } from 'vitest'
import type { RemoteLauncher } from '#common/contracts'
import { changeLanguage } from '#shared/i18n'
import { deferred, ok, policyGateway } from '../../../test/remotePolicyEditor'
import { RemoteAccountAccess } from './RemoteAccountAccess'

const bridge = vi.hoisted(() => ({ current: undefined as RemoteLauncher | undefined }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ remoteControl: bridge.current }) }))
beforeAll(async () => { await changeLanguage('zh-CN') })

const target = { id: 'target', name: '办公电脑', status: 'active', platform: 'windows' } as const
const online = { id: target.id, name: target.name, trust: 'active', online: 'online',
  advertisement: { protocol: 'termous-remote-v1', host_enabled: true, platform: 'windows', policy_revision: '1' } }

test('引导用户在目标电脑开启，刷新后只在主动点击时连接，不改本机权限', async () => {
  const { api } = policyGateway({ enabled: false })
  bridge.current = api
  vi.mocked(api.devices).mockResolvedValueOnce(ok([{ ...online, advertisement: { ...online.advertisement, host_enabled: false } }]))
    .mockResolvedValue(ok([online]))
  render(<RemoteAccountAccess generation="account" currentDevice="current" trusted>
    {(row, refresh) => <>{row(target)}<button onClick={refresh}>刷新设备</button></>}
  </RemoteAccountAccess>)
  const help = await screen.findByRole('button', { name: '连接帮助 · 办公电脑' })
  const connect = screen.getByRole('button', { name: '远程连接' })
  expect(connect).toBeDisabled()
  fireEvent.click(connect)
  expect(screen.queryByText('在目标电脑上开启远控')).toBeNull()
  expect(screen.getByText('在线')).toBeVisible()
  fireEvent.click(help)
  await waitFor(() => expect(screen.getByText('在目标电脑上开启远控')).toBeVisible())
  expect(help).toHaveAccessibleDescription(/账号 → 设备 → 管理访问范围.*允许远程控制/)
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(screen.queryByRole('button', { name: '刷新' })).toBeNull()
  expect(connect).toBeDisabled()
  fireEvent.keyDown(help, { key: 'Escape' })
  expect(help).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(screen.getByRole('button', { name: '刷新设备' }))
  await waitFor(() => expect(connect).toBeEnabled())
  expect(screen.queryByRole('button', { name: /连接帮助/ })).toBeNull()
  expect(api.open).not.toHaveBeenCalled()
  expect(api.editPolicy).not.toHaveBeenCalled()
  expect(api.changePolicy).not.toHaveBeenCalled()
  fireEvent.click(connect)
  expect(api.open).toHaveBeenCalledExactlyOnceWith('account', target.id, target.name)
})

test('本机未授权时只提示授权，不请求在线列表、访问策略或连接', async () => {
  const { api } = policyGateway()
  bridge.current = api
  render(<RemoteAccountAccess generation="account" currentDevice="current" trusted={false}>
    {row => row(target)}
  </RemoteAccountAccess>)
  expect(screen.getByRole('button', { name: '远程连接' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: '连接帮助 · 办公电脑' }))
  await waitFor(() => expect(screen.getByText(/授权当前设备/)).toBeVisible())
  expect(screen.queryByText('管理访问范围')).toBeNull()
  expect(api.devices).not.toHaveBeenCalled()
  expect(api.policy).not.toHaveBeenCalled()
  expect(api.open).not.toHaveBeenCalled()
})

test('不把状态读取失败、待批准设备或手机当成尚未开启远控的电脑', async () => {
  const { api } = policyGateway()
  bridge.current = api
  vi.mocked(api.devices).mockResolvedValue(ok([online, {
    ...online, id: 'phone', advertisement: { ...online.advertisement, platform: 'android', host_enabled: false },
  }]))
  render(<RemoteAccountAccess generation="account" currentDevice="current" trusted>
    {row => <>{row({ ...target, status: 'pending' })}{row({ ...target, id: 'phone', name: '手机', platform: 'unknown' })}{row({ ...target, id: 'other', name: '其他电脑' })}</>}
  </RemoteAccountAccess>)
  await screen.findByText('在线')
  expect(screen.getAllByText('状态未知')).toHaveLength(2)
  for (const button of screen.getAllByRole('button', { name: '远程连接' })) expect(button).toBeDisabled()
  for (const [name, message] of [['办公电脑', /在目标设备上发起授权申请/], ['手机', /暂不支持远程控制 Android/], ['其他电脑', /请刷新设备列表/]] as const) {
    const help = screen.getByRole('button', { name: `连接帮助 · ${name}` })
    fireEvent.click(help)
    await waitFor(() => expect(screen.getByText(message)).toBeVisible())
    expect(screen.queryByText('在目标电脑上开启远控')).toBeNull()
    fireEvent.keyDown(help, { key: 'Escape' })
  }
})

test('离线和版本不兼容时给出对应提示，恢复在线后收起帮助且不自动连接', async () => {
  const { api } = policyGateway()
  bridge.current = api
  vi.mocked(api.devices).mockResolvedValueOnce(ok([{ ...online, online: 'offline' }]))
    .mockResolvedValueOnce(ok([{ ...online, advertisement: { ...online.advertisement, protocol: 'unsupported' } }]))
    .mockResolvedValue(ok([online]))
  render(<RemoteAccountAccess generation="account" currentDevice="current" trusted>
    {(row, refresh) => <>{row(target)}<button onClick={refresh}>刷新设备</button></>}
  </RemoteAccountAccess>)
  const help = await screen.findByRole('button', { name: '连接帮助 · 办公电脑' })
  const refresh = screen.getByRole('button', { name: '刷新设备' })
  const connect = screen.getByRole('button', { name: '远程连接' })
  fireEvent.click(help)
  await waitFor(() => expect(screen.getByText('目标电脑已离线')).toBeVisible())
  expect(help).toHaveAccessibleDescription(/登录同一账号并保持在线/)
  expect(screen.queryByText(/账号 → 设备 → 管理访问范围/)).toBeNull()
  fireEvent.keyDown(help, { key: 'Tab' })
  expect(help).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(refresh)
  await screen.findByText('在线')
  fireEvent.click(help)
  await waitFor(() => expect(screen.getByText('远控版本不兼容')).toBeVisible())
  expect(connect).toBeDisabled()
  fireEvent.click(refresh)
  await waitFor(() => expect(connect).toBeEnabled())
  expect(help).not.toBeInTheDocument()
  expect(screen.queryByText('远控版本不兼容')).toBeNull()
  expect(api.open).not.toHaveBeenCalled()
})

test('手机状态变化时保留置灰的连接按钮，帮助只在点击时展开', async () => {
  const { api } = policyGateway()
  bridge.current = api
  const phone = { ...target, id: 'phone', platform: 'android' } as const
  vi.mocked(api.devices).mockResolvedValueOnce(ok([{
    ...online, id: phone.id, online: 'offline',
    advertisement: { ...online.advertisement, platform: '', protocol: '', host_enabled: false },
  }])).mockResolvedValueOnce(ok([]))
  render(<RemoteAccountAccess generation="account" currentDevice="current" trusted>
    {(row, refresh) => <><div data-testid="phone">{row(phone)}</div><button onClick={refresh}>刷新设备</button></>}
  </RemoteAccountAccess>)
  const actions = screen.getByTestId('phone')
  expect(await within(actions).findByText('离线')).toBeVisible()
  const connect = within(actions).getByRole('button', { name: '远程连接' })
  expect(connect).toBeDisabled()
  expect(screen.queryByText(/暂不支持远程控制 Android/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '刷新设备' }))
  await within(actions).findByText('状态未知')
  expect(connect).toBeDisabled()
  expect(api.open).not.toHaveBeenCalled()
})

test('窗口隐藏时停止读取，重新显示后先核对状态再允许连接', async ({ onTestFinished }) => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  onTestFinished(() => hidden.mockRestore())
  const { api } = policyGateway()
  bridge.current = api
  vi.mocked(api.devices).mockResolvedValueOnce(ok([online])).mockResolvedValue(ok([]))
  render(<RemoteAccountAccess generation="account" currentDevice="current" trusted>
    {row => row(target)}
  </RemoteAccountAccess>)
  const connect = screen.getByRole('button', { name: '远程连接' })
  expect(api.devices).not.toHaveBeenCalled()
  const changeVisibility = (value: boolean) => {
    hidden.mockReturnValue(value)
    fireEvent(document, new Event('visibilitychange'))
  }
  changeVisibility(false)
  await waitFor(() => expect(connect).toBeEnabled())
  changeVisibility(true)
  expect(connect).toBeDisabled()
  expect(api.devices).toHaveBeenCalledTimes(1)
  changeVisibility(false)
  await screen.findByRole('button', { name: '连接帮助 · 办公电脑' })
  expect(connect).toBeDisabled()
  expect(api.devices).toHaveBeenCalledTimes(2)
})

test('设备页隐藏后不复用旧在线能力，恢复后只接受最新一次请求', async () => {
  const { api } = policyGateway()
  const pending = deferred<Awaited<ReturnType<RemoteLauncher['devices']>>>()
  vi.mocked(api.devices).mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ ok: false, code: 'remote_not_supported' })
    .mockResolvedValue(ok([online]))
  bridge.current = api
  const page = (active: boolean) => <RemoteAccountAccess generation="account" currentDevice="current" trusted active={active}>
    {(row, refresh) => <>{row(target)}<button onClick={refresh}>刷新设备</button></>}
  </RemoteAccountAccess>
  const rendered = render(page(true))
  rendered.rerender(page(false))
  fireEvent.click(screen.getByRole('button', { name: '刷新设备' }))
  expect(api.devices).toHaveBeenCalledTimes(1)
  rendered.rerender(page(true))
  const help = await screen.findByRole('button', { name: '连接帮助 · 办公电脑' })
  await act(async () => pending.resolve(ok([online])))
  expect(screen.getByRole('button', { name: '远程连接' })).toBeDisabled()
  fireEvent.click(help)
  await waitFor(() => expect(screen.getByText('云服务尚未开启远控或需要升级。')).toBeVisible())
  fireEvent.click(screen.getByRole('button', { name: '刷新设备' }))
  await waitFor(() => expect(screen.getByRole('button', { name: '远程连接' })).toBeEnabled())
  expect(help).not.toBeInTheDocument()
  expect(api.open).not.toHaveBeenCalled()
})
