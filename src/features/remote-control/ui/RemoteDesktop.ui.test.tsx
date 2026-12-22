import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { create } from '@bufbuild/protobuf'
import { ConfigProvider } from 'antd'
import type { PropsWithChildren } from 'react'
import { EventSchema, ResponseSchema, SessionSchema } from '@termous/remote-protocol'
import type { DesktopGateway, DesktopSessionEvents } from '@termous/remote-protocol/desktop'
import { DesktopPresentationPreferences } from '@termous/remote-protocol/presentation'
import { DesktopExchangeSchema, DesktopStateSchema, DesktopTargetSchema } from '@termous/remote-protocol/desktop-protocol'
import { beforeEach, expect, test, vi } from 'vitest'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { desktopAudioPreference } from '../model/desktopAudioPreference'
import { RemoteDesktop } from './RemoteDesktop'

function WithoutMotion({ children }: PropsWithChildren) { return <ConfigProvider theme={{ token: { motion: false } }}>{children}</ConfigProvider> }
function desktopClient(request = vi.fn()) { return { request, bridge: {}, connection: { id: 'parent' }, presentations: new DesktopPresentationPreferences() } as unknown as RemoteClient }

const audioFixture = vi.hoisted(() => ({ ready: true, set: vi.fn(), suspend: vi.fn() }))
const handoffs = vi.hoisted(() => vi.fn())
const recoveryFixture = vi.hoisted(() => ({ exclusive: false, resume: undefined as { attachmentId: string; deadline: number } | undefined }))
beforeEach(() => { handoffs.mockReset(); recoveryFixture.exclusive = false; recoveryFixture.resume = undefined })
beforeEach(() => { audioFixture.ready = true; audioFixture.set.mockReset(); audioFixture.suspend.mockReset() })
const fixture = vi.hoisted(() => ({ events: undefined as DesktopSessionEvents | undefined, gateways: [] as DesktopGateway[], firstFrame: true, controlAvailable: true, cleanupConfirmed: true, start: vi.fn(), close: vi.fn(), input: vi.fn(), display: vi.fn(), openFileExchange: vi.fn(), readClipboard: vi.fn() }))
beforeEach(() => { fixture.gateways = []; fixture.firstFrame = true; fixture.controlAvailable = true; fixture.cleanupConfirmed = true; fixture.start.mockReset(); fixture.close.mockReset().mockResolvedValue(undefined); fixture.input.mockReset(); fixture.display.mockReset(); fixture.openFileExchange.mockReset(); fixture.readClipboard.mockReset() })
const windowFixture = vi.hoisted(() => ({ available: false, holdsControl: true, restore: vi.fn() }))
beforeEach(() => { windowFixture.available = false; windowFixture.holdsControl = true; windowFixture.restore.mockReset() })
vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'zh-CN' } }) }))
vi.mock('@termous/remote-protocol/desktop', async (importOriginal) => ({
  ...await importOriginal<typeof import('@termous/remote-protocol/desktop')>(),
  RemoteDesktopSession: class {
    // 模拟尚未过期的旧租约，验证界面不依赖远端清理消息才能禁用操作。
    get owned() { return fixture.controlAvailable }
    get holdsControl() { return windowFixture.holdsControl }
    get windowManagement() { return windowFixture.available }
    get windowManagementAvailable() { return windowFixture.available }
    restoreMinimizedWindow = windowFixture.restore
    get controlAvailable() { return fixture.controlAvailable }
    controlGeneration = 1n
    get cleanupConfirmed() { return fixture.cleanupConfirmed }
    get exclusiveVnc() { return recoveryFixture.exclusive }
    get resumeIntent() { return recoveryFixture.resume }
    dimensions = { width: 1920, height: 1080 }
    constructor(gateway: DesktopGateway, _id: string, _generation: bigint, events: DesktopSessionEvents) { fixture.events = events; fixture.gateways.push(gateway) }
    startupOperationId = ''
    start(_target: unknown, _video: unknown, replace: boolean, resume?: unknown, retry?: unknown) {
      if (fixture.gateways[fixture.gateways.length - 1]?.capabilities?.includes('desktop-startup-recovery-v1')) this.startupOperationId = 'attempt-' + fixture.gateways.length
      handoffs(resume, retry)
      fixture.start(replace)
      fixture.events?.state(create(DesktopStateSchema, { width: 1920, height: 1080, capabilities: ['resize', 'pointer', 'keyboard', 'text', 'clipboard', 'ctrl_alt_del', 'files'] }))
      if (fixture.firstFrame) fixture.events?.status('viewing')
      return Promise.resolve()
    }
    close() { return fixture.close() }
    get audioReady() { return audioFixture.ready }
    setAudio = audioFixture.set
    suspendAudio = audioFixture.suspend
    input = fixture.input
    display = fixture.display
    openFileExchange = fixture.openFileExchange
    readClipboard = fixture.readClipboard
  },
}))

test('首次恢复仅交接一次并保留原期限，取消后旧回调不能重新加入', async () => {
  fixture.firstFrame = false
  const client = desktopClient()
  const session = create(SessionSchema, { id: 'rdp', kind: 'desktop', engine: 'rdp', generation: 1n })
  render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  const retry = { operationId: 'attempt-1', attachmentId: 'viewer', deadline: performance.now() + 30_000, fallback: true }
  const old = fixture.events!
  act(() => { expect(old.retryStartup?.(retry, 'desktop_connection_timeout')).toBe(true) })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  expect(handoffs.mock.lastCall).toEqual([undefined, retry])
  expect(fixture.events?.retryStartup?.(retry, 'desktop_connection_timeout')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: /取\s*消/ }))
  expect(old.retryStartup?.(retry, 'desktop_connection_timeout')).toBe(false)
  expect(fixture.start).toHaveBeenCalledTimes(2)
})

