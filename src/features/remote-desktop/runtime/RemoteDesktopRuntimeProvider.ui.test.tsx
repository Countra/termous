import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App as AntdApp, ConfigProvider } from 'antd'
import { useLayoutEffect } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import type {
  RemoteDesktopAccessProfile,
  RemoteDesktopAttachTicket,
  RemoteDesktopSession,
} from '#entities/remote-desktop'
import type { RemoteDesktopGateway } from '../api/remoteDesktopGateway'
import { RemoteDesktopViewport } from '../ui/RemoteDesktopViewport'
import { useRemoteDesktopConnectionMetrics } from './core/connectionMetricsStore'
import { useRemoteDesktopRuntime } from './core/remoteDesktopRuntimeContext'
import { RemoteDesktopTargetAuthController } from './core/targetAuthController.ts'
import type { AutomationPointerFeed } from './core/automationPointerState.ts'
import { RemoteDesktopRuntimeProvider } from './RemoteDesktopRuntimeProvider'
import { RemoteDesktopConnectionCoordinator } from '#widgets/remote-desktop-workspace'
import { presentationDefaults, type PresentationPreference } from '@termous/remote-protocol/presentation'
import type { SettingsGateway } from '#entities/settings'

const adapterCreate = vi.hoisted(() => vi.fn())
const adapterPrepare = vi.hoisted(() => vi.fn())

vi.mock('./protocols/vnc/noVncAdapter.ts', () => ({
  prepareVncViewerAdapter: adapterPrepare,
  VncViewerAdapter: { create: adapterCreate },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  adapterCreate.mockReset()
  adapterPrepare.mockReset()
  MockWebSocket.instances.length = 0
})

test('向外同步事件流维护的权威会话列表', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const onSessionsChange = vi.fn()

  render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, vi.fn())}
      enabled
      profiles={[]}
      initialSessions={[session]}
      onSessionsChange={onSessionsChange}
    >
      <div />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(onSessionsChange).toHaveBeenCalledWith([session]))
  act(() => MockWebSocket.instances[0].emit({ type: 'removed', session }))
  await waitFor(() => expect(onSessionsChange).toHaveBeenLastCalledWith([]))
})

test('会话就绪状态跟随启用和启动快照，不把初始化空列表当成权威结果', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const api = remoteDesktopGateway(session, vi.fn())
  const snapshots: Array<{ ready: boolean; ids: string[] }> = []
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  const capture = (value: typeof runtime) => {
    runtime = value
    snapshots.push({ ready: value.sessionsReady, ids: value.sessions.map(({ id }) => id) })
  }
  const tree = (enabled: boolean) => <RemoteDesktopRuntimeProvider api={api} enabled={enabled} profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={capture} />
  </RemoteDesktopRuntimeProvider>
  const view = render(tree(false))
  expect(runtime.sessionsReady).toBe(false)
  view.rerender(tree(true))
  await waitFor(() => expect(runtime.sessionsReady).toBe(true))
  expect(runtime.sessions).toEqual([session])
  expect(snapshots).not.toContainEqual({ ready: true, ids: [] })

  act(() => MockWebSocket.instances[0].emit({ type: 'removed', session }))
  expect(runtime.sessionsReady).toBe(true)
  expect(runtime.sessions).toEqual([])
  view.rerender(tree(false))
  expect(runtime.sessionsReady).toBe(false)
})

test('断线后创建其他会话不会从工作区旧快照恢复原会话的指针', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const control = { automation_id: 'grant', source: 'agent' as const, execution_generation: 1, expires_at: '2099-01-01T00:00:00Z' }
  const session = { ...remoteDesktopSession(), automation_pointer_control: control, automation_pointer_revision: 1 }
  adapterCreate.mockResolvedValue(viewerAdapter())
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket', credential_ticket: '', expires_at: '2099-01-01T00:00:00Z', connection_generation: 1, stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.createRemoteDesktopSession = vi.fn(async () => ({ ...remoteDesktopSession(), id: 'other', automation_pointer_control: null, automation_pointer_revision: 0 }))
  const view = render(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
      <SessionMutationHarness />
    </RemoteDesktopRuntimeProvider>,
  )
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledOnce())
  const pointer = (adapterCreate.mock.calls[0][0] as { pointer: AutomationPointerFeed }).pointer
  expect(pointer.control()).toEqual(control)
  act(() => MockWebSocket.instances[0].close())
  expect(pointer.control()).toBeNull()
  await act(async () => fireEvent.click(view.getByTestId('create-session')))
  expect(api.createRemoteDesktopSession).toHaveBeenCalledOnce()
  expect(pointer.control()).toBeNull()
  view.unmount()
})

test('目标握手前失败后同一代际的状态刷新不会重复申请 Ticket', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  let adapterEvents: { onDisconnected: (clean: boolean) => void } | null = null
  const adapter = {
    dispose: vi.fn(),
    setViewportActive: vi.fn(),
    focus: vi.fn(),
    blur: vi.fn(),
  }
  adapterCreate.mockImplementation(async (options: typeof adapterCreate extends never ? never : { events: typeof adapterEvents }) => {
    adapterEvents = options.events
    return adapter
  })
  const api = remoteDesktopGateway(session, ticket)

  render(
    <RemoteDesktopRuntimeProvider
      api={api}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(ticket).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  act(() => adapterEvents?.onDisconnected(false))

  const socket = MockWebSocket.instances[0]
  act(() => socket.emit({
    type: 'upsert',
    session: { ...session, updated_at: '2026-08-23T12:00:01Z' },
  }))
  await act(async () => Promise.resolve())
  expect(ticket).toHaveBeenCalledTimes(1)

  act(() => socket.emit({
    type: 'upsert',
    session: {
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:02Z',
    },
  }))
  await waitFor(() => expect(ticket).toHaveBeenCalledTimes(2))
})

test('协议模块准备完成前不会申请短时 Ticket', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const prepared = deferred<void>()
  const ticket = vi.fn(async () => ({
    ticket: 'ticket-1',
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: 1,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  adapterPrepare.mockReturnValue(prepared.promise)
  adapterCreate.mockResolvedValue(viewerAdapter())

  render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, ticket)}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterPrepare).toHaveBeenCalledTimes(1))
  expect(ticket).not.toHaveBeenCalled()
  prepared.resolve()
  await waitFor(() => expect(ticket).toHaveBeenCalledWith(session.id, 1))
})

test('Viewer 创建失败后立即清理已申请的目标认证票据', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const clear = vi.spyOn(RemoteDesktopTargetAuthController.prototype, 'clear')
  adapterCreate.mockRejectedValue(new Error('viewer create failed'))

  const view = render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, vi.fn(async () => ({
        ticket: 'ticket-1',
        credential_ticket: 'credential-ticket-1',
        expires_at: '2026-08-23T12:00:30Z',
        connection_generation: 1,
        stream_path: '/api/v1/remote-desktop-stream',
      })))}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerAttachHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(view.getByTestId('viewer-error')).toHaveTextContent('attach_failed'))
  expect(clear).toHaveBeenCalledTimes(2)
})

