import { act, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { DesktopAutomationAnswer, DesktopAutomationBootstrap, DesktopAutomationBridge } from '#common/contracts'
import type { VncViewerAdapter } from '../runtime/protocols/vnc/noVncAdapter.ts'
import { HostedVncViewer } from './HostedVncViewer'

const adapter = vi.hoisted(() => ({
  create: vi.fn(), sendCredentials: vi.fn(), approveServer: vi.fn(), dispose: vi.fn(), disconnect: vi.fn(),
}))
vi.mock('../runtime/protocols/vnc/noVncAdapter.ts', () => ({ VncViewerAdapter: { create: adapter.create } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
beforeEach(() => { vi.clearAllMocks(); adapter.create.mockResolvedValue(adapter) })

async function mount(remote = true) {
  const challenge = vi.fn<DesktopAutomationBridge['challenge']>()
  const credentials = vi.fn<DesktopAutomationBridge['credentials']>()
  const state = vi.fn<DesktopAutomationBridge['state']>().mockResolvedValue(undefined)
  const bridge = { challenge, credentials, state } as unknown as DesktopAutomationBridge
  const bootstrap: DesktopAutomationBootstrap = {
    streamURL: 'ws://localhost/', language: 'zh-CN', theme: 'dark', shared: false,
    credentialAvailable: true, remoteAutomation: remote,
    host: { id: 'host', session_id: 'session', generation: 2, name: 'test', state: 'preparing', show_sequence: 0 },
  }
  const result = render(<HostedVncViewer bootstrap={bootstrap} bridge={bridge} />)
  await act(async () => {})
  const options = adapter.create.mock.calls[0][0] as Parameters<typeof VncViewerAdapter.create>[0]
  return { events: options.events, challenge, credentials, state, unmount: result.unmount }
}

it('托管远程 VNC 仅在单密码请求使用已存凭据，多字段转发至原运行且不弹本机表单', async () => {
  const { events, challenge, credentials, state } = await mount()
  credentials.mockResolvedValue({ password: 'stored' })
  challenge.mockResolvedValue({ accept: true, username: 'test', password: 'entered' })
  await act(async () => events.onCredentialsRequired(['username', 'password']))
  expect(credentials).not.toHaveBeenCalled()
  expect(challenge).toHaveBeenCalledExactlyOnceWith({ kind: 'credentials', fields: ['username', 'password'] })
  expect(adapter.sendCredentials).toHaveBeenCalledWith({ username: 'test', password: 'entered' })
  await act(async () => events.onCredentialsRequired(['password']))
  expect(adapter.sendCredentials).toHaveBeenLastCalledWith({ password: 'stored' })
  expect(state).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('托管窗口销毁后拒绝迟到的 VNC 验证结果', async () => {
  const { events, challenge, unmount } = await mount()
  let answer!: (result: DesktopAutomationAnswer) => void
  challenge.mockReturnValue(new Promise(resolve => { answer = resolve }))
  await act(async () => events.onServerVerification({ type: 'RSA', fingerprint: 'SHA256:test' }))
  expect(challenge).toHaveBeenCalledWith({ kind: 'verification', type: 'RSA', fingerprint: 'SHA256:test' })
  unmount()
  await act(async () => answer({ accept: true }))
  expect(adapter.approveServer).not.toHaveBeenCalled()
  expect(adapter.dispose).toHaveBeenCalledTimes(1)
})

it('原有本机托管仍在本机确认 VNC 身份', async () => {
  const { events, challenge, state } = await mount(false)
  await act(async () => events.onServerVerification({ type: 'RSA', fingerprint: 'SHA256:test' }))
  expect(state).toHaveBeenCalledWith('waiting_user_action')
  expect(challenge).not.toHaveBeenCalled()
  expect(await screen.findByText('SHA256:test')).toBeInTheDocument()
})