test('RDP 调整尺寸后沿用已确认的观看，不重新发起普通加入', async () => {
  const client = desktopClient()
  Object.assign(client.connection, { capabilities: ['desktop-startup-recovery-v1', 'desktop-resume-v1'] })
  const session = create(SessionSchema, { id: 'rdp', kind: 'desktop', engine: 'rdp', generation: 1n })
  render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  recoveryFixture.resume = { attachmentId: 'viewer', deadline: performance.now() + 30_000 }
  act(() => fixture.events?.status('closed', 'desktop_display_changed'))
  await waitFor(() => expect(handoffs.mock.lastCall).toEqual([recoveryFixture.resume, undefined]))
  expect(fixture.start).toHaveBeenLastCalledWith(false)
})

test('独占 VNC 首帧失败后离开并返回标签页，必须明确确认才能再次加入', async () => {
  fixture.firstFrame = false
  const client = desktopClient()
  Object.assign(client.connection, { capabilities: ['desktop-startup-recovery-v1'] })
  const session = create(SessionSchema, { id: 'vnc', kind: 'desktop', engine: 'vnc', generation: 1n })
  const page = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  recoveryFixture.exclusive = true
  act(() => fixture.events?.status('closed', 'desktop_first_frame_timeout'))
  page.rerender(<RemoteDesktop client={client} session={session} active={false} />)
  page.rerender(<RemoteDesktop client={client} session={session} active />)
  fireEvent.click(await screen.findByRole('button', { name: '重新加入' }))
  const confirm = await screen.findByRole('button', { name: '确认重新连接' })
  expect(fixture.start).toHaveBeenCalledOnce()
  fireEvent.click(confirm)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
})

test.each([true, false])('会话自动换代只按原操作号复核，从不直接创建新观看（许可 %s）', async retryable => {
  fixture.firstFrame = false
  const client = desktopClient()
  Object.assign(client.connection, { capabilities: ['desktop-startup-recovery-v1'] })
  client.desktop = vi.fn().mockResolvedValue({ startup: { cleanup: 'released', code: 'desktop_source_closed', attachmentId: 'viewer', retryable } })
  const session = create(SessionSchema, { id: 'rdp', kind: 'desktop', engine: 'rdp', generation: 1n })
  const page = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  page.rerender(<RemoteDesktop client={client} session={{ ...session, generation: 2n }} active />)
  await waitFor(() => expect(client.desktop).toHaveBeenCalledExactlyOnceWith({
    action: 'startup_status', previousOperationId: 'attempt-1', sessionId: 'rdp', connectionGeneration: 2n,
  }))
  if (retryable) await waitFor(() => expect(handoffs.mock.lastCall?.[1]).toMatchObject({ operationId: 'attempt-1', attachmentId: 'viewer' }))
  else {
    expect(await screen.findByText('desktop_source_closed')).toBeInTheDocument()
    expect(fixture.start).toHaveBeenCalledOnce()
  }
})

test.each([
  ['rdp', 'REMOTE_DESKTOP_TARGET_CONNECT_FAILED', '无法连接 RDP 主机。'],
  ['vnc', 'REMOTE_DESKTOP_TARGET_CONNECT_FAILED', '无法连接 VNC 主机。'],
  ['rdp', 'SSH_CONNECT_FAILED', '无法建立 SSH 隧道，请检查跳板机连接和登录凭据。'],
])('目标会话失败和媒体故障分别显示 %s %s', (engine, errorCode, label) => {
  const session = create(SessionSchema, { id: engine, kind: 'desktop', engine, errorCode, generation: 1n, state: 'failed' })
  render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  expect(screen.getByText(label)).toBeVisible()
  expect(fixture.start).not.toHaveBeenCalled()
})

test('跳板机指纹变化时停止等待，不显示普通重试入口', async () => {
  const session = create(SessionSchema, { id: 'rdp', kind: 'desktop', engine: 'rdp', generation: 0n, hostKeyChallengeId: 'route' })
  const client = desktopClient()
  Object.assign(client.connection, { capabilities: ['desktop-startup-recovery-v1'] })
  client.desktop = vi.fn().mockRejectedValueOnce(new RemoteError('remote_host_key_changed'))
    .mockResolvedValue({ challenge: { kind: 'host_key', id: 'next', fingerprint: 'new-key' } })
  const page = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  expect(await screen.findByRole('heading', { name: '目标会话未就绪' })).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('目标会话未就绪')
  expect(screen.getByRole('status')).toHaveAttribute('data-busy', 'false')
  expect(screen.getByRole('alert')).toHaveTextContent('SSH 主机密钥已变化')
  expect(screen.queryByRole('button', { name: '重新加入' })).not.toBeInTheDocument()
  expect(fixture.start).not.toHaveBeenCalled()

  page.rerender(<RemoteDesktop client={client} session={{ ...session, hostKeyChallengeId: 'next' }} active />)
  expect(screen.getByRole('status')).toHaveTextContent('正在连接桌面')
  expect(screen.getByRole('status')).toHaveAttribute('data-busy', 'true')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByText('new-key')).toBeVisible())
  expect(fixture.start).not.toHaveBeenCalled()
})