test('Profile 编辑或缺失后既有 Session 仍按固化 Driver 快照重建 Viewer', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const profile = remoteDesktopProfile()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  adapterCreate.mockResolvedValue(viewerAdapter())
  const api = remoteDesktopGateway(session, ticket)
  const view = render(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[profile]} initialSessions={[session]}>
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  view.rerender(
    <RemoteDesktopRuntimeProvider
      api={api}
      enabled
      profiles={[{ ...profile, name: 'Edited profile' }]}
      initialSessions={[session]}
    >
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )
  expect(adapterCreate).toHaveBeenCalledTimes(1)

  view.rerender(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )
  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:02Z',
    },
  }))

  await waitFor(() => expect(ticket).toHaveBeenCalledWith(session.id, 2))
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
})

test('VNC 仅在 password-only 挑战时消费目标认证票据并自动提交', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const adapter = viewerAdapter()
  let requestCredentials: ((types: string[]) => void) | undefined
  adapterCreate.mockImplementation(async (options: {
    events: { onCredentialsRequired: (types: string[]) => void }
  }) => {
    requestCredentials = options.events.onCredentialsRequired
    return adapter
  })
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket-1',
    credential_ticket: 'credential-ticket-1',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: 1,
    stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.consumeRemoteDesktopTargetAuth = vi.fn(async () => ({ password: 'saved-password' }))

  const view = render(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
      <ViewerCredentialHarness />
    </RemoteDesktopRuntimeProvider>,
  )
  await waitFor(() => expect(requestCredentials).toBeTypeOf('function'))
  act(() => requestCredentials?.(['password']))

  await waitFor(() => expect(api.consumeRemoteDesktopTargetAuth).toHaveBeenCalledWith(
    session.id,
    1,
    'credential-ticket-1',
  ))
  await waitFor(() => expect(adapter.sendCredentials).toHaveBeenCalledWith({
    password: 'saved-password',
  }))
  expect(view.getByTestId('viewer-credentials')).toHaveTextContent('connecting:0')
})

test('目标认证读取失败时回退手工认证且不重复消费票据', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const adapter = viewerAdapter()
  let requestCredentials: ((types: string[]) => void) | undefined
  adapterCreate.mockImplementation(async (options: {
    events: { onCredentialsRequired: (types: string[]) => void }
  }) => {
    requestCredentials = options.events.onCredentialsRequired
    return adapter
  })
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket-1',
    credential_ticket: 'credential-ticket-1',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: 1,
    stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.consumeRemoteDesktopTargetAuth = vi.fn(async () => {
    throw new Error('credential unavailable')
  })

  const view = render(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
      <ViewerCredentialHarness />
    </RemoteDesktopRuntimeProvider>,
  )
  await waitFor(() => expect(requestCredentials).toBeTypeOf('function'))
  act(() => requestCredentials?.(['password']))

  await waitFor(() => expect(view.getByTestId('viewer-credentials')).toHaveTextContent(
    'credentials_required:1',
  ))
  act(() => requestCredentials?.(['password']))
  expect(api.consumeRemoteDesktopTargetAuth).toHaveBeenCalledTimes(1)
  expect(adapter.sendCredentials).not.toHaveBeenCalled()
})

test('保存密码被拒绝后重连改用手工认证且不再重复消费保存凭据', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const adapters = [viewerAdapter(), viewerAdapter()]
  const adapterEvents: Array<{
    onConnected: () => void
    onCredentialsRequired: (types: string[]) => void
    onSecurityFailure: (error: { code: 'security_failure' }) => void
  }> = []
  adapterCreate.mockImplementation(async (options: {
    events: {
      onConnected: () => void
      onCredentialsRequired: (types: string[]) => void
      onSecurityFailure: (error: { code: 'security_failure' }) => void
    }
  }) => {
    adapterEvents.push(options.events)
    return adapters[adapterEvents.length - 1]
  })
  const api = remoteDesktopGateway(session, vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: `credential-ticket-${generation}`,
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.consumeRemoteDesktopTargetAuth = vi.fn(async () => ({ password: 'saved-password' }))

  const view = render(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
      <ViewerCredentialHarness />
    </RemoteDesktopRuntimeProvider>,
  )
  await waitFor(() => expect(adapterEvents).toHaveLength(1))
  act(() => adapterEvents[0]?.onCredentialsRequired(['password']))
  await waitFor(() => expect(adapters[0]?.sendCredentials).toHaveBeenCalledWith({
    password: 'saved-password',
  }))

  act(() => adapterEvents[0]?.onSecurityFailure({ code: 'security_failure' }))
  expect(view.getByTestId('viewer-credentials')).toHaveTextContent('security_failed:0')
  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:02Z',
    },
  }))
  await waitFor(() => expect(adapterEvents).toHaveLength(2))

  act(() => adapterEvents[1]?.onCredentialsRequired(['password']))
  await waitFor(() => expect(view.getByTestId('viewer-credentials')).toHaveTextContent(
    'credentials_required:1',
  ))
  expect(api.consumeRemoteDesktopTargetAuth).toHaveBeenCalledTimes(1)
  fireEvent.click(view.getByTestId('submit-manual-credentials'))
  expect(adapters[1]?.sendCredentials).toHaveBeenCalledWith({ password: 'manual-password' })
  act(() => adapterEvents[1]?.onConnected())
  expect(view.getByTestId('viewer-credentials')).toHaveTextContent('connected:0')
})

test('reattach_wait 先于 noVNC 断开回调时仍会重新附加 Viewer', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  const adapterEvents: Array<{
    onConnected: () => void
    onDisconnected: (clean: boolean) => void
  }> = []
  const adapters = [viewerAdapter(), viewerAdapter()]
  adapterCreate.mockImplementation(async (options: { events: typeof adapterEvents[number] }) => {
    adapterEvents.push(options.events)
    return adapters[adapterEvents.length - 1]
  })

  render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, ticket)}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterEvents).toHaveLength(1))
  act(() => adapterEvents[0].onConnected())
  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      status: 'reattach_wait',
      phase: 'waiting_reattach',
      viewer_attached: false,
      updated_at: '2026-08-23T12:00:01Z',
    },
  }))
  await act(async () => Promise.resolve())
  expect(ticket).toHaveBeenCalledTimes(1)

  act(() => adapterEvents[0].onDisconnected(false))

  await waitFor(() => expect(ticket).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
})

test('旧 generation 的 Ticket 迟到失败不会清除新 generation 的附加任务', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const firstTicket = deferred<RemoteDesktopAttachTicket>()
  const secondTicket = deferred<RemoteDesktopAttachTicket>()
  const ticket = vi.fn((_id: string, generation: number) => (
    generation === 1 ? firstTicket.promise : secondTicket.promise
  ))
  adapterCreate.mockResolvedValue(viewerAdapter())

  const view = render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, ticket)}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerAttachHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(ticket).toHaveBeenCalledWith(session.id, 1))
  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:01Z',
    },
  }))
  await waitFor(() => expect(ticket).toHaveBeenCalledWith(session.id, 2))

  await act(async () => {
    firstTicket.reject(new Error('stale ticket failed'))
    await Promise.resolve()
  })
  expect(view.getByTestId('viewer-error')).not.toHaveTextContent('attach_failed')

  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:02Z',
    },
  }))
  await act(async () => Promise.resolve())
  expect(ticket).toHaveBeenCalledTimes(2)

  await act(async () => {
    secondTicket.resolve({
      ticket: 'ticket-2',
      credential_ticket: '',
      expires_at: '2026-08-23T12:00:30Z',
      connection_generation: 2,
      stream_path: '/api/v1/remote-desktop-stream',
    })
    await secondTicket.promise
  })
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
})

