import { useDesktopPresentationDefaults, type SettingsGateway } from '#entities/settings'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import type {
  RemoteDesktopAccessProfile,
  RemoteDesktopSession,
  RemoteDesktopTelemetryEvent,
} from '#entities/remote-desktop'
import type { RemoteDesktopGateway } from '../api/remoteDesktopGateway.ts'
import { shouldAcceptSessionSnapshot } from '../model/sessionSnapshot.ts'
import {
  RemoteDesktopConnectionMetricsContext,
  RemoteDesktopConnectionMetricsStore,
} from './core/connectionMetricsStore.tsx'
import {
  RemoteDesktopRuntimeContext,
  type RemoteViewerReclaim,
} from './core/remoteDesktopRuntimeContext.ts'
import { useRemoteDesktopSessionFeed } from './core/useRemoteDesktopSessionFeed.ts'
import type {
  RemoteDesktopCredentials,
  RemoteDesktopViewerState,
} from './core/viewerContracts.ts'
import { RemoteDesktopViewerLifecycle } from './core/viewerLifecycle.ts'
import { AutomationPointerStore } from './core/automationPointerState.ts'
import type { DesktopScaleMode } from './core/desktopResolution.ts'
import type { DesktopPointerEvent } from '#common/contracts'
import { resolveRemoteDesktopSessionDrivers } from './core/sessionDriverResolver.ts'
import {
  remoteDesktopProtocolRegistry,
  remoteDesktopRouteRegistry,
} from './registry.ts'
import styles from './RemoteDesktopRuntimeProvider.module.scss'

interface RemoteDesktopRuntimeProviderProps {
  settingsGateway?: SettingsGateway
  api: RemoteDesktopGateway
  enabled: boolean
  profiles: RemoteDesktopAccessProfile[]
  initialSessions: RemoteDesktopSession[]
  children: ReactNode
  onSessionCountChange?: (count: number) => void
  onSessionsChange?: (sessions: RemoteDesktopSession[]) => void
}