test('跳板验证换代后，旧请求的迟到失败不覆盖当前验证状态', async () => {
  const session = create(SessionSchema, { id: 'rdp', kind: 'desktop', engine: 'rdp', hostKeyChallengeId: 'old' })
  const client = desktopClient()
  Object.assign(client.connection, { capabilities: ['desktop-startup-recovery-v1'] })
  let failOld!: () => void
  const pending = new Promise<never>((_, reject) => { failOld = () => reject(new RemoteError('remote_host_key_changed')) })
  client.desktop = vi.fn().mockReturnValueOnce(pending)
    .mockResolvedValue({ challenge: { kind: 'host_key', id: 'next', fingerprint: 'new-key' } })
  const page = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  expect(client.desktop).toHaveBeenCalledOnce()
  page.rerender(<RemoteDesktop client={client} session={{ ...session, hostKeyChallengeId: 'next' }} active />)
  await waitFor(() => expect(screen.getByText('new-key')).toBeVisible())
  await act(async () => { failOld() })
  expect(screen.getByText('new-key')).toBeVisible()
  expect(screen.getByRole('status', { hidden: true })).toHaveAttribute('data-busy', 'true')
  expect(screen.queryByRole('alert', { hidden: true })).not.toBeInTheDocument()
  expect(fixture.start).not.toHaveBeenCalled()
})

test('零代次路由只核对当前跳板主机指纹，确认前不加入桌面', async () => {
  const changed = vi.fn()
  const challenge = { kind: 'host_key', id: 'route', host: 'example.invalid', port: 22, fingerprint: 'sample' }
  const session = create(SessionSchema, { id: 'rdp', kind: 'desktop', engine: 'rdp', generation: 0n, hostKeyChallengeId: 'route' })
  const client = desktopClient(vi.fn().mockResolvedValue({ result: { case: 'session', value: session } }))
  Object.assign(client.connection, { capabilities: ['desktop-startup-recovery-v1'] })
  client.desktop = vi.fn().mockResolvedValue({ challenge })
  render(<RemoteDesktop client={client} session={session} active changed={changed} />, { wrapper: WithoutMotion })
  expect(await screen.findByText('sample')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '本次信任' }))
  await waitFor(() => expect(changed).toHaveBeenCalledOnce())
  expect(client.desktop).toHaveBeenLastCalledWith({
    action: 'route_challenge', sessionId: 'rdp', connectionGeneration: 0n,
    challengeId: 'route', decision: 'accept_once', fingerprint: 'sample',
  })
  expect(fixture.start).not.toHaveBeenCalled()
})

test('锁屏到恢复期间保持原视频容器和暂停提示，避免把恢复原因重复显示为错误', async () => {
  const client = desktopClient()
  Object.assign(client, { hostPresentations: new DesktopPresentationPreferences() })
  const target = create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: 'display', sourceKind: 'screen', sourceGeneration: 1n })
  const { container } = render(<RemoteDesktop client={client} active target={target} />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  const video = container.querySelector('video')
  for (const [reason, label] of [['desktop_session_locked', '等待被控设备解锁'], ['desktop_session_resuming', '正在恢复桌面连接']]) {
    act(() => fixture.events?.status('paused', reason))
    expect(video?.parentElement).toHaveAttribute('data-paused', 'true')
    expect(screen.getByRole('status')).toHaveTextContent(label)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  }
  act(() => fixture.events?.status('viewing'))
  expect(container.querySelector('video')).toBe(video)
  expect(video?.parentElement).not.toHaveAttribute('data-paused')
})

test('最小化时可直接还原，控制权占用和访问暂停时保留原门禁', async () => {
  const client = desktopClient()
  Object.assign(client, { hostPresentations: new DesktopPresentationPreferences() })
  const target = create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: 'window', sourceKind: 'window', sourceGeneration: 1n })
  windowFixture.available = true
  windowFixture.holdsControl = false
  windowFixture.restore.mockResolvedValue(undefined)
  render(<RemoteDesktop client={client} active target={target} />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  const minimized = { capabilities: ['window_management'], window: { state: 'minimized' }, streamState: { status: 'paused', reason: 'window_minimized' } }
  act(() => {
    fixture.events?.state(create(DesktopStateSchema, minimized))
    fixture.events?.status('paused', 'window_minimized')
  })
  fireEvent.click(screen.getByRole('button', { name: '获取控制权并还原' }))
  await waitFor(() => expect(windowFixture.restore).toHaveBeenCalledOnce())
  act(() => fixture.events?.state(create(DesktopStateSchema, { ...minimized, control: { id: 'occupied', owner: 'local' } })))
  expect(screen.queryByRole('button', { name: /还原/u })).not.toBeInTheDocument()
  expect(screen.getByText('控制权已被占用，可显式接管。')).toBeVisible()
  act(() => {
    fixture.events?.state(create(DesktopStateSchema, { ...minimized, streamState: { status: 'restricted', reason: 'desktop_access_restricted' } }))
    fixture.events?.status('paused', 'desktop_access_restricted')
  })
  expect(screen.queryByText('窗口已最小化')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /还原/u })).not.toBeInTheDocument()
})