test('事件流重连后的 snapshot 会迁移 Viewer generation 并重新附加', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  const firstAdapter = viewerAdapter()
  const secondAdapter = viewerAdapter()
  adapterCreate
    .mockResolvedValueOnce(firstAdapter)
    .mockResolvedValueOnce(secondAdapter)

  render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, ticket)}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  act(() => MockWebSocket.instances[0].emit({
    type: 'snapshot',
    sessions: [{
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:02Z',
    }],
  }))

  await waitFor(() => expect(ticket).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
  expect(firstAdapter.dispose).toHaveBeenCalledTimes(1)
})

test('telemetry 仅更新当前会话 generation 并在重连状态清空', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  adapterCreate.mockResolvedValue(viewerAdapter())
  const view = render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, vi.fn(async () => ({
        ticket: 'ticket-1',
        credential_ticket: '',
        expires_at: '2026-08-23T12:00:30Z',
        connection_generation: 1,
        stream_path: '/api/v1/remote-desktop-stream',
      })))}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerHarness />
      <MetricsHarness sessionId={session.id} />
    </RemoteDesktopRuntimeProvider>,
  )

  const socket = MockWebSocket.instances[0]
  act(() => socket.emit({
    type: 'telemetry',
    session_id: session.id,
    connection_generation: 2,
    ssh_rtt_ms: 99,
    sampled_at: '2026-08-24T08:00:00Z',
  }))
  expect(view.getByTestId('ssh-rtt')).toHaveTextContent('--')

  act(() => socket.emit({
    type: 'telemetry',
    session_id: session.id,
    connection_generation: 1,
    ssh_rtt_ms: 25,
    sampled_at: '2026-08-24T08:00:01Z',
  }))
  expect(view.getByTestId('ssh-rtt')).toHaveTextContent('25')

  act(() => socket.emit({
    type: 'upsert',
    session: {
      ...session,
      status: 'reconnecting',
      phase: 'waiting_retry',
      updated_at: '2026-08-24T08:00:02Z',
    },
  }))
  expect(view.getByTestId('ssh-rtt')).toHaveTextContent('--')
})

test('直连会话拒绝消费 SSH 链路 telemetry', () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const tunneled = remoteDesktopSession()
  const { ssh_profile_id: _sshProfileID, ...sessionBase } = tunneled
  expect(_sshProfileID).toBe('ssh_test')
  const session: RemoteDesktopSession = {
    ...sessionBase,
    route: 'direct',
    vnc: { ...tunneled.vnc, target_host: '192.0.2.10' },
  }
  const view = render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, vi.fn())}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <MetricsHarness sessionId={session.id} />
    </RemoteDesktopRuntimeProvider>,
  )

  act(() => MockWebSocket.instances[0].emit({
    type: 'telemetry',
    session_id: session.id,
    connection_generation: session.connection_generation,
    ssh_rtt_ms: 25,
    sampled_at: '2026-08-24T08:00:01Z',
  }))

  expect(view.getByTestId('ssh-rtt')).toHaveTextContent('--')
})

test('迟到的 GET 不会覆盖事件流已经推进的 Viewer generation', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  let resolveSnapshot!: (sessions: RemoteDesktopSession[]) => void
  const api = remoteDesktopGateway(session, vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.remoteDesktopSessions = vi.fn(() => new Promise<RemoteDesktopSession[]>((resolve) => {
    resolveSnapshot = resolve
  }))
  const adapters = [viewerAdapter(), viewerAdapter()]
  adapterCreate
    .mockResolvedValueOnce(adapters[0])
    .mockResolvedValueOnce(adapters[1])

  const view = render(
    <RemoteDesktopRuntimeProvider
      api={api}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerControlHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:02Z',
    },
  }))
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
  expect(view.getByTestId('session-generation')).toHaveTextContent('2')

  await act(async () => {
    resolveSnapshot([session])
    await Promise.resolve()
  })

  expect(view.getByTestId('session-generation')).toHaveTextContent('2')
  expect(adapters[1].dispose).not.toHaveBeenCalled()
})

test('收回 VNC 的迟到补读不覆盖新远端观看，旧界面也不能再次收回', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const remoteViewer = { attachment_id: 'first-viewer', generation: 1, phase: 'viewing', device_id: 'controller' }
  const session = { ...remoteDesktopSession(), remote_viewer: remoteViewer }
  const snapshot = deferred<RemoteDesktopSession[]>()
  const api = remoteDesktopGateway(session, vi.fn())
  const reclaim = vi.fn(async () => undefined)
  api.execution = { connect: vi.fn(), reclaim }
  api.remoteDesktopSessions = vi.fn()
    .mockResolvedValueOnce([session])
    .mockReturnValueOnce(snapshot.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={(value) => { runtime = value }} />
  </RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(api.remoteDesktopSessions).toHaveBeenCalledTimes(1))

  let receipt!: Promise<void>
  await act(async () => { receipt = runtime.reclaimRemoteViewer!(session) })
  expect(reclaim).toHaveBeenCalledWith(session.id, session.connection_generation, false)
  expect(runtime.pendingRemoteViewerReclaims.get(session.id)?.attachmentId).toBe(remoteViewer.attachment_id)
  expect(api.remoteDesktopSessions).toHaveBeenCalledTimes(2)

  const replacement = { ...session, remote_viewer: { ...remoteViewer, attachment_id: 'next-viewer', generation: 2 } }
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: replacement }))
  await act(async () => {
    snapshot.resolve([{ ...session, remote_viewer: undefined }])
    await receipt
  })
  expect(runtime.sessions).toEqual([replacement])
  expect(runtime.pendingRemoteViewerReclaims.size).toBe(0)
  await expect(runtime.reclaimRemoteViewer!(session)).rejects.toThrow('desktop_generation_stale')
  expect(reclaim).toHaveBeenCalledTimes(1)
})

test('迟到的 GET 不会复活事件流已经删除的会话', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  let resolveSnapshot!: (sessions: RemoteDesktopSession[]) => void
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket-1',
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: 1,
    stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.remoteDesktopSessions = vi.fn(() => new Promise<RemoteDesktopSession[]>((resolve) => {
    resolveSnapshot = resolve
  }))
  const adapter = viewerAdapter()
  adapterCreate.mockResolvedValue(adapter)

  const view = render(
    <RemoteDesktopRuntimeProvider
      api={api}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerControlHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  act(() => MockWebSocket.instances[0].emit({
    type: 'removed',
    session: { id: session.id },
  }))
  await waitFor(() => expect(view.queryByTestId('close-session')).not.toBeInTheDocument())

  await act(async () => {
    resolveSnapshot([session])
    await Promise.resolve()
  })

  expect(view.queryByTestId('close-session')).not.toBeInTheDocument()
  expect(adapter.dispose).toHaveBeenCalledTimes(1)
})