export function RemoteDesktopRuntimeProvider({
  settingsGateway,
  api,
  enabled,
  profiles,
  initialSessions,
  children,
  onSessionCountChange,
  onSessionsChange,
}: RemoteDesktopRuntimeProviderProps) {
  const [sessions, setSessions] = useState<RemoteDesktopSession[]>([])
  const pendingSessionActionsRef = useRef(new Set<string>())
  const [pendingSessionActionIds, setPendingSessionActionIds] = useState<ReadonlySet<string>>(new Set())
  const reclaimRequests = useRef(new Map<string, RemoteViewerReclaim>())
  const [pendingRemoteViewerReclaims, setPendingRemoteViewerReclaims] = useState<ReadonlyMap<string, RemoteViewerReclaim>>(() => new Map())
  const [hiddenSessionIds, setHiddenSessionIds] = useState<string[]>([])
  const hiddenSessionIdsRef = useRef(new Set<string>())
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [viewerStates, setViewerStates] = useState<Record<string, RemoteDesktopViewerState>>({})
  const sessionsRef = useRef(new Map<string, RemoteDesktopSession>())
  const approvedCertificatesRef = useRef(new Map<string, { generation: number; challengeId: string }>())
  const profilesRef = useRef(new Map<string, RemoteDesktopAccessProfile>())
  const viewerStatesRef = useRef(viewerStates)
  const initialSessionsRef = useRef(initialSessions)
  const readPresentationDefaults = useDesktopPresentationDefaults(settingsGateway)
  const defaultsReaderRef = useRef(readPresentationDefaults)
  defaultsReaderRef.current = readPresentationDefaults
  const apiRef = useRef(api)
  const metricsStoreRef = useRef(new RemoteDesktopConnectionMetricsStore())
  const [pointerStore] = useState(() => new AutomationPointerStore())
  const lifecycleRef = useRef<RemoteDesktopViewerLifecycle | null>(null)

  apiRef.current = api
  initialSessionsRef.current = initialSessions
  profilesRef.current = indexProfiles(profiles)
  viewerStatesRef.current = viewerStates

  const commitViewerState = useCallback((
    sessionId: string,
    patch: Partial<RemoteDesktopViewerState>,
  ) => {
    setViewerStates((current) => {
      const session = sessionsRef.current.get(sessionId)
      const previous = current[sessionId] ?? viewerStateForSession(
        session,
        profilesRef.current.get(session?.profile_id ?? ''),
      )
      return { ...current, [sessionId]: { ...previous, ...patch } }
    })
  }, [])

  if (!lifecycleRef.current) {
    lifecycleRef.current = new RemoteDesktopViewerLifecycle({
      readPresentationDefaults: () => defaultsReaderRef.current(),
      api: () => apiRef.current,
      protocolRegistry: remoteDesktopProtocolRegistry,
      routeRegistry: remoteDesktopRouteRegistry,
      metrics: metricsStoreRef.current,
      pointers: pointerStore,
      surfaceClassName: styles.surface,
      session: (sessionId) => sessionsRef.current.get(sessionId),
      profile: (profileId) => profilesRef.current.get(profileId),
      viewerState: (sessionId) => viewerStatesRef.current[sessionId],
      commitViewerState,
    })
  }

  const commitSessions = useCallback((nextSessions: RemoteDesktopSession[]) => {
    const normalized = sortSessions(nextSessions)
    const previousSessions = sessionsRef.current
    const generationChanged = lifecycleRef.current?.reconcileSessions(
      previousSessions,
      normalized,
    ) ?? new Set<string>()
    sessionsRef.current = new Map(normalized.map((session) => [session.id, session]))
    for (const [id, approved] of approvedCertificatesRef.current) {
      const session = sessionsRef.current.get(id)
      if (!session || session.connection_generation !== approved.generation
        || (session.certificate && session.certificate.challenge_id !== approved.challengeId)) {
        approvedCertificatesRef.current.delete(id)
      }
    }
    const nextIds = new Set(sessionsRef.current.keys())
    hiddenSessionIdsRef.current = new Set([...hiddenSessionIdsRef.current].filter((id) => nextIds.has(id)))
    setHiddenSessionIds([...hiddenSessionIdsRef.current])

    setViewerStates((current) => {
      const next: Record<string, RemoteDesktopViewerState> = {}
      for (const session of normalized) {
        const initial = viewerStateForSession(
          session,
          profilesRef.current.get(session.profile_id),
        )
        const previous = current[session.id]
        next[session.id] = previous ?? initial
        if (generationChanged.has(session.id)) {
          next[session.id] = {
            ...next[session.id],
            connection: 'idle',
            credentialFields: [],
            verification: null,
            desktopName: '',
            remoteClipboard: '',
            capabilities: { power: false },
            resolution: undefined,
            presentation: undefined,
            targetLabel: initial.targetLabel,
            errorCode: '',
          }
        }
        // 拒绝决定优先于同一代次的在途快照，直到会话移除或显式重连。
        const rejected = session.protocol === 'rdp' && next[session.id].errorCode === 'server_identity_rejected'
        if (session.status === 'failed' || session.status === 'stopping') {
          next[session.id] = {
            ...next[session.id],
            connection: 'disconnected',
            credentialFields: [],
            verification: null,
            errorCode: rejected ? 'server_identity_rejected' : '',
          }
        }
        const approved = approvedCertificatesRef.current.get(session.id)
        const certificateAccepted = approved?.generation === session.connection_generation
          && approved?.challengeId === session.certificate?.challenge_id
        if (session.protocol === 'rdp' && session.status === 'waiting_host_trust' && session.certificate && !rejected && !certificateAccepted) {
          next[session.id] = { ...next[session.id], connection: 'verifying_server', verification: { type: 'RDP TLS', fingerprint: session.certificate.fingerprint } }
        } else if (session.protocol === 'rdp' && next[session.id].connection === 'verifying_server') {
          next[session.id] = { ...next[session.id], connection: 'connecting', verification: null }
        }
        if (session.protocol === 'rdp' && session.credentials_required && session.status !== 'failed' && session.status !== 'stopping' && !rejected) {
          next[session.id] = { ...next[session.id], connection: 'credentials_required', credentialFields: [{ id: 'password', kind: 'secret', required: true }] }
        } else if (session.protocol === 'rdp' && next[session.id].connection === 'credentials_required') {
          next[session.id] = { ...next[session.id], connection: 'connecting', credentialFields: [] }
        }
      }
      viewerStatesRef.current = next
      return next
    })
    setSessions(normalized)
    setActiveSessionId((current) => (
      current && nextIds.has(current) && !hiddenSessionIdsRef.current.has(current)
        ? current : normalized.find((session) => !hiddenSessionIdsRef.current.has(session.id))?.id ?? null
    ))
  }, [])

  const reconcileSessions = useCallback((nextSessions: RemoteDesktopSession[]) => {
    pointerStore.reconcile(nextSessions)
    commitSessions(nextSessions)
  }, [commitSessions, pointerStore])

  const upsertSession = useCallback((next: RemoteDesktopSession) => {
    if (!shouldAcceptSessionSnapshot(sessionsRef.current.get(next.id), next)) {
      return
    }
    // 增量事件只更新对应指针，不能用其他会话的缓存快照恢复已挂起的视觉状态。
    pointerStore.upsert(next)
    commitSessions([
      ...[...sessionsRef.current.values()].filter((session) => session.id !== next.id),
      next,
    ])
  }, [commitSessions, pointerStore])

  const removeSession = useCallback((sessionId: string) => {
    pointerStore.remove(sessionId)
    commitSessions(
      [...sessionsRef.current.values()].filter((session) => session.id !== sessionId),
    )
  }, [commitSessions, pointerStore])

  const initialSessionSnapshot = useCallback(() => initialSessionsRef.current, [])
  const handleTelemetry = useCallback((event: RemoteDesktopTelemetryEvent) => {
    const session = sessionsRef.current.get(event.session_id)
    const sampledAt = Date.parse(event.sampled_at)
    if (
      session?.route === 'ssh_tunnel'
      && session.connection_generation === event.connection_generation
      && acceptsTelemetry(session.status)
      && Number.isFinite(sampledAt)
    ) {
      metricsStoreRef.current.publishSshRtt(
        event.session_id,
        event.connection_generation,
        event.ssh_rtt_ms,
        sampledAt,
      )
    }
  }, [])

  const handlePointer = useCallback((event: DesktopPointerEvent) => pointerStore.publish(event), [pointerStore])
  const disconnectPointer = useCallback(() => pointerStore.suspend(), [pointerStore])
  const sessionsReady = useRemoteDesktopSessionFeed({
    api,
    enabled,
    initialSessions: initialSessionSnapshot,
    onSnapshot: reconcileSessions,
    onUpsert: upsertSession,
    onRemove: removeSession,
    onTelemetry: handleTelemetry,
    onPointer: handlePointer,
    onPointerDisconnect: disconnectPointer,
  })

  useEffect(() => {
    const lifecycle = lifecycleRef.current
    const metrics = metricsStoreRef.current
    lifecycle?.activate()
    return () => {
      lifecycle?.disposeAll()
      metrics.clear()
    }
  }, [])

  useEffect(() => {
    for (const session of sessions) {
      lifecycleRef.current?.ensureViewer(session.id)
    }
  }, [sessions, viewerStates])

  useEffect(() => {
    onSessionCountChange?.(sessions.filter(isActiveSession).length)
    onSessionsChange?.(sessions)
  }, [onSessionCountChange, onSessionsChange, sessions])

  const selectSession = useCallback((sessionId: string) => {
    hiddenSessionIdsRef.current.delete(sessionId)
    setHiddenSessionIds([...hiddenSessionIdsRef.current])
    setActiveSessionId(sessionId)
  }, [])

  const closeViewer = useCallback((sessionId: string) => {
    hiddenSessionIdsRef.current.add(sessionId)
    setHiddenSessionIds([...hiddenSessionIdsRef.current])
    lifecycleRef.current?.disposeViewer(sessionId, true)
    setActiveSessionId((current) => current === sessionId
      ? [...sessionsRef.current.values()].find((session) => !hiddenSessionIdsRef.current.has(session.id))?.id ?? null : current)
  }, [])

  const createSession = useCallback(async (profileId: string) => {
    const existing = [...sessionsRef.current.values()].find((s) => s.protocol === 'rdp' && s.profile_id === profileId && s.status !== 'stopping')
    if (existing) { selectSession(existing.id); return existing }
    const session = await apiRef.current.createRemoteDesktopSession(profileId)
    upsertSession(session)
    setActiveSessionId(session.id)
    return session
  }, [selectSession, upsertSession])

  const duplicateSession = useCallback(async (sessionId: string) => {
    const session = sessionsRef.current.get(sessionId)
    // RDP 按配置复用桌面；自动化宿主管理的会话也不能通过标签菜单另建连接。
    if (!session || session.protocol !== 'vnc' || !session.profile_id || session.automation_host_id
      || session.status === 'stopping' || pendingSessionActionsRef.current.has(sessionId)) return null
    pendingSessionActionsRef.current.add(sessionId)
    setPendingSessionActionIds(new Set(pendingSessionActionsRef.current))
    try {
      return await createSession(session.profile_id)
    } finally {
      pendingSessionActionsRef.current.delete(sessionId)
      setPendingSessionActionIds(new Set(pendingSessionActionsRef.current))
    }
  }, [createSession])

  const closeSession = useCallback(async (sessionId: string) => {
    const session = sessionsRef.current.get(sessionId)
    if (!session) return
    await apiRef.current.deleteRemoteDesktopSession(sessionId)
    const current = sessionsRef.current.get(sessionId)
    // 关闭响应仅回收发起请求时的会话，不能清除已进入重连的新生命周期。
    if (current?.connection_generation !== session.connection_generation || current.status === 'reconnecting') return
    lifecycleRef.current?.disposeViewer(sessionId, true)
    removeSession(sessionId)
  }, [removeSession])

  const reconnectSession = useCallback(async (sessionId: string) => {
    const session = sessionsRef.current.get(sessionId)
    if (!session || pendingSessionActionsRef.current.has(sessionId)) {
      return
    }
    pendingSessionActionsRef.current.add(sessionId)
    setPendingSessionActionIds(new Set(pendingSessionActionsRef.current))
    const previousErrorCode = viewerStatesRef.current[sessionId]?.errorCode
    try {
      lifecycleRef.current?.resetForReconnect(sessionId, session.connection_generation)
      commitViewerState(sessionId, {
        connection: 'idle',
        credentialFields: [],
        verification: null,
        errorCode: '',
      })
      const result = await apiRef.current.reconnectRemoteDesktopSession(sessionId, session.connection_generation)
      // 请求期间会话可能已关闭，迟到响应不能重新创建标签和 Viewer。
      if (sessionsRef.current.has(sessionId)) upsertSession(result)
    } catch (error) {
      const current = sessionsRef.current.get(sessionId)
      // 仅恢复未推进的连接；失败回执不能打断事件流已建立的新代次。
      if (current?.connection_generation === session.connection_generation
        && current.status !== 'reconnecting' && current.status !== 'stopping') {
        const rejected = previousErrorCode === 'server_identity_rejected'
        commitViewerState(sessionId, {
          connection: rejected ? 'security_failed' : 'disconnected',
          errorCode: rejected ? previousErrorCode : 'reconnect_failed',
        })
        if (current.status !== 'failed' && !rejected) {
          lifecycleRef.current?.resumeAfterReconnectFailure(sessionId, session.connection_generation)
        }
      }
      throw error
    } finally {
      pendingSessionActionsRef.current.delete(sessionId)
      setPendingSessionActionIds(new Set(pendingSessionActionsRef.current))
    }
  }, [commitViewerState, upsertSession])

  const registerViewport = useCallback((sessionId: string, host: HTMLDivElement) => (
    lifecycleRef.current?.registerViewport(sessionId, host) ?? (() => undefined)
  ), [])

  const setParkingHost = useCallback((host: HTMLDivElement | null) => {
    lifecycleRef.current?.setParkingHost(host)
  }, [])

  const setDisplayMode = useCallback((sessionId: string, displayMode: DesktopScaleMode) => {
    lifecycleRef.current?.setDisplayMode(sessionId, displayMode)
    commitViewerState(sessionId, { displayMode })
  }, [commitViewerState])

  const setFollowWindow = useCallback((sessionId: string, followWindow: boolean) => {
    lifecycleRef.current?.setFollowWindow(sessionId, followWindow)
    commitViewerState(sessionId, { followWindow })
  }, [commitViewerState])

  const resizeDesktop = useCallback((sessionId: string, width: number, height: number) => {
    lifecycleRef.current?.resizeDesktop(sessionId, width, height)
    commitViewerState(sessionId, { followWindow: false })
  }, [commitViewerState])

  const setPresentation = useCallback((sessionId: string, settings: import('@termous/remote-protocol/presentation').PresentationSettings) => {
    lifecycleRef.current?.setPresentation(sessionId, settings)
  }, [])

  const setViewOnly = useCallback((sessionId: string, viewOnly: boolean) => {
    lifecycleRef.current?.setViewOnly(sessionId, viewOnly)
    commitViewerState(sessionId, { viewOnly })
  }, [commitViewerState])

  const reclaimRemoteViewer = useCallback(async (expected: RemoteDesktopSession) => {
    const api = apiRef.current
    const id = expected.id
    const session = sessionsRef.current.get(id)
    if (!api.execution || session?.protocol !== 'vnc' || !session.remote_viewer
      || session.connection_generation !== expected.connection_generation
      || session.remote_viewer.attachment_id !== expected.remote_viewer?.attachment_id) {
      throw new Error('desktop_generation_stale')
    }
    const connectionGeneration = session.connection_generation
    const attachmentId = session.remote_viewer.attachment_id
    const requests = reclaimRequests.current
    if (requests.get(id)?.connectionGeneration === connectionGeneration) return
    const request = { connectionGeneration, attachmentId }
    requests.set(id, request)
    setPendingRemoteViewerReclaims(new Map(requests))
    try {
      await api.execution.reclaim(id, connectionGeneration, false)
      const beforeRead = sessionsRef.current.get(id)
      if (apiRef.current !== api || beforeRead?.connection_generation !== connectionGeneration
        || beforeRead.remote_viewer?.attachment_id !== attachmentId) return
      const updated = (await api.remoteDesktopSessions()).find((candidate) => candidate.id === id)
      // 补读只更新本次收回的会话，期间收到的实时事件优先。
      if (apiRef.current !== api || sessionsRef.current.get(id) !== beforeRead) return
      if (updated) upsertSession(updated)
      else removeSession(id)
    } finally {
      if (requests.get(id) === request) {
        requests.delete(id)
        setPendingRemoteViewerReclaims(new Map(requests))
      }
    }
  }, [removeSession, upsertSession])

  const submitCredentials = useCallback(async (sessionId: string, credentials: RemoteDesktopCredentials) => {
    const session = sessionsRef.current.get(sessionId)
    if (session?.protocol === 'rdp' && session.credentials_required) {
      await apiRef.current.supplyRemoteDesktopCredentials(sessionId, session.connection_generation, credentials.password ?? '')
      setViewerStates((states) => {
        const current = sessionsRef.current.get(sessionId)
        const previous = states[sessionId]
        // 凭据响应不能复活已关闭会话，也不能覆盖新连接或后续证书确认。
        if (current?.connection_generation !== session.connection_generation
          || current.status === 'stopping' || current.status === 'failed' || current.status === 'reconnecting'
          || previous?.connection !== 'credentials_required') return states
        return { ...states, [sessionId]: { ...previous, connection: 'connecting', credentialFields: [] } }
      })
      return
    }
    if (!lifecycleRef.current?.submitCredentials(sessionId, credentials)) {
      return
    }
    commitViewerState(sessionId, {
      connection: 'connecting',
      credentialFields: [],
      errorCode: '',
    })
  }, [commitViewerState])

  const approveServer = useCallback(async (sessionId: string, remember = false) => {
    const session = sessionsRef.current.get(sessionId)
    if (session?.protocol === 'rdp' && session.certificate) {
      const challengeId = session.certificate.challenge_id
      await apiRef.current.resolveRemoteDesktopCertificate(sessionId, session.connection_generation, challengeId, true, remember)
      const current = sessionsRef.current.get(sessionId)
      // 已确认挑战在权威状态推进前仍可能重复到达，只抑制当前代次的同一挑战。
      if (current?.connection_generation !== session.connection_generation
        || current.certificate?.challenge_id !== challengeId
        || current.status !== 'waiting_host_trust') return
      approvedCertificatesRef.current.set(sessionId, {
        generation: session.connection_generation, challengeId,
      })
      setViewerStates((states) => {
        const previous = states[sessionId]
        const latest = sessionsRef.current.get(sessionId)
        // 响应返回期间可能已拒绝连接、进入凭据验证或连接成功，不能覆盖后续状态。
        if (previous?.connection !== 'verifying_server'
          || latest?.connection_generation !== session.connection_generation
          || latest.certificate?.challenge_id !== challengeId
          || latest.status !== 'waiting_host_trust') return states
        return { ...states, [sessionId]: { ...previous, connection: 'connecting', verification: null } }
      })
      return
    }
    const verification = viewerStatesRef.current[sessionId]?.verification
    if (!verification || !lifecycleRef.current?.approveServer(sessionId, verification.fingerprint)) {
      return
    }
    commitViewerState(sessionId, { connection: 'connecting', verification: null })
  }, [commitViewerState])

  const rejectServer = useCallback(async (sessionId: string) => {
    if (!sessionsRef.current.has(sessionId)) return
    lifecycleRef.current?.rejectServer(sessionId)
    commitViewerState(sessionId, {
      connection: 'security_failed',
      verification: null,
      errorCode: 'server_identity_rejected',
    })
    await closeSession(sessionId)
  }, [closeSession, commitViewerState])

  const focusViewer = useCallback((sessionId: string) => {
    lifecycleRef.current?.focus(sessionId)
  }, [])
  const blurViewer = useCallback((sessionId: string) => {
    lifecycleRef.current?.blur(sessionId)
  }, [])
  const sendCtrlAltDel = useCallback((sessionId: string) => {
    lifecycleRef.current?.sendCtrlAltDel(sessionId)
  }, [])
  const sendClipboard = useCallback((sessionId: string, text: string) => {
    if (utf8Size(text) > 256 * 1024) {
      throw new Error('REMOTE_DESKTOP_CLIPBOARD_TOO_LARGE')
    }
    if (!lifecycleRef.current) throw new Error('clipboard_unavailable')
    return lifecycleRef.current.sendClipboard(sessionId, text)
  }, [])

  const value = useMemo(() => ({
    automation: api.automation,
    desktopFiles: api.desktopFiles,
    sessions,
    sessionsReady,
    hiddenSessionIds,
    closeViewer,
    activeSessionId,
    viewerStates,
    selectSession,
    createSession,
    duplicateSession,
    pendingSessionActionIds,
    closeSession,
    reconnectSession,
    registerViewport,
    setDisplayMode,
    setFollowWindow,
    setPresentation,
    resizeDesktop,
    setViewOnly,
    reclaimRemoteViewer: api.execution ? reclaimRemoteViewer : undefined,
    pendingRemoteViewerReclaims,
    focusViewer,
    blurViewer,
    submitCredentials,
    approveServer,
    rejectServer,
    sendCtrlAltDel,
    sendClipboard,
  }), [
    api.desktopFiles,
    api.automation,
    api.execution,
    hiddenSessionIds,
    closeViewer,
    selectSession,
    activeSessionId,
    approveServer,
    blurViewer,
    closeSession,
    createSession,
    duplicateSession,
    pendingSessionActionIds,
    pendingRemoteViewerReclaims,
    focusViewer,
    reconnectSession,
    registerViewport,
    rejectServer,
    sendClipboard,
    sendCtrlAltDel,
    sessions,
    sessionsReady,
    setDisplayMode,
    setFollowWindow,
    setPresentation,
    resizeDesktop,
    setViewOnly,
    reclaimRemoteViewer,
    submitCredentials,
    viewerStates,
  ])

  return (
    <RemoteDesktopRuntimeContext.Provider value={value}>
      <RemoteDesktopConnectionMetricsContext.Provider value={metricsStoreRef.current}>
        {children}
        <div ref={setParkingHost} className={styles.parking} aria-hidden="true" />
      </RemoteDesktopConnectionMetricsContext.Provider>
    </RemoteDesktopRuntimeContext.Provider>
  )
}