test('弹层状态提示使用当前播放容器，状态切换保留同一个视频节点', async () => {
  const client = desktopClient()
  Object.assign(client, { hostPresentations: new DesktopPresentationPreferences() })
  const target = create(DesktopTargetSchema, { kind: 'host_desktop', instanceId: 'core', sourceId: 'window', sourceKind: 'window', sourceGeneration: 1n })
  const { container } = render(<RemoteDesktop client={client} active target={target} />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  const video = container.querySelector('video')
  const publish = (windowPopupStatus: string) => act(() => fixture.events?.state(create(DesktopStateSchema, {
    streamState: { status: 'ready', windowPopupStatus },
  })))
  publish('view_only')
  expect(screen.getByText('部分弹层仅可查看').parentElement).toBe(video?.parentElement)
  publish('limited')
  expect(screen.getByText('部分弹层暂时无法显示')).toBeVisible()
  publish('')
  expect(screen.queryByText('部分弹层暂时无法显示')).not.toBeInTheDocument()
  expect(container.querySelector('video')).toBe(video)
})

test('声音在首次就绪时自动播放，恢复时沿用同一音源的静音选择', async () => {
  const client = desktopClient()
  Object.assign(client, { accountScope: 'test-audio-account' })
  Object.assign(client.connection, { scope: { host_id: 'test-host' } })
  const scope = JSON.stringify(['test-audio-account', 'test-host'])
  const legacyKey = 'termous.desktop.audio.v1.' + scope
  const currentKey = 'termous.desktop.audio.v2.' + scope
  const source = JSON.stringify(['rdp', 'audio', '1'])
  localStorage.setItem(legacyKey, JSON.stringify([source]))
  localStorage.removeItem(currentKey)
  let power!: (available: boolean) => void
  client.bridge.onDesktopAudioAvailable = listener => { power = listener; return () => {} }
  const publish = (enabled: boolean) => fixture.events?.audio?.({ source: 'rdp', status: enabled ? 'on' : 'off' })
  audioFixture.set.mockImplementation(publish)
  audioFixture.suspend.mockImplementation(() => publish(false))
  const session = create(SessionSchema, { id: 'audio', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  act(() => publish(false))
  expect(audioFixture.set).not.toHaveBeenCalled()
  act(() => power(true))
  await waitFor(() => expect(audioFixture.set).toHaveBeenCalledExactlyOnceWith(true))
  act(() => { power(false); power(true) })
  await waitFor(() => expect(audioFixture.set).toHaveBeenCalledTimes(2))
  expect(audioFixture.suspend).toHaveBeenCalledOnce()

  act(() => { audioFixture.ready = false; fixture.events?.inputReset?.(); publish(false) })
  expect(screen.getByRole('button', { name: '开启会话声音' })).toBeDisabled()
  expect(audioFixture.set).toHaveBeenCalledTimes(2)
  act(() => { audioFixture.ready = true; fixture.events?.status('viewing'); fixture.events?.state(create(DesktopStateSchema)) })
  await waitFor(() => expect(audioFixture.set).toHaveBeenCalledTimes(3))
  fireEvent.click(screen.getByRole('button', { name: '关闭会话声音' }))
  act(() => { power(false); power(true) })
  expect(audioFixture.set.mock.calls).toEqual([[true], [true], [true], [false]])
  expect(localStorage.getItem(currentKey)).toBe(JSON.stringify([source]))
  expect(localStorage.getItem(legacyKey)).toBe(JSON.stringify([source]))

  view.unmount()
  const next = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  act(() => { power(true); publish(false) })
  expect(audioFixture.set).toHaveBeenCalledTimes(4)
  expect(screen.getByRole('button', { name: '开启会话声音' })).toBeEnabled()

  next.rerender(<RemoteDesktop client={client} session={{ ...session, generation: 2n }} active />)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(3))
  act(() => publish(false))
  await waitFor(() => expect(audioFixture.set).toHaveBeenCalledTimes(5))
  expect(audioFixture.set).toHaveBeenLastCalledWith(true)
})

test('新增静音来源后仍保留先前的静音选择', () => {
  const account = 'mute-history-account', host = 'mute-history-host'
  const key = 'termous.desktop.audio.v2.' + JSON.stringify([account, host])
  localStorage.removeItem(key)
  try {
    for (let index = 0; index < 33; index++) {
      desktopAudioPreference(account, host, `source-${index}`).save(false)
    }
    expect(desktopAudioPreference(account, host, 'source-0').enabled()).toBe(false)
    expect(desktopAudioPreference(account, host, 'source-33').enabled()).toBe(true)
  } finally {
    localStorage.removeItem(key)
  }
})

test('内容恢复只更新输入可用性，保留画面且不显示切换加载层', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const view = render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  const video = view.container.querySelector('video')
  const state = create(DesktopStateSchema, { width: 1920, height: 1080, capabilities: ['pointer', 'keyboard', 'text'] })
  act(() => fixture.events?.state(state))
  expect(screen.getByRole('button', { name: '键盘' })).toBeEnabled()
  act(() => {
    fixture.controlAvailable = false
    fixture.events?.inputReset?.()
    fixture.events?.state(state)
  })
  expect(screen.getByRole('button', { name: '键盘' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '释放控制' })).toBeDisabled()
  expect(screen.getByRole('status')).toHaveTextContent('当前由你控制')
  expect(view.container.querySelector('.ant-spin')).toBeNull()
  expect(screen.queryByText('正在切换桌面')).not.toBeInTheDocument()
  expect(screen.queryByText('正在连接桌面')).not.toBeInTheDocument()
  expect(view.container.querySelector('video')).toBe(video)
  act(() => { fixture.controlAvailable = true; fixture.events?.state(state) })
  expect(screen.getByRole('button', { name: '键盘' })).toBeEnabled()
  expect(fixture.start).toHaveBeenCalledTimes(1)
  expect(fixture.close).not.toHaveBeenCalled()
})

test('兼容重连等待清理时切换代次，迟到结果不重启新会话', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const client = desktopClient()
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  act(() => fixture.events?.status('closed', 'desktop_h264_unsupported'))
  let finish!: () => void
  fixture.close.mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: '以兼容模式重新连接' }))
  view.rerender(<RemoteDesktop client={client} session={{ ...session, generation: 2n }} active />)
  await act(async () => finish())
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  expect(fixture.gateways).toHaveLength(2)
  expect(fixture.gateways[1].receiverPolicy).toBeUndefined()
})