test('创建响应迟于 ready 事件时不会把会话回退到 connecting', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const readySession = remoteDesktopSession()
  const queuedSession: RemoteDesktopSession = {
    ...readySession,
    status: 'connecting',
    phase: 'queued',
    status_message: 'created',
    connection_generation: 0,
    updated_at: '2026-08-23T11:59:59.999999999Z',
  }
  const creation = deferred<RemoteDesktopSession>()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  const api = remoteDesktopGateway(readySession, ticket)
  api.remoteDesktopSessions = vi.fn(async () => [])
  api.createRemoteDesktopSession = vi.fn(() => creation.promise)
  adapterCreate.mockResolvedValue(viewerAdapter())

  const view = render(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[]}>
      <SessionMutationHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  fireEvent.click(view.getByTestId('create-session'))
  await waitFor(() => expect(api.createRemoteDesktopSession).toHaveBeenCalledWith('rdp_test'))
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: readySession }))
  await waitFor(() => expect(view.getByTestId('session-status')).toHaveTextContent('ready:1'))
  await waitFor(() => expect(ticket).toHaveBeenCalledWith(readySession.id, 1))

  await act(async () => {
    creation.resolve(queuedSession)
    await creation.promise
  })

  expect(view.getByTestId('session-status')).toHaveTextContent('ready:1')
  expect(ticket).toHaveBeenCalledTimes(1)
})

test('手工重连响应迟于新代际事件时不会覆盖 ready', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const reconnection = deferred<RemoteDesktopSession>()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  const api = remoteDesktopGateway(session, ticket)
  api.reconnectRemoteDesktopSession = vi.fn(() => reconnection.promise)
  adapterCreate
    .mockResolvedValueOnce(viewerAdapter())
    .mockResolvedValueOnce(viewerAdapter())

  const view = render(
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
      <SessionMutationHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(ticket).toHaveBeenCalledWith(session.id, 1))
  fireEvent.click(view.getByTestId('reconnect-session'))
  await waitFor(() => expect(api.reconnectRemoteDesktopSession).toHaveBeenCalledWith(session.id, 1))

  const readyGeneration2: RemoteDesktopSession = {
    ...session,
    connection_generation: 2,
    updated_at: '2026-08-23T12:00:02Z',
  }
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: readyGeneration2 }))
  await waitFor(() => expect(view.getByTestId('session-status')).toHaveTextContent('ready:2'))
  await waitFor(() => expect(ticket).toHaveBeenCalledWith(session.id, 2))

  await act(async () => {
    reconnection.resolve({
      ...session,
      status: 'reconnecting',
      phase: 'dialing_ssh',
      status_message: 'reconnecting',
      updated_at: '2026-08-23T12:00:01Z',
    })
    await reconnection.promise
  })

  expect(view.getByTestId('session-status')).toHaveTextContent('ready:2')
})

test('会话进入最终失败时释放 Viewer 并阻断同 generation 迟到附加', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  const adapter = viewerAdapter()
  adapterCreate.mockResolvedValue(adapter)

  render(
    <RemoteDesktopRuntimeProvider
      api={remoteDesktopGateway(session, ticket)}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      status: 'failed',
      phase: 'failed',
      updated_at: '2026-08-23T12:00:03Z',
    },
  }))
  await waitFor(() => expect(adapter.dispose).toHaveBeenCalledTimes(1))

  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: { ...session, updated_at: '2026-08-23T12:00:04Z' },
  }))
  await act(async () => Promise.resolve())
  expect(ticket).toHaveBeenCalledTimes(1)
})