function indexProfiles(profiles: RemoteDesktopAccessProfile[]) {
  const result = new Map<string, RemoteDesktopAccessProfile>()
  for (const profile of profiles) {
    if (result.has(profile.id)) {
      throw new Error('REMOTE_DESKTOP_PROFILE_DUPLICATE')
    }
    remoteDesktopRouteRegistry.resolve(profile.route, profile.route_config_version)
    remoteDesktopProtocolRegistry.resolve(profile.protocol, profile.protocol_config_version)
    result.set(profile.id, profile)
  }
  return result
}

function viewerStateForSession(
  session?: RemoteDesktopSession,
  profile?: RemoteDesktopAccessProfile,
): RemoteDesktopViewerState {
  if (!session) {
    return {
      connection: 'idle',
      credentialFields: [],
      verification: null,
      displayMode: 'fit',
      followWindow: false,
      viewOnly: false,
      desktopName: '',
      remoteClipboard: '',
      capabilities: { power: false },
      targetLabel: '',
      errorCode: '',
    }
  }
  return resolveRemoteDesktopSessionDrivers(
    session,
    remoteDesktopRouteRegistry,
    remoteDesktopProtocolRegistry,
  ).protocol
    .initialViewerState(session, profile)
}

function sortSessions(sessions: RemoteDesktopSession[]) {
  return [...sessions].sort((left, right) => (
    left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id)
  ))
}

function isActiveSession(session: RemoteDesktopSession) {
  return session.status !== 'failed'
}

function acceptsTelemetry(status: RemoteDesktopSession['status']) {
  return status === 'ready' || status === 'streaming' || status === 'reattach_wait'
}

function utf8Size(value: string) {
  return new TextEncoder().encode(value).byteLength
}