test('兼容重连必须确认旧附着清理，暂停观看清除媒体展示', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const client = desktopClient(), changed = vi.fn()
  const view = render(<RemoteDesktop client={client} session={session} active onMediaDetails={changed} />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  act(() => fixture.events?.status('closed', 'desktop_h264_unsupported'))
  fixture.cleanupConfirmed = false
  fireEvent.click(screen.getByRole('button', { name: '以兼容模式重新连接' }))
  expect(await screen.findByText('desktop_cleanup_uncertain')).toBeInTheDocument()
  expect(fixture.start).toHaveBeenCalledTimes(1)
  view.rerender(<RemoteDesktop client={client} session={session} active={false} onMediaDetails={changed} />)
  expect(changed).toHaveBeenLastCalledWith('desktop', undefined)
})

test('VNC 前台自动开启，隐藏时保留同代观看且不启动新代次', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'vnc', generation: 1n, state: 'streaming' })
  const client = desktopClient(), changed = vi.fn()
  const view = render(<RemoteDesktop client={client} session={session} active={false} onMediaDetails={changed} />, { wrapper: WithoutMotion })
  await act(async () => {})
  expect(fixture.start).not.toHaveBeenCalled()
  view.rerender(<RemoteDesktop client={client} session={session} active onMediaDetails={changed} />)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  expect(fixture.start).toHaveBeenCalledWith(false)
  expect(screen.getByRole('status')).toHaveTextContent('当前由你控制')
  expect(changed).toHaveBeenLastCalledWith('desktop', expect.objectContaining({ transport: 'rfb' }))
  view.rerender(<RemoteDesktop client={client} session={session} active={false} onMediaDetails={changed} />)
  expect(changed).toHaveBeenLastCalledWith('desktop', undefined)
  expect(fixture.close).not.toHaveBeenCalled()
  view.rerender(<RemoteDesktop client={client} session={session} active onMediaDetails={changed} />)
  expect(changed).toHaveBeenLastCalledWith('desktop', expect.objectContaining({ transport: 'rfb' }))
  expect(fixture.start).toHaveBeenCalledTimes(1)
  const replacement = { ...session, generation: 2n }
  view.rerender(<RemoteDesktop client={client} session={replacement} active={false} onMediaDetails={changed} />)
  await waitFor(() => expect(fixture.close).toHaveBeenCalledTimes(1))
  expect(fixture.start).toHaveBeenCalledTimes(1)
  view.rerender(<RemoteDesktop client={client} session={replacement} active onMediaDetails={changed} />)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  expect(fixture.start).toHaveBeenLastCalledWith(false)
})

test('尚未收到首帧即切走标签时终止 VNC 交接，重新打开才发起新连接', async () => {
  fixture.firstFrame = false
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'vnc', generation: 1n, state: 'streaming' })
  const client = desktopClient()
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  let reply!: ReturnType<DesktopSessionEvents['challenge']>
  act(() => { reply = fixture.events!.challenge({ kind: 'vnc_credentials', fields: ['password'] }) })
  view.rerender(<RemoteDesktop client={client} session={session} active={false} />)
  await expect(reply).resolves.toEqual({ accept: false })
  await waitFor(() => expect(fixture.close).toHaveBeenCalledTimes(1))
  expect(fixture.start).toHaveBeenCalledTimes(1)
  view.rerender(<RemoteDesktop client={client} session={session} active />)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  expect(fixture.start).toHaveBeenLastCalledWith(false)
})

test('文件授权失败只在文件面板提示，重试成功不重建桌面连接', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const exchange = create(DesktopExchangeSchema, { id: 'exchange', resourceGeneration: 3n, targetPath: '\\\\tsclient\\TRM00001' })
  fixture.openFileExchange.mockRejectedValueOnce(new RemoteError('desktop_files_unauthorized')).mockResolvedValue(exchange)
  const request = vi.fn().mockResolvedValue(create(ResponseSchema, { result: { case: 'directory', value: { entries: [] } } }))
  render(<RemoteDesktop client={desktopClient(request)} session={session} active />, { wrapper: WithoutMotion })
  const files = await screen.findByRole('button', { name: 'RDP 文件交换' })
  await waitFor(() => expect(files).toBeEnabled())
  fireEvent.click(files)
  expect(await screen.findByRole('alert')).toHaveTextContent('请在被控电脑为此 RDP 配置开启“RDP 文件交换”授权')
  expect(screen.queryByText('桌面连接已断开')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '重新加入' })).not.toBeInTheDocument()
  expect(fixture.close).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '重试' }))
  await waitFor(() => expect(request).toHaveBeenCalledTimes(1))
  expect(request.mock.calls[0][0].operation.value.location).toMatchObject({ kind: 'desktop_exchange', resourceId: 'exchange', generation: 3n })
  expect(fixture.start).toHaveBeenCalledTimes(1)
  expect(fixture.close).not.toHaveBeenCalled()
})