test('同一会话手工重连时保留已确认的完全相同服务器指纹', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`,
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: generation,
    stream_path: '/api/v1/remote-desktop-stream',
  }))
  const adapters = [viewerAdapter(), viewerAdapter()]
  const adapterEvents: Array<{
    onServerVerification: (value: { type: string; fingerprint: string }) => void
  }> = []
  adapterCreate.mockImplementation(async (options: { events: typeof adapterEvents[number] }) => {
    adapterEvents.push(options.events)
    return adapters[adapterEvents.length - 1]
  })
  const api = remoteDesktopGateway(session, ticket)
  api.reconnectRemoteDesktopSession = vi.fn(async () => ({
    ...session,
    status: 'reconnecting' as const,
    phase: 'dialing_ssh' as const,
    status_message: 'reconnecting',
  }))

  const view = render(
    <RemoteDesktopRuntimeProvider
      api={api}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerControlHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterEvents).toHaveLength(1))
  act(() => adapterEvents[0].onServerVerification({ type: 'RSA', fingerprint: 'SHA256:same' }))
  fireEvent.click(view.getByTestId('approve-server'))
  expect(adapters[0].approveServer).toHaveBeenCalledTimes(1)

  fireEvent.click(view.getByTestId('reconnect-session'))
  await waitFor(() => expect(api.reconnectRemoteDesktopSession).toHaveBeenCalledTimes(1))
  act(() => MockWebSocket.instances[0].emit({
    type: 'upsert',
    session: {
      ...session,
      connection_generation: 2,
      updated_at: '2026-08-23T12:00:05Z',
    },
  }))
  await waitFor(() => expect(adapterEvents).toHaveLength(2))

  await waitFor(() => {
    act(() => adapterEvents[1].onServerVerification({ type: 'RSA', fingerprint: 'SHA256:same' }))
    expect(adapters[1].approveServer).toHaveBeenCalledTimes(1)
  })
})

test('关闭请求失败时保留现有 Viewer 和会话', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const adapter = viewerAdapter()
  adapterCreate.mockResolvedValue(adapter)
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket-1',
    credential_ticket: '',
    expires_at: '2026-08-23T12:00:30Z',
    connection_generation: 1,
    stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.deleteRemoteDesktopSession = vi.fn(async () => {
    throw new Error('delete failed')
  })

  const view = render(
    <RemoteDesktopRuntimeProvider
      api={api}
      enabled
      profiles={[]}
      initialSessions={[session]}
    >
      <ViewerControlHarness />
    </RemoteDesktopRuntimeProvider>,
  )

  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  fireEvent.click(view.getByTestId('close-session'))
  await waitFor(() => expect(api.deleteRemoteDesktopSession).toHaveBeenCalledWith(session.id))

  expect(adapter.dispose).not.toHaveBeenCalled()
  expect(view.getByTestId('close-session')).toBeInTheDocument()
})

test('RDP 拒绝证书后，迟到快照和关闭事件不会恢复验证弹窗，新代次仍可验证', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = rdpSecuritySession()
  const deletion = deferred<void>()
  const api = remoteDesktopGateway(session, vi.fn())
  api.deleteRemoteDesktopSession = vi.fn(() => deletion.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.verification?.fingerprint).toBe('test-fingerprint'))
  let rejection!: Promise<void>
  act(() => { rejection = runtime.rejectServer(session.id) })
  expect(runtime.viewerStates[session.id].verification).toBeNull()
  for (const status of ['waiting_host_trust', 'stopping', 'failed'] as const) {
    act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: { ...session, status, phase: status, updated_at: `2026-08-23T12:00:0${status === 'waiting_host_trust' ? 1 : status === 'stopping' ? 2 : 3}Z` } }))
    expect(runtime.sessions[0].status).toBe(status)
    expect(runtime.viewerStates[session.id].verification).toBeNull()
  }
  act(() => MockWebSocket.instances[0].emit({ type: 'snapshot', sessions: [session] }))
  expect(runtime.viewerStates[session.id].verification).toBeNull()
  await act(async () => { deletion.resolve(); await rejection })
  expect(runtime.sessions).toHaveLength(0)
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: { ...session, connection_generation: 2, updated_at: '2026-08-23T12:00:04Z' } }))
  await waitFor(() => expect(runtime.viewerStates[session.id]?.verification?.fingerprint).toBe('test-fingerprint'))
  expect(runtime.sessions[0].connection_generation).toBe(2)
  expect(api.deleteRemoteDesktopSession).toHaveBeenCalledTimes(1)
})

test('旧 RDP 证书确认的迟到响应不能清除新挑战', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session: RemoteDesktopSession = {
    ...rdpSecuritySession(),
    certificate: { challenge_id: 'challenge-one', server_name: '192.0.2.22', fingerprint: 'first-fingerprint', subject: 'CN=test' },
  }
  const approval = deferred<void>()
  const api = remoteDesktopGateway(session, vi.fn())
  api.resolveRemoteDesktopCertificate = vi.fn(() => approval.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.verification?.fingerprint).toBe('first-fingerprint'))
  let response!: void | Promise<void>
  act(() => { response = runtime.approveServer(session.id) })
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: {
    ...session, updated_at: '2026-08-23T12:00:01Z',
    certificate: { ...session.certificate!, challenge_id: 'challenge-two', fingerprint: 'second-fingerprint' },
  } }))
  expect(runtime.viewerStates[session.id].verification?.fingerprint).toBe('second-fingerprint')
  await act(async () => { approval.resolve(); await response })
  expect(runtime.viewerStates[session.id].verification?.fingerprint).toBe('second-fingerprint')
})

test.each(['failed', 'stopping', 'credentials', 'removed'] as const)('证书确认迟到返回不覆盖后续 %s 状态', async (next) => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = rdpSecuritySession()
  const approval = deferred<void>()
  const api = remoteDesktopGateway(session, vi.fn())
  api.resolveRemoteDesktopCertificate = vi.fn(() => approval.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.connection).toBe('verifying_server'))
  let response!: void | Promise<void>
  act(() => { response = runtime.approveServer(session.id) })
  act(() => MockWebSocket.instances[0].emit(next === 'removed'
    ? { type: 'removed', session: { id: session.id } }
    : { type: 'upsert', session: {
      ...session, certificate: undefined, credentials_required: next === 'credentials',
      status: next === 'credentials' ? 'connecting' : next,
      phase: next === 'credentials' ? 'resolving_auth' : next,
      updated_at: '2026-08-23T12:00:01Z',
    } }))
  const expected = next === 'removed' ? undefined : next === 'credentials' ? 'credentials_required' : 'disconnected'
  expect(runtime.viewerStates[session.id]?.connection).toBe(expected)
  await act(async () => { approval.resolve(); await response })
  expect(runtime.viewerStates[session.id]?.connection).toBe(expected)
})

test.each(['challenge', 'generation'] as const)('已确认挑战抑制重复快照，但 %s 变化仍需确认', async (next) => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = rdpSecuritySession()
  const api = remoteDesktopGateway(session, vi.fn())
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.connection).toBe('verifying_server'))
  await act(async () => { await runtime.approveServer(session.id) })
  expect(runtime.viewerStates[session.id].verification).toBeNull()
  act(() => MockWebSocket.instances[0].emit({ type: 'snapshot', sessions: [session] }))
  expect(runtime.viewerStates[session.id].verification).toBeNull()
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: {
    ...session, connection_generation: next === 'generation' ? 2 : 1,
    certificate: { ...session.certificate!, challenge_id: next === 'challenge' ? 'next-challenge' : session.certificate!.challenge_id },
    updated_at: '2026-08-23T12:00:01Z',
  } }))
  expect(runtime.viewerStates[session.id].connection).toBe('verifying_server')
})

test('RDP 确认失败后保留挑战并允许重试，失败不会被视为已确认', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = rdpSecuritySession()
  const api = remoteDesktopGateway(session, vi.fn())
  api.resolveRemoteDesktopCertificate = vi.fn().mockRejectedValueOnce(new Error('synthetic approval failure')).mockResolvedValueOnce(undefined)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.connection).toBe('verifying_server'))
  await act(async () => { await expect(runtime.approveServer(session.id)).rejects.toThrow('synthetic approval failure') })
  act(() => MockWebSocket.instances[0].emit({ type: 'snapshot', sessions: [session] }))
  expect(runtime.viewerStates[session.id].connection).toBe('verifying_server')
  await act(async () => { await runtime.approveServer(session.id) })
  expect(runtime.viewerStates[session.id].verification).toBeNull()
  expect(api.resolveRemoteDesktopCertificate).toHaveBeenCalledTimes(2)
})

test('拒绝时关闭失败仍阻止旧挑战，可重新关闭会话', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = rdpSecuritySession()
  const api = remoteDesktopGateway(session, vi.fn())
  api.deleteRemoteDesktopSession = vi.fn().mockRejectedValueOnce(new Error('synthetic close failure')).mockResolvedValueOnce(undefined)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.connection).toBe('verifying_server'))
  await act(async () => { await expect(runtime.rejectServer(session.id)).rejects.toThrow('synthetic close failure') })
  act(() => MockWebSocket.instances[0].emit({ type: 'snapshot', sessions: [session] }))
  expect(runtime.viewerStates[session.id].verification).toBeNull()
  expect(runtime.viewerStates[session.id].connection).toBe('security_failed')
  await act(async () => { await runtime.closeSession(session.id) })
  expect(runtime.sessions).toHaveLength(0)
})

test('拒绝请求的迟到响应不移除新代次会话', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = rdpSecuritySession()
  const deletion = deferred<void>()
  const api = remoteDesktopGateway(session, vi.fn())
  api.deleteRemoteDesktopSession = vi.fn(() => deletion.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.connection).toBe('verifying_server'))
  let response!: Promise<void>
  act(() => { response = runtime.rejectServer(session.id) })
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: { ...session, connection_generation: 2 } }))
  expect(runtime.sessions[0].connection_generation).toBe(2)
  await act(async () => { deletion.resolve(); await response })
  expect(runtime.sessions[0].connection_generation).toBe(2)
  expect(runtime.viewerStates[session.id].connection).toBe('verifying_server')
})

test('事件流收到后台证书挑战时无需观看页面即可确认，不创建观看 Ticket', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = rdpSecuritySession()
  const api = remoteDesktopGateway(session, vi.fn())
  api.remoteDesktopSessions = vi.fn(async () => [])
  render(<ConfigProvider theme={{ token: { motion: false } }}><AntdApp>
    <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[]}>
      <RemoteDesktopConnectionCoordinator />
    </RemoteDesktopRuntimeProvider>
  </AntdApp></ConfigProvider>)
  await waitFor(() => expect(api.remoteDesktopSessions).toHaveBeenCalled())
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session }))
  const dialog = await screen.findByRole('dialog')
  expect(dialog).toHaveTextContent('test-fingerprint')
  expect(api.resolveRemoteDesktopCertificate).not.toHaveBeenCalled()
  fireEvent.click(dialog.querySelector<HTMLButtonElement>('.ant-btn-primary')!)
  await waitFor(() => expect(api.resolveRemoteDesktopCertificate).toHaveBeenCalledExactlyOnceWith(session.id, session.connection_generation, 'challenge-one', true, false))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  act(() => MockWebSocket.instances[0].emit({ type: 'snapshot', sessions: [session] }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(api.createRemoteDesktopAttachTicket).not.toHaveBeenCalled()
})

test.each(['generation', 'certificate', 'failed', 'stopping', 'removed'] as const)('凭据迟到响应不覆盖 %s 生命周期', async (next) => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session: RemoteDesktopSession = { ...rdpSecuritySession(), status: 'connecting', phase: 'resolving_auth', certificate: undefined, credentials_required: true }
  const submission = deferred<void>()
  const api = remoteDesktopGateway(session, vi.fn())
  api.supplyRemoteDesktopCredentials = vi.fn(() => submission.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  function Capture() { runtime = useRemoteDesktopRuntime(); return null }
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}><Capture /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id]?.connection).toBe('credentials_required'))
  let response!: void | Promise<void>
  act(() => { response = runtime.submitCredentials(session.id, { password: 'synthetic-password' }) })
  act(() => MockWebSocket.instances[0].emit(next === 'removed'
    ? { type: 'removed', session: { id: session.id } }
    : { type: 'upsert', session: {
      ...(next === 'certificate' ? rdpSecuritySession() : session),
      status: next === 'failed' || next === 'stopping' ? next : next === 'certificate' ? 'waiting_host_trust' : 'connecting',
      connection_generation: next === 'generation' ? 2 : 1,
      updated_at: '2026-08-23T12:00:01Z',
    } }))
  const state = runtime.viewerStates[session.id]
  await act(async () => { submission.resolve(); await response })
  expect(runtime.viewerStates[session.id]).toEqual(state)
  expect(api.supplyRemoteDesktopCredentials).toHaveBeenCalledExactlyOnceWith(session.id, 1, 'synthetic-password')
})

function rdpSecuritySession(): RemoteDesktopSession {
  return {
    ...remoteDesktopSession(), protocol: 'rdp', status: 'waiting_host_trust', phase: 'waiting_host_trust',
    rdp: { target_host: '192.0.2.22', port: 3389, server_name: '192.0.2.22', username: 'test-user', domain: '', width: 1920, height: 1080, audio: true, default_view_only: false, default_display_mode: 'fit' },
    certificate: { challenge_id: 'challenge-one', server_name: '192.0.2.22', fingerprint: 'test-fingerprint', subject: 'CN=test' },
  }
}

test('复制桌面的在途状态跨页面保留，同一会话的复制和重连不会并发请求', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const creation = deferred<RemoteDesktopSession>()
  const api = remoteDesktopGateway(session, vi.fn())
  api.createRemoteDesktopSession = vi.fn(() => creation.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  const capture = (value: typeof runtime) => { runtime = value }
  const tree = (visible: boolean) => <RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    {visible && <SessionActionProbe onRuntime={capture} />}
  </RemoteDesktopRuntimeProvider>
  const view = render(tree(true))
  await waitFor(() => expect(runtime.sessions).toHaveLength(1))
  let request!: ReturnType<typeof runtime.duplicateSession>
  act(() => { request = runtime.duplicateSession(session.id) })
  expect(runtime.pendingSessionActionIds.has(session.id)).toBe(true)
  view.rerender(tree(false))
  view.rerender(tree(true))
  expect(runtime.pendingSessionActionIds.has(session.id)).toBe(true)
  await act(async () => {
    expect(await runtime.duplicateSession(session.id)).toBeNull()
    await runtime.reconnectSession(session.id)
  })
  expect(api.createRemoteDesktopSession).toHaveBeenCalledExactlyOnceWith(session.profile_id)
  expect(api.reconnectRemoteDesktopSession).not.toHaveBeenCalled()
  await act(async () => { creation.resolve({ ...session, id: 'copy' }); await request })
  expect(runtime.pendingSessionActionIds.size).toBe(0)
  expect(runtime.sessions.map((item) => item.id)).toContain('copy')
})

test.each(['rdp', 'hosted', 'stopping', 'missing-profile'])('桌面复制拒绝不适用的会话类型：%s', async (kind) => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = { ...remoteDesktopSession(),
    ...(kind === 'rdp' ? { protocol: 'rdp' as const } : {}),
    ...(kind === 'hosted' ? { automation_host_id: 'host' } : {}),
    ...(kind === 'stopping' ? { status: 'stopping' as const } : {}),
    ...(kind === 'missing-profile' ? { profile_id: '' } : {}),
  }
  const api = remoteDesktopGateway(session, vi.fn())
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={(value) => { runtime = value }} />
  </RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.sessions).toHaveLength(1))
  expect(await runtime.duplicateSession(session.id)).toBeNull()
  expect(api.createRemoteDesktopSession).not.toHaveBeenCalled()
})

test('桌面复制失败释放在途状态，重连期间关闭后迟到响应不能恢复会话', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const reconnection = deferred<RemoteDesktopSession>()
  const api = remoteDesktopGateway(session, vi.fn())
  api.createRemoteDesktopSession = vi.fn().mockRejectedValue(new Error('creation failed'))
  api.reconnectRemoteDesktopSession = vi.fn(() => reconnection.promise)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={(value) => { runtime = value }} />
  </RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.sessions).toHaveLength(1))
  await act(async () => { await expect(runtime.duplicateSession(session.id)).rejects.toThrow('creation failed') })
  expect(runtime.pendingSessionActionIds.size).toBe(0)
  let request!: Promise<void>
  act(() => { request = runtime.reconnectSession(session.id) })
  expect(runtime.pendingSessionActionIds.has(session.id)).toBe(true)
  await act(async () => { await runtime.closeSession(session.id) })
  expect(runtime.sessions).toHaveLength(0)
  await act(async () => { reconnection.resolve({ ...session, connection_generation: 2 }); await request })
  expect(runtime.sessions).toHaveLength(0)
  expect(runtime.pendingSessionActionIds.size).toBe(0)
})

test.each(['unchanged', 'advanced', 'removed'] as const)('重连失败恢复仍有效的 Viewer，且不覆盖 %s 生命周期', async (next) => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const reconnection = deferred<RemoteDesktopSession>()
  const ticket = vi.fn(async (_id: string, generation: number) => ({
    ticket: `ticket-${generation}`, credential_ticket: '', expires_at: '2099-01-01T00:00:00Z',
    connection_generation: generation, stream_path: '/api/v1/remote-desktop-stream',
  }))
  const api = remoteDesktopGateway(session, ticket)
  api.reconnectRemoteDesktopSession = vi.fn(() => reconnection.promise)
  const original = viewerAdapter()
  const replacement = viewerAdapter()
  adapterCreate.mockResolvedValueOnce(original).mockResolvedValue(replacement)
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={(value) => { runtime = value }} />
    <ViewerHarness />
  </RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledOnce())
  let request!: Promise<void>
  act(() => { request = runtime.reconnectSession(session.id) })
  expect(original.dispose).toHaveBeenCalledOnce()
  if (next === 'advanced') {
    act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: { ...session, connection_generation: 2 } }))
    await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
  } else if (next === 'removed') {
    act(() => MockWebSocket.instances[0].emit({ type: 'removed', session }))
  }
  await act(async () => {
    reconnection.reject(new Error('reconnect failed'))
    await expect(request).rejects.toThrow('reconnect failed')
  })
  expect(runtime.pendingSessionActionIds.size).toBe(0)
  if (next === 'removed') {
    expect(runtime.sessions).toEqual([])
    expect(runtime.viewerStates[session.id]).toBeUndefined()
    expect(adapterCreate).toHaveBeenCalledOnce()
  } else {
    await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
    expect(ticket).toHaveBeenLastCalledWith(session.id, next === 'advanced' ? 2 : 1)
    expect(replacement.dispose).not.toHaveBeenCalled()
    expect(runtime.viewerStates[session.id].errorCode).toBe('')
  }
})

test('重连失败后恢复同代次 Viewer，旧附加任务的迟到成功不能覆盖新查看器', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const pendingViewer = deferred<ReturnType<typeof viewerAdapter>>()
  const replacement = viewerAdapter()
  adapterCreate.mockReturnValueOnce(pendingViewer.promise).mockResolvedValue(replacement)
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket', credential_ticket: 'replacement-credential', expires_at: '2099-01-01T00:00:00Z',
    connection_generation: 1, stream_path: '/api/v1/remote-desktop-stream',
  })))
  api.reconnectRemoteDesktopSession = vi.fn().mockRejectedValue(new Error('reconnect failed'))
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={(value) => { runtime = value }} />
    <ViewerHarness />
  </RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledOnce())
  await act(async () => { await expect(runtime.reconnectSession(session.id)).rejects.toThrow('reconnect failed') })
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
  const late = viewerAdapter()
  await act(async () => { pendingViewer.resolve(late) })
  expect(late.dispose).toHaveBeenCalledOnce()
  expect(replacement.dispose).not.toHaveBeenCalled()
  act(() => runtime.sendCtrlAltDel(session.id))
  expect(replacement.sendCtrlAltDel).toHaveBeenCalledOnce()
  expect(late.sendCtrlAltDel).not.toHaveBeenCalled()
  const events = (adapterCreate.mock.calls[1][0] as { events: { onCredentialsRequired: (fields: string[]) => void } }).events
  act(() => events.onCredentialsRequired(['password']))
  await waitFor(() => expect(api.consumeRemoteDesktopTargetAuth).toHaveBeenCalledWith(session.id, 1, 'replacement-credential'))
})

function SessionActionProbe({ onRuntime }: { onRuntime: (value: ReturnType<typeof useRemoteDesktopRuntime>) => void }) {
  const runtime = useRemoteDesktopRuntime()
  useLayoutEffect(() => { onRuntime(runtime) }, [runtime, onRuntime])
  return null
}

test('关闭观看窗口不清除会话覆盖，设置网关默认只读取一次', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  adapterCreate.mockImplementation(async () => viewerAdapter())
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket', credential_ticket: '', expires_at: '2099-01-01T00:00:00Z', connection_generation: 1, stream_path: '/api/v1/remote-desktop-stream',
  })))
  const readModule = vi.fn<SettingsGateway['readModule']>(async () => ({ id: 'desktop_presentation', schema_version: 1, revision: 1, value: { ...presentationDefaults('economy') }, state: { status: 'saved' } }))
  const settings: SettingsGateway = { getModule: () => undefined, readModule, updateModule: vi.fn(), subscribeSettings: () => () => {} }
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  const tree = (visible: boolean) => <RemoteDesktopRuntimeProvider api={api} settingsGateway={settings} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={value => { runtime = value }} />{visible && <ViewerHarness />}
  </RemoteDesktopRuntimeProvider>
  const view = render(tree(true))
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  const first = (adapterCreate.mock.calls[0][0] as { presentation: PresentationPreference }).presentation
  expect(first.defaults?.rfb.quality).toBe(3)
  first.settings = { kind: 'rfb', quality: 5, compression: 4 }
  act(() => runtime.closeViewer(session.id))
  view.rerender(tree(false))
  act(() => runtime.selectSession(session.id))
  view.rerender(tree(true))
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(2))
  expect((adapterCreate.mock.calls[1][0] as { presentation: PresentationPreference }).presentation).toBe(first)
  expect(readModule).toHaveBeenCalledTimes(1)
})

test.each([false, true])('播放器附着期间应用最新显示与输入选择，不重复请求原有控制权（变更输入：%s）', async changeInput => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const pending = deferred<ReturnType<typeof viewerAdapter>>()
  adapterCreate.mockReturnValueOnce(pending.promise)
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket', credential_ticket: '', expires_at: '2099-01-01T00:00:00Z', connection_generation: 1, stream_path: '/api/v1/remote-desktop-stream',
  })))
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={value => { runtime = value }} /><ViewerHarness />
  </RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledOnce())
  act(() => { runtime.setDisplayMode(session.id, 'actual'); runtime.setFollowWindow(session.id, true); if (changeInput) runtime.setViewOnly(session.id, true) })
  const viewer = viewerAdapter()
  await act(async () => pending.resolve(viewer))
  expect(viewer.setViewportActive).toHaveBeenLastCalledWith(true, 'actual')
  expect(viewer.setFollowWindow).toHaveBeenLastCalledWith(true)
  if (changeInput) expect(viewer.setViewOnly).toHaveBeenCalledExactlyOnceWith(true)
  else expect(viewer.setViewOnly).not.toHaveBeenCalled()
})

test('附着完成后的显示初始化失败释放播放器，并阻止旧实例继续接收操作', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const viewer = viewerAdapter()
  viewer.setViewportActive.mockImplementation(() => { throw new Error('fixture layout') })
  adapterCreate.mockResolvedValueOnce(viewer)
  const api = remoteDesktopGateway(session, vi.fn(async () => ({
    ticket: 'ticket', credential_ticket: '', expires_at: '2099-01-01T00:00:00Z', connection_generation: 1, stream_path: '/api/v1/remote-desktop-stream',
  })))
  let runtime!: ReturnType<typeof useRemoteDesktopRuntime>
  render(<RemoteDesktopRuntimeProvider api={api} enabled profiles={[]} initialSessions={[session]}>
    <SessionActionProbe onRuntime={value => { runtime = value }} /><ViewerHarness />
  </RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(runtime.viewerStates[session.id].errorCode).toBe('attach_failed'))
  expect(viewer.dispose).toHaveBeenCalledTimes(1)
  act(() => runtime.sendCtrlAltDel(session.id))
  expect(viewer.sendCtrlAltDel).not.toHaveBeenCalled()
})

function ViewerHarness() {
  const runtime = useRemoteDesktopRuntime()
  const session = runtime.sessions[0]
  return session ? <RemoteDesktopViewport sessionId={session.id} /> : null
}

function MetricsHarness({ sessionId }: { sessionId: string }) {
  const metrics = useRemoteDesktopConnectionMetrics(sessionId)
  return <output data-testid="ssh-rtt">{metrics.sshRttMs ?? '--'}</output>
}

function ViewerControlHarness() {
  const runtime = useRemoteDesktopRuntime()
  const session = runtime.sessions[0]
  if (!session) return null
  return (
    <>
      <RemoteDesktopViewport sessionId={session.id} />
      <button data-testid="approve-server" type="button" onClick={() => runtime.approveServer(session.id)} />
      <button data-testid="reconnect-session" type="button" onClick={() => void runtime.reconnectSession(session.id)} />
      <button data-testid="close-session" type="button" onClick={() => void runtime.closeSession(session.id).catch(() => undefined)} />
      <output data-testid="session-generation">{session.connection_generation}</output>
    </>
  )
}

function ViewerAttachHarness() {
  const runtime = useRemoteDesktopRuntime()
  const session = runtime.sessions[0]
  if (!session) return null
  return (
    <>
      <RemoteDesktopViewport sessionId={session.id} />
      <output data-testid="viewer-error">{runtime.viewerStates[session.id]?.errorCode ?? ''}</output>
    </>
  )
}

function ViewerCredentialHarness() {
  const runtime = useRemoteDesktopRuntime()
  const session = runtime.sessions[0]
  if (!session) return null
  const state = runtime.viewerStates[session.id]
  return (
    <>
      <RemoteDesktopViewport sessionId={session.id} />
      <output data-testid="viewer-credentials">
        {state ? `${state.connection}:${state.credentialFields.length}` : 'missing'}
      </output>
      <button
        data-testid="submit-manual-credentials"
        type="button"
        onClick={() => runtime.submitCredentials(session.id, { password: 'manual-password' })}
      />
    </>
  )
}

function SessionMutationHarness() {
  const runtime = useRemoteDesktopRuntime()
  const session = runtime.sessions[0]
  return (
    <>
      <button data-testid="create-session" type="button" onClick={() => void runtime.createSession('rdp_test')} />
      {session ? <RemoteDesktopViewport sessionId={session.id} /> : null}
      {session ? (
        <button data-testid="reconnect-session" type="button" onClick={() => void runtime.reconnectSession(session.id)} />
      ) : null}
      <output data-testid="session-status">
        {session ? `${session.status}:${session.connection_generation}` : 'none'}
      </output>
    </>
  )
}

test('托管 VNC 期间不竞争挂接，结束后仅恢复已有观看入口', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const original = viewerAdapter()
  adapterCreate.mockResolvedValueOnce(original).mockResolvedValue(viewerAdapter())
  const ticket = vi.fn(async () => ({ ticket: 'ticket', credential_ticket: '', expires_at: '2026-08-23T12:00:30Z', connection_generation: 1, stream_path: '/api/v1/remote-desktop-stream' }))
  render(<RemoteDesktopRuntimeProvider api={remoteDesktopGateway(session, ticket)} enabled profiles={[]} initialSessions={[session]}><ViewerHarness /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  const socket = MockWebSocket.instances[0]
  act(() => socket.emit({ type: 'upsert', session: { ...session, automation_host_id: 'host', status: 'streaming' } }))
  await waitFor(() => expect(original.dispose).toHaveBeenCalledOnce())
  expect(ticket).toHaveBeenCalledTimes(1)
  act(() => socket.emit({ type: 'upsert', session: { ...session, status: 'reattach_wait' } }))
  await waitFor(() => expect(ticket).toHaveBeenCalledTimes(2))
})

test('VNC 托管预留使迟到创建结果失效，不能覆盖新执行端', async () => {
  vi.stubGlobal('WebSocket', MockWebSocket)
  const session = remoteDesktopSession()
  const pending = deferred<ReturnType<typeof viewerAdapter>>()
  adapterCreate.mockReturnValue(pending.promise)
  const ticket = vi.fn(async () => ({ ticket: 'ticket', credential_ticket: '', expires_at: '2026-08-23T12:00:30Z', connection_generation: 1, stream_path: '/api/v1/remote-desktop-stream' }))
  render(<RemoteDesktopRuntimeProvider api={remoteDesktopGateway(session, ticket)} enabled profiles={[]} initialSessions={[session]}><ViewerHarness /></RemoteDesktopRuntimeProvider>)
  await waitFor(() => expect(adapterCreate).toHaveBeenCalledTimes(1))
  act(() => MockWebSocket.instances[0].emit({ type: 'upsert', session: { ...session, automation_host_id: 'host' } }))
  const late = viewerAdapter()
  await act(async () => pending.resolve(late))
  await waitFor(() => expect(late.dispose).toHaveBeenCalledOnce())
  expect(ticket).toHaveBeenCalledTimes(1)
})

function remoteDesktopGateway(
  session: RemoteDesktopSession,
  createRemoteDesktopAttachTicket: RemoteDesktopGateway['createRemoteDesktopAttachTicket'],
): RemoteDesktopGateway {
  return {
    remoteDesktopProfiles: vi.fn(async () => []),
    resolveRemoteDesktopCertificate: vi.fn(async () => undefined),
    takeRemoteDesktopControl: vi.fn(async () => undefined),
    supplyRemoteDesktopCredentials: vi.fn(async () => undefined),
    createRemoteDesktopProfile: vi.fn(),
    updateRemoteDesktopProfile: vi.fn(),
    deleteRemoteDesktopProfile: vi.fn(),
    saveRemoteDesktopTargetAuth: vi.fn(),
    deleteRemoteDesktopTargetAuth: vi.fn(),
    remoteDesktopSessions: vi.fn(async () => [session]),
    createRemoteDesktopSession: vi.fn(),
    deleteRemoteDesktopSession: vi.fn(async () => undefined),
    reconnectRemoteDesktopSession: vi.fn(),
    createRemoteDesktopAttachTicket,
    consumeRemoteDesktopTargetAuth: vi.fn(async () => ({ password: '' })),
    remoteDesktopSessionEventsUrl: () => 'ws://127.0.0.1:1729/api/v1/remote-desktop-sessions/events',
    remoteDesktopStreamUrl: (value) => `ws://127.0.0.1:1729${value.stream_path}?ticket=${value.ticket}`,
  }
}

function remoteDesktopSession(): RemoteDesktopSession {
  return {
    id: 'rds_test',
    profile_id: 'rdp_test',
    profile_name: 'Test desktop',
    host_id: 'hst_test',
    host_name: 'Test host',
    ssh_profile_id: 'ssh_test',
    route: 'ssh_tunnel',
    route_config_version: 1,
    protocol: 'vnc',
    protocol_config_version: 1,
    vnc: {
      target_host: '127.0.0.1',
      port: 5900,
      shared: true,
      default_view_only: false,
      default_display_mode: 'fit',
    },
    status: 'ready',
    phase: 'ready',
    status_message: 'ready',
    connection_generation: 1,
    viewer_attached: false,
    reconnect_attempt: 0,
    reconnect_max_attempts: 3,
    created_at: '2026-08-23T12:00:00Z',
    updated_at: '2026-08-23T12:00:00Z',
  }
}

function remoteDesktopProfile(): RemoteDesktopAccessProfile {
  return {
    id: 'rdp_test',
    host_id: 'hst_test',
    name: 'Test desktop',
    description: '',
    route: 'ssh_tunnel',
    route_config_version: 1,
    ssh_profile_id: 'ssh_test',
    protocol: 'vnc',
    protocol_config_version: 1,
    vnc: {
      target_host: '127.0.0.1',
      port: 5900,
      shared: true,
      default_view_only: false,
      default_display_mode: 'fit',
    },
    is_default: true,
    sort_order: 0,
    target_auth: null,
    created_at: '2026-08-23T12:00:00Z',
    updated_at: '2026-08-23T12:00:00Z',
  }
}

function viewerAdapter() {
  return {
    dispose: vi.fn(),
    setDisplayMode: vi.fn(),
    setFollowWindow: vi.fn(),
    setViewOnly: vi.fn(),
    setViewportActive: vi.fn(),
    approveServer: vi.fn(),
    focus: vi.fn(),
    blur: vi.fn(),
    sendCredentials: vi.fn(),
    sendCtrlAltDel: vi.fn(),
    sendClipboard: vi.fn(),
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

class MockWebSocket {
  static instances: MockWebSocket[] = []

  onopen: (() => void) | null = null
  onmessage: ((event: MessageEvent<string>) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null

  constructor(readonly url: string) {
    MockWebSocket.instances.push(this)
  }

  close() {
    this.onclose?.()
  }

  emit(value: unknown) {
    this.onmessage?.({ data: JSON.stringify(value) } as MessageEvent<string>)
  }
}