test('文件准备只提交一次，观看停止后不展示迟到的交换区', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const exchange = create(DesktopExchangeSchema, { id: 'old-exchange', resourceGeneration: 3n })
  let finish!: (value: typeof exchange) => void
  fixture.openFileExchange.mockReturnValue(new Promise<typeof exchange>(resolve => { finish = resolve }))
  const client = desktopClient()
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  const files = await screen.findByRole('button', { name: 'RDP 文件交换' })
  await waitFor(() => expect(files).toBeEnabled())
  fireEvent.click(files); fireEvent.click(files)
  expect(fixture.openFileExchange).toHaveBeenCalledTimes(1)
  expect(screen.getByText('正在准备文件交换区…')).toBeInTheDocument()
  view.rerender(<RemoteDesktop client={client} session={session} active={false} />)
  await act(async () => finish(exchange))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(client.request).not.toHaveBeenCalled()
  view.rerender(<RemoteDesktop client={client} session={session} active />)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  expect(fixture.openFileExchange).toHaveBeenCalledTimes(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test.each([
  ['desktop_files_unsupported', '当前无法使用 RDP 文件交换'],
  ['desktop_directory_operation_failed', '交换目录映射失败'],
  ['desktop_directory_path_too_long', '本机交换目录路径超出 RDP 支持的长度'],
  ['private path=C:\\Users\\sensitive', '操作未能完成'],
])('文件错误与观看状态分离：%s', async (code, message) => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  fixture.openFileExchange.mockRejectedValue(new Error(code))
  render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  const files = await screen.findByRole('button', { name: 'RDP 文件交换' })
  await waitFor(() => expect(files).toBeEnabled())
  fireEvent.click(files)
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByText('桌面连接已断开')).not.toBeInTheDocument()
  expect(screen.queryByText(/sensitive/)).not.toBeInTheDocument()
  expect(fixture.close).not.toHaveBeenCalled()
})

test('全屏与窗口尺寸切换只调整显示，不重建媒体或改变目标分辨率', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const fullscreen = Object.getOwnPropertyDescriptor(Element.prototype, 'requestFullscreen')
  const requestFullscreen = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(Element.prototype, 'requestFullscreen', { configurable: true, value: requestFullscreen })
  try {
    render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
    await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
    for (let i = 0; i < 3; i++) {
      await act(async () => fireEvent.click(screen.getByRole('button', { name: '全屏' })))
      fireEvent(window, new Event('resize'))
      fireEvent(document, new Event('fullscreenchange'))
    }
    expect(requestFullscreen).toHaveBeenCalledTimes(3)
    expect(fixture.start).toHaveBeenCalledTimes(1)
    expect(fixture.close).not.toHaveBeenCalled()
    expect(fixture.input).not.toHaveBeenCalled()
    act(() => fixture.events?.status('recovering'))
    expect(screen.getByRole('status')).toHaveTextContent('正在恢复桌面连接')
    expect(screen.getByRole('button', { name: '键盘' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '重新加入' })).not.toBeInTheDocument()
    act(() => fixture.events?.status('viewing'))
    expect(fixture.start).toHaveBeenCalledTimes(1)
  } finally {
    if (fullscreen) Object.defineProperty(Element.prototype, 'requestFullscreen', fullscreen)
    else Reflect.deleteProperty(Element.prototype, 'requestFullscreen')
  }
})

test('父连接失效后立即禁用桌面操作，不等待旧控制租约过期', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(screen.getByRole('button', { name: '键盘' })).toBeEnabled())
  act(() => fixture.events?.status('closed', 'desktop_disconnected'))
  for (const name of ['键盘', '剪贴板', '接管控制']) {
    expect(screen.getByRole('button', { name })).toBeDisabled()
  }
  fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
  expect(screen.getByRole('combobox', { name: '远端桌面分辨率' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '重新加入' })).toBeEnabled()
})

test('全屏状态切换不重建观看，显示设置浮层保持在桌面容器内', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const view = render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  const descriptor = Object.getOwnPropertyDescriptor(document, 'fullscreenElement')
  try {
    fireEvent.click(screen.getByRole('button', { name: '显示与画质' }))
    expect(view.container).not.toContainElement(await screen.findByRole('dialog'))
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: view.container.querySelector('video')!.closest('[class*="desktop_"]') })
    fireEvent(document, new Event('fullscreenchange'))
    expect(screen.getByRole('button', { name: '退出全屏' })).toBeInTheDocument()
    await waitFor(() => expect(view.container).toContainElement(screen.getByRole('dialog')))
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
    fireEvent(document, new Event('fullscreenchange'))
    expect(screen.getByRole('button', { name: '全屏' })).toBeInTheDocument()
    await waitFor(() => expect(view.container).not.toContainElement(screen.getByRole('dialog')))
    expect(fixture.start).toHaveBeenCalledTimes(1)
    expect(fixture.close).not.toHaveBeenCalled()
  } finally {
    if (descriptor) Object.defineProperty(document, 'fullscreenElement', descriptor)
    else Reflect.deleteProperty(document, 'fullscreenElement')
  }
})

test('窗口模式浮层使用页面容器，避免会话容器裁剪详情和下拉菜单', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const view = render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: '桌面连接详情' }))
  const details = await screen.findByRole('region', { name: '桌面媒体' })
  expect(document.body).toContainElement(details)
  expect(view.container).not.toContainElement(details)
})

test('VNC 隐藏页签关闭输入弹窗，恢复观看时不会重新弹出旧草稿', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'vnc', generation: 1n, state: 'streaming' })
  const client = desktopClient()
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: '键盘' }))
  fireEvent.change(screen.getByRole('textbox', { name: '输入文本' }), { target: { value: '旧草稿' } })
  view.rerender(<RemoteDesktop client={client} session={session} active={false} />)
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  view.rerender(<RemoteDesktop client={client} session={session} active />)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(fixture.close).not.toHaveBeenCalled()
  expect(fixture.start).toHaveBeenCalledTimes(1)
})

test('VNC 凭据提示等到所属标签可见后展示', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'vnc', generation: 1n, state: 'streaming' })
  const client = desktopClient()
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  view.rerender(<RemoteDesktop client={client} session={session} active={false} />)
  let reply!: ReturnType<DesktopSessionEvents['challenge']>
  act(() => { reply = fixture.events!.challenge({ kind: 'vnc_credentials', fields: ['password'] }) })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  view.rerender(<RemoteDesktop client={client} session={session} active />)
  await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible())
  fireEvent.click(screen.getByRole('button', { name: '拒绝连接' }))
  await expect(reply).resolves.toMatchObject({ accept: false })
  expect(fixture.start).toHaveBeenCalledTimes(1)
})

test('旧观看代次的剪贴板结果不能覆盖新连接的输入', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  let finish!: (value: string) => void
  fixture.readClipboard.mockReturnValue(new Promise<string>(resolve => { finish = resolve }))
  const client = desktopClient()
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  fireEvent.click(screen.getByRole('button', { name: '剪贴板' }))
  fireEvent.click(screen.getByRole('button', { name: '接收远端剪贴板' }))
  expect(screen.getByRole('button', { name: '键盘' })).toBeDisabled()
  view.rerender(<RemoteDesktop client={client} session={{ ...session, generation: 2n }} active />)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  fireEvent.click(screen.getByRole('button', { name: '键盘' }))
  fireEvent.change(screen.getByRole('textbox', { name: '输入文本' }), { target: { value: '新连接输入' } })
  await act(async () => finish('旧剪贴板'))
  expect(screen.getByRole('textbox', { name: '输入文本' })).toHaveValue('新连接输入')
})

test('重附着恢复实际尺寸，新的目标连接代次恢复默认缩放', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const client = desktopClient()
  const view = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(1))
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '显示方式' }))
  fireEvent.click(await screen.findByText('原始比例'))
  await waitFor(() => expect(fixture.display).toHaveBeenLastCalledWith(false))
  fixture.display.mockClear()
  act(() => fixture.events?.status('closed', 'desktop_display_changed'))
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(fixture.display).toHaveBeenLastCalledWith(false))
  view.rerender(<RemoteDesktop client={client} session={{ ...session, generation: 2n }} active />)
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(fixture.display).toHaveBeenLastCalledWith(true))
})

test.each(['rdp', 'vnc'])('%s 重试等待旧附着释放，显式接替只用于当次请求', async engine => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine, generation: 1n, state: 'streaming' })
  render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledWith(false))
  act(() => fixture.events?.status('closed', 'desktop_control_locked'))
  fireEvent.click(screen.getByRole('button', { name: '接替远端连接' }))
  let finishCleanup!: () => void
  fixture.close.mockReturnValueOnce(new Promise<void>(resolve => { finishCleanup = resolve }))
  fireEvent.click(await screen.findByRole('button', { name: 'OK' }))
  await waitFor(() => expect(fixture.close).toHaveBeenCalledTimes(1))
  expect(fixture.start).toHaveBeenCalledTimes(1)
  await act(async () => finishCleanup())
  await waitFor(() => expect(fixture.start).toHaveBeenLastCalledWith(true))
  act(() => fixture.events?.status('closed', 'desktop_disconnected'))
  fireEvent.click(screen.getByRole('button', { name: '重新加入' }))
  await waitFor(() => expect(fixture.start).toHaveBeenCalledTimes(3))
  expect(fixture.start).toHaveBeenLastCalledWith(false)
})

test('连接结束立即撤销尚未回答的证书挑战', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalled())
  let reply: Promise<{ accept: boolean }> | undefined
  act(() => { reply = fixture.events?.challenge({ kind: 'vnc_certificate', fingerprint: 'test-fingerprint' }) })
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  act(() => fixture.events?.status('closed', 'desktop_disconnected'))
  await expect(reply).resolves.toEqual({ accept: false })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})

test('切换标签时先取消会话，再唤醒未回答的验证，避免代替用户提交拒绝', async () => {
  const events: string[] = []
  fixture.firstFrame = false
  fixture.close.mockImplementation(async () => { events.push('closed') })
  const client = desktopClient()
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n })
  const page = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  let answered!: Promise<void>
  act(() => {
    answered = fixture.events!.challenge({ kind: 'vnc_certificate', fingerprint: 'sample' }).then(() => { events.push('answered') })
  })
  page.rerender(<RemoteDesktop client={client} session={session} active={false} />)
  await answered
  expect(events).toEqual(['closed', 'answered'])
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('桌面候选网关只转交 ICE 事件并保留解除订阅能力', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const client = desktopClient()
  const listeners = new Set<Parameters<RemoteClient['onEvent']>[0]>()
  client.onEvent = listener => { listeners.add(listener); return () => { listeners.delete(listener) } }
  render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalled())
  const received = vi.fn(), unsubscribe = fixture.gateways[0].onICE(received)
  const ice = create(EventSchema, { type: 'desktop_ice', value: { case: 'desktopIce', value: { attachmentId: 'view', negotiationId: 'negotiation' } } })
  const stream = create(EventSchema, { type: 'desktop_stream_state', value: { case: 'desktopStreamState', value: { streamId: 'view' } } })
  for (const listener of listeners) { listener(stream); listener(ice) }
  expect(received).toHaveBeenCalledExactlyOnceWith(ice.value.value)
  unsubscribe()
  expect(listeners.size).toBe(0)
})

test('首帧失败保留实际画面路径，并将验证、权限和清理问题分别处理', async () => {
  fixture.firstFrame = false
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  const client = desktopClient()
  Object.assign(client.connection, { capabilities: ['desktop-startup-recovery-v1'], stats: { path: 'direct' } })
  const page = render(<RemoteDesktop client={client} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalledOnce())
  client.controlPath = 'relay'
  act(() => {
    fixture.events?.stage?.('video_rebind')
    fixture.events?.media?.({ attachmentId: 'a', mediaGeneration: 1n, sampledAt: Date.now(), path: 'direct', localRelayProtocol: 'none' })
    fixture.events?.media?.(undefined)
    fixture.events?.status('closed', 'desktop_video_decode_timeout')
  })
  expect(screen.getByRole('heading', { name: '画面未能显示' })).toBeVisible()
  const details = screen.getByText('连接详情')
  expect(details.closest('details')).not.toHaveAttribute('open')
  fireEvent.click(details)
  expect(details.closest('details')).toHaveAttribute('open')
  expect(screen.getByText('主连接').nextElementSibling).toHaveTextContent('云中继')
  expect(screen.getByText('画面连接').nextElementSibling).toHaveTextContent('直连')
  expect(screen.getByText('最后阶段').nextElementSibling).toHaveTextContent('恢复画面')
  expect(screen.getByText('desktop_video_decode_timeout')).toBeVisible()
  expect(screen.getByText('等待画面显示超时，请重新加入。')).toBeVisible()
  expect(screen.getByRole('button', { name: '重新加入' })).toBeEnabled()
  act(() => fixture.events?.status('closed', 'desktop_authentication_failed'))
  expect(screen.getByRole('button', { name: '重新验证' })).toBeEnabled()
  act(() => fixture.events?.status('closed', 'remote_permission_denied'))
  expect(screen.getByText(/未获查看授权/)).toBeVisible()
  expect(screen.queryByRole('button', { name: '重新加入' })).not.toBeInTheDocument()
  act(() => fixture.events?.status('closed', 'desktop_cleanup_uncertain'))
  expect(screen.getByText(/清理未完成/)).toBeVisible()
  page.rerender(<RemoteDesktop client={client} session={session} active={false} />)
  page.rerender(<RemoteDesktop client={client} session={session} active />)
  expect(await screen.findByText(/清理未完成/)).toBeVisible()
  expect(screen.queryByRole('button', { name: '重新加入' })).not.toBeInTheDocument()
  expect(fixture.start).toHaveBeenCalledOnce()
})

test('桌面网络配置错误展示具体原因和错误码，且不回显任意异常正文', async () => {
  const session = create(SessionSchema, { id: 'desktop', kind: 'desktop', engine: 'rdp', generation: 1n, state: 'streaming' })
  render(<RemoteDesktop client={desktopClient()} session={session} active />, { wrapper: WithoutMotion })
  await waitFor(() => expect(fixture.start).toHaveBeenCalled())
  act(() => fixture.events?.status('closed', 'desktop_ice_invalid'))
  expect(screen.getByText('桌面网络配置无效，请检查 STUN/TURN 设置。')).toBeInTheDocument()
  expect(screen.getByText('desktop_ice_invalid')).toBeInTheDocument()
  act(() => fixture.events?.status('closed', 'desktop_channel_closed'))
  expect(screen.getByRole('heading', { name: '画面连接已中断' })).toBeVisible()
  act(() => fixture.events?.status('closed', 'desktop_startup_uncertain'))
  expect(screen.getByRole('heading', { name: '连接状态待确认' })).toBeVisible()
  expect(screen.queryByRole('button', { name: '核对上次连接' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '重新加入' })).not.toBeInTheDocument()
  act(() => fixture.events?.status('closed', 'invalid turn:private.invalid credential=synthetic'))
  expect(screen.queryByText(/credential=synthetic/)).not.toBeInTheDocument()
  expect(screen.getByText('desktop_operation_failed')).toBeInTheDocument()
})
