import type { RemoteDesktopMediaDetails } from '#entities/remote-desktop'
import { desktopResumeCapability, matchesDesktopResume, recoverableParentFailure, type DesktopResume } from '@termous/remote-protocol/desktop'
import { RemoteConnectionStatus } from './RemoteConnectionStatus'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, ConfigProvider, Spin, Tooltip, type GetRef } from 'antd'
import { ArrowDown, ArrowUp, Monitor, RefreshCw, ShieldCheck, Unplug } from 'lucide-react'
import type { RemoteAgentQuote, RemoteBootstrap, RemoteConnection, RemoteConnectionStatusState, RemoteWindowBridge, RemoteLocalTask } from '#common/contracts'
import { RemoteClient, RemoteError, unwrap, retryRemoteRead, isTransientRemoteReadError, type Inventory, type Session } from '#entities/remote-control'
import { RemoteConnectionPanel, RemoteFailureDetails, RemoteFeedback, RemoteFeedbackStack, RemoteTransfers, RemoteRetainedFiles, RemoteHostDesktop, RemoteNotesWorkspace, RemoteSnippetsWorkspace, remoteCopy, remoteErrorText, snippetsCapability } from '#features/remote-control'
import { formatBytes } from '#shared/format'
import { useElementWidth, usePersistentJsonState, useRafResizablePanelWidth } from '#shared/hooks'
import { customSelectStyles, PanelToggleButton, SidebarResizeHandle, uiStyles } from '#shared/ui'
import styles from './RemoteWorkbench.module.scss'
import { useRemoteObservation } from './useRemoteObservation'
import { RemoteSessionPanels } from './RemoteSessionPanels'
import { RemoteOverview } from './RemoteOverview'
import { RemoteWindowControls } from './RemoteWindowControls'
import { RemoteSidebarNavigation, type RemoteWorkbenchTool, type RemoteWorkbenchView } from './RemoteSidebarNavigation'
import { RemoteWorkbenchSidebar } from './RemoteWorkbenchSidebar'
import { RemoteWorkflowLoading, RemoteWorkflowWorkspace, type RemoteWorkflowMemory } from '#features/desktop-workflows'
import { automationCapability } from '#common/remote-automation'
import { RemoteCodingWorkspace } from '#features/coding-agent'
import { forwardingCapability } from '../model/forwarding'
import { createWorkbenchSession } from '../model/createSession'
import { RemoteForwarding } from './RemoteForwarding'
import { NoteForwardContext, NoteForwardMonitor } from '#entities/note'
import { noteForwardingCapability, remoteNoteForwarding } from '../model/noteForwarding'
import { defaultHostSort, parseHostSort, remoteResources, type HostSort, type RemoteResourceFilters, type RemoteResourceTab } from '../model/resources'
import { remoteFileTransferCapability } from '#common/contracts'
import { DirectTransferAction, DirectTransferContext } from '#features/remote-control'
import { RemoteFileTransferPanel } from '#features/remote-control'

const tooltipConfig = { classNames: { root: uiStyles.tooltip } }
const selectConfig = { className: customSelectStyles.select, classNames: { popup: { root: customSelectStyles['select-popup'] } } }
const narrowResourcesWidth = 760
const narrowResourcesQuery = `(max-width: ${narrowResourcesWidth}px)`
const minResourcesWidth = 216
const minSessionWidth = 620
const maxResourcesWidth = 424
type Departure = { confirmed?: boolean; ended?: string }

function isExpiredAccess(error: unknown): boolean {
  return error instanceof RemoteError && ['remote_permission_expired', 'remote_lease_expired'].includes(error.code)
}

export function RemoteWorkbench({ bridge, bootstrap, renderAgent }: { bridge: RemoteWindowBridge; bootstrap: RemoteBootstrap; renderAgent?: (client: RemoteClient, active: boolean, quote?: RemoteAgentQuote) => ReactNode }) {
  const header = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const { body } = document
    const chrome = header.current
    const heightProperty = '--notification-header-height'
    const previousSurface = body.dataset.termousRemoteSurface
    const previousHeight = body.style.getPropertyValue(heightProperty)
    body.dataset.termousRemoteSurface = 'true'

    // 通知挂在 body，顶栏随平台、语言或窗口宽度变化时同步更新它的避让距离。
    const syncHeight = () => {
      const height = chrome?.getBoundingClientRect().height
      if (height) body.style.setProperty(heightProperty, `${height}px`)
    }
    syncHeight()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(syncHeight) : undefined
    if (chrome) observer?.observe(chrome, { box: 'border-box' })
    return () => {
      observer?.disconnect()
      if (previousHeight) body.style.setProperty(heightProperty, previousHeight)
      else body.style.removeProperty(heightProperty)
      if (previousSurface === undefined) delete body.dataset.termousRemoteSurface
      else body.dataset.termousRemoteSurface = previousSurface
    }
  }, [])
  const [mediaDetails, setMediaDetails] = useState<Record<string, RemoteDesktopMediaDetails>>({})
  const mediaChanged = useCallback((key: string, details?: RemoteDesktopMediaDetails) => setMediaDetails(previous => {
    if (previous[key] === details) return previous
    const next = { ...previous }
    if (details) next[key] = details; else delete next[key]
    return next
  }), [])
  const [quote, setQuote] = useState<RemoteAgentQuote>()
  const [view, setView] = useState<RemoteWorkbenchView>('overview')
  const [visitedTools, setVisitedTools] = useState<ReadonlySet<RemoteWorkbenchTool>>(() => new Set())
  const [forwardingTask, setForwardingTask] = useState<{id: string; connection: string; policy: bigint}>()
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.matchMedia(narrowResourcesQuery).matches)
  useEffect(() => {
    if (!bootstrap.agentTarget) return
    setView('agent')
    setVisitedTools(previous => previous.has('agent') ? previous : new Set([...previous, 'agent']))
    if (window.matchMedia(narrowResourcesQuery).matches) setSidebarCollapsed(true)
  }, [bootstrap.agentTarget])
  const copy = remoteCopy(bootstrap.language)
  const [client, setClient] = useState<RemoteClient>()
  const [connection, setConnection] = useState<RemoteConnection>()
  const automationScope = useMemo(() => ({
    key: JSON.stringify([bootstrap.accountScope, bootstrap.generation, bootstrap.deviceId]),
    memory: {} as RemoteWorkflowMemory,
  }), [bootstrap.accountScope, bootstrap.generation, bootstrap.deviceId])
  const automationMemory = automationScope.memory
  const [dirtyScope, setDirtyScope] = useState<string>()
  const workflowDirty = dirtyScope === automationScope.key
  const onWorkflowDirty = useCallback((dirty: boolean) => {
    setDirtyScope(dirty ? automationScope.key : undefined)
  }, [automationScope.key])
  useLayoutEffect(() => {
    // 主进程只接收当前窗口的未保存标记，不传递流程内容。
    bridge.disconnectPrompt?.setWorkflowDirty(workflowDirty)
    if (!workflowDirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [bridge, workflowDirty])
  const [inventory, setInventory] = useState<Inventory>()
  const [forwardingAccessChecking, setForwardingAccessChecking] = useState(false)
  const [snippetAccessChecking, setSnippetAccessChecking] = useState(false)
  const [localTasks, setLocalTasks] = useState<RemoteLocalTask[]>([])
  const [error, setError] = useState<unknown>()
  const [connectionError, setConnectionError] = useState<unknown>()
  const [readError, setReadError] = useState<unknown>()
  const [closed, setClosed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [connecting, setConnecting] = useState(true)
  const [restoringDesktop, setRestoringDesktop] = useState(false)
  const reconnecting = useRef(false)
  const departure = useRef<Departure>(undefined)
  const restore = useRef<{ connectionId: string; resume: DesktopResume }>(undefined)
  const [resourceTab, setResourceTab] = useState<RemoteResourceTab>('hosts')
  const [hostSort, setHostSort] = usePersistentJsonState<HostSort>('termous.remote-workbench.host-sort.v1', defaultHostSort, parseHostSort)
  const [filters, setFilters] = useState<RemoteResourceFilters>({ hosts: '', sessions: '' })
  const [tabs, setTabs] = useState<Session[]>([])
  const [selected, setSelected] = useState('')
  const liveClient = useRef<RemoteClient | undefined>(undefined)
  const refreshAbort = useRef<AbortController | undefined>(undefined)
  const content = useRef<HTMLDivElement>(null)
  const sidebarToggle = useRef<GetRef<typeof Button>>(null)
  const workbenchWidth = Math.floor(useElementWidth(content))
  const resizeResources = workbenchWidth > narrowResourcesWidth && !sidebarCollapsed
  const resourcePageVisible = workbenchWidth > 0 && workbenchWidth <= narrowResourcesWidth && !sidebarCollapsed
  const resourcesResize = useRafResizablePanelWidth({
    storageKey: 'termous.remote-workbench.resources-width.v1', defaultWidth: 272, minWidth: minResourcesWidth,
    maxWidth: workbenchWidth ? Math.min(maxResourcesWidth, Math.max(minResourcesWidth, workbenchWidth - minSessionWidth)) : maxResourcesWidth,
    side: 'left', enabled: resizeResources, targetRef: content, cssVariableName: '--remote-resources-width',
  })
  const connectionId = connection?.id
  const connectionGeneration = connection?.scope.generation

  const beginReconnect = useCallback((handoff?: typeof restore.current) => {
    if (reconnecting.current) return
    reconnecting.current = true
    departure.current = undefined
    setRestoringDesktop(!!handoff)
    restore.current = handoff
    refreshAbort.current?.abort()
    liveClient.current?.dispose()
    liveClient.current = undefined
    setClient(undefined); setConnection(undefined); setError(undefined); setConnectionError(undefined); setReadError(undefined); setBusy(false); setClosed(false); setConnecting(true)
    if (handoff) {
      // 重新准入只恢复原桌面。其他业务不得沿用上一连接的资源、授权或待执行动作。
      setInventory(undefined); setTabs([]); setSelected(''); setLocalTasks([]); setVisitedTools(new Set()); setQuote(undefined)
      setView(handoff.resume.target ? 'desktop' : 'session')
    } else {
      // 手动重连没有可核对的桌面来源，不能把原来的窗口或副屏替换成首屏。
      setView(previous => previous === 'desktop' ? 'overview' : previous)
    }
    setAttempt(value => value + 1)
  }, [])
  const ended = useCallback((id: string) => {
    const current = liveClient.current
    if (!current || current.connection.id !== id || reconnecting.current) return
    const desktop = current.activeDesktop
    const resume = desktop?.resumeIntent
    if (!desktop || !resume || document.hidden || departure.current?.confirmed || performance.now() >= resume.deadline) {
      setClosed(true)
      return
    }
    // 确认期间可能收到自然断线或主动断开的回调。取消后再按原恢复期限处理。
    if (departure.current) {
      departure.current.ended = id
      return
    }
    desktop.preserveForResume()
    beginReconnect({ connectionId: id, resume })
  }, [beginReconnect])

  useEffect(() => {
    if (!connectionId) return
    return bridge.onConnectionEnded?.(id => {
      if (id === connectionId) ended(id)
    })
  }, [bridge, connectionId, ended])

  const refresh = useCallback(async (scope: 'all' | 'inventory' = 'all') => {
    const current = liveClient.current
    if (!current) return
    refreshAbort.current?.abort()
    const abort = new AbortController()
    refreshAbort.current = abort
    setRefreshing(true)
    const currentBatch = () => liveClient.current === current && !abort.signal.aborted
    try {
      const inventoryRead = retryRemoteRead(() => current.request({ operation: { case: 'inventory', value: {} } }), abort.signal).then(result => {
        if (!currentBatch()) return
        if (result.result.case !== 'inventory') throw new RemoteError('remote_invalid')
        const value = result.result.value
        const resume = current.pendingDesktop
        if (resume && !resume.target) {
          const session = value.sessions.find(item => item.kind === 'desktop' && !['closed', 'stopping', 'failed'].includes(item.state) &&
            matchesDesktopResume(resume, item.id, item.generation, item.engine))
          if (session) { setTabs([session]); setSelected(session.id) }
          else {
            current.pendingDesktop = undefined
            setError(new RemoteError('remote_resource_changed'))
            setView('overview')
          }
        }
        current.presentations.reconcile(value.sessions.filter(session => session.kind === 'desktop' && !['closed', 'stopping', 'failed'].includes(session.state)))
        setInventory(value)
        setForwardingAccessChecking(false)
        setSnippetAccessChecking(false)
        if (value.automation !== 'manage' && value.automation !== 'run') {
          setView(previous => previous === 'automation' ? 'overview' : previous)
        }
        if (value.snippetAccess !== 'read' && value.snippetAccess !== 'manage') {
          setView(previous => previous === 'snippets' ? 'overview' : previous)
        }
        setTabs(previous => previous.map(tab => value.sessions.find(item => item.id === tab.id) ?? tab))
      })
      const transfersRead = scope === 'all' ? retryRemoteRead(() => current.localTransfers(), abort.signal).then(local => {
        if (currentBatch()) setLocalTasks(local)
      }) : undefined
      // 本机传输和被控端清单分别更新，传输查询失败也能刷新权限。
      const outcomes = await Promise.allSettled([inventoryRead, transfersRead])
      if (currentBatch()) setReadError(outcomes.find(outcome => outcome.status === 'rejected')?.reason)
    } finally {
      abort.abort()
      if (refreshAbort.current === abort) { refreshAbort.current = undefined; setRefreshing(false) }
    }
  }, [])

  useEffect(() => {
    let active = true
    let current: RemoteClient | undefined
    let timer: ReturnType<typeof setTimeout>
    let polls = 0
    const expireAccess = (reason: unknown = new RemoteError('remote_permission_expired')) => {
      // 先撤销当前订阅的恢复入口，避免随后到达的断开事件再次发起桌面重连。
      liveClient.current = undefined
      refreshAbort.current?.abort()
      current?.dispose()
      setClient(undefined)
      setConnectionError(reason)
      setClosed(true)
    }
    const poll = async () => {
      if (!active) return
      try {
        if (!document.hidden) {
          const value = unwrap(await bridge.connection())
          if (!active || departure.current?.confirmed || current !== liveClient.current) return
          if (value.id !== current?.connection.id || value.scope.generation !== current.connection.scope.generation) {
            setClosed(true)
            return
          }
          if (value.stats?.path) current.controlPath = value.stats.path
          // 恢复快照会省略已协商能力，复用同一连接的上一份快照以保留打开的工作区。
          if (['recovering', 'connected'].includes(value.state)) current.activeDesktop?.setParentRecovering(value.state === 'recovering')
          setConnection(previous => value.state === 'recovering' && !value.capabilities
            ? { ...value, capabilities: previous?.capabilities } : value)
          if (value.state === 'connected' && !value.capabilities?.includes('host-desktop-v1')) {
            // 恢复授权后由用户重新进入，不能仅凭能力变化启动观看。
            if (current.pendingDesktop?.target) current.pendingDesktop = undefined
            setView(previous => previous === 'desktop' ? 'overview' : previous)
          }
          if (value.state === 'disconnected' || value.state === 'permission_expired') {
            if (value.state === 'disconnected') ended(value.id)
            else expireAccess()
            return
          }
          if (value.state === 'connected' && ++polls % 3 === 0) await refresh()
        }
      } catch (reason) {
        if (active && !departure.current?.confirmed && current === liveClient.current) {
          if (isExpiredAccess(reason)) {
            expireAccess(reason)
            return
          }
          if (current && reason instanceof RemoteError && recoverableParentFailure(reason.code)) {
            ended(current.connection.id)
            return
          }
          setReadError(reason)
        }
      }
      if (active) timer = setTimeout(() => void poll(), 2000)
    }
    void (async () => {
      const handoff = restore.current
      const value = unwrap(await (handoff ? bridge.reconnect({
        connectionId: handoff.connectionId, attachmentId: handoff.resume.attachmentId,
        remainingMs: Math.floor(handoff.resume.deadline - performance.now()),
      }) : attempt ? bridge.reconnect() : bridge.connection()))
      if (!active || departure.current?.confirmed) return
      if (value.state === 'permission_expired' || value.state === 'disconnected') {
        setConnection(value)
        if (value.state === 'permission_expired') expireAccess()
        else setClosed(true)
        return
      }
      current = new RemoteClient(bridge, value, undefined, bootstrap.accountScope)
      if (handoff) {
        restore.current = undefined
        if (!document.hidden && !departure.current?.confirmed && value.capabilities?.includes(desktopResumeCapability) && handoff.resume.deadline > performance.now()) {
          current.pendingDesktop = handoff.resume
        } else {
          setView('overview')
          setError(new RemoteError('remote_resource_changed'))
        }
      }
      liveClient.current = current
      current.start(() => { if (active) ended(value.id) })
      current.onEvent(event => {
        if (active && event.type === 'forwarding_access_changed') {
          setForwardingAccessChecking(true)
          void refresh('inventory')
        }
        if (active && event.type === 'snippets_changed' &&
          (event.value.case !== 'snippetChange' || event.value.value.accessChanged)) {
          setSnippetAccessChecking(true)
          void refresh('inventory')
        }
      })
      setClient(current); setConnection(value)
      await refresh()
      if (active) timer = setTimeout(() => void poll(), 2000)
    })().catch(reason => { if (active && !departure.current?.confirmed) { setConnectionError(reason); setClosed(true) } }).finally(() => {
      if (active) {
        reconnecting.current = false
        restore.current = undefined
        setRestoringDesktop(false); setConnecting(false)
      }
    })
    return () => { active = false; clearTimeout(timer); current?.dispose(); if (liveClient.current === current) { refreshAbort.current?.abort(); liveClient.current = undefined } }
  }, [bridge, refresh, attempt, bootstrap.accountScope, ended])

  const reconnect = () => {
    if (connecting || reconnecting.current) return
    beginReconnect()
  }

  const collapseNarrowResources = () => {
    if (sidebarCollapsed || !window.matchMedia(narrowResourcesQuery).matches) return
    sidebarToggle.current?.focus({ preventScroll: true })
    setSidebarCollapsed(true)
  }

  const open = (session: Session) => {
    if (!tabs.some(tab => tab.id === session.id)) {
      if (tabs.length >= 12) { setError({ code: 'remote_capacity_exceeded' }); return }
      setTabs(previous => [...previous, session])
    }
    setSelected(session.id)
    setView('session')
    collapseNarrowResources()
  }
  const create = async (profileId: string, kind: 'ssh' | 'files' | 'desktop', replace?: string) => {
    if (!client || liveClient.current !== client || busy || closed || connecting) return
    setBusy(true); setError(undefined)
    try {
      const result = await createWorkbenchSession(client, profileId, kind, () => liveClient.current === client)
      if (liveClient.current !== client) return
      if (result.result.case === 'session') {
        const session = result.result.value
        if (replace === undefined) open(session)
        else {
          setTabs(previous => previous.map(tab => tab.id === replace ? session : tab))
          setSelected(previous => previous === replace ? session.id : previous)
        }
      }
      await refresh()
    } catch (reason) {
      if (liveClient.current === client) setError(reason instanceof RemoteError && reason.code === 'remote_resource_changed' ? new RemoteError('remote_connection_setup_changed') : reason)
    } finally { if (liveClient.current === client) setBusy(false) }
  }
  const disconnect = async () => {
    const current = liveClient.current
    if (departure.current || !current && !restoringDesktop) return
    const pending: Departure = {}
    departure.current = pending
    try {
      const disconnected = unwrap(await bridge.disconnect())
      if (departure.current === pending && disconnected) {
        pending.confirmed = true
        setConnectionError(undefined)
        setClosed(true)
      }
    } catch (reason) {
      if (departure.current === pending) setError(reason)
    } finally {
      if (departure.current === pending && !pending.confirmed) {
        departure.current = undefined
        if (pending.ended) ended(pending.ended)
      }
    }
  }
  const endSession = async (session: Session) => {
    if (!client) return
    try {
      await client.request({ operation: { case: 'session', value: { action: 'close', operationId: crypto.randomUUID(), sessionId: session.id, generation: session.generation } } })
      if (liveClient.current === client) await refresh()
    } catch (reason) { if (liveClient.current === client) setError(reason) }
  }
  const resources = useMemo(() => remoteResources(inventory, hostSort), [inventory, hostSort])
  const name = (session: Session) => resources.sessionHost(session)?.connections.find(profile => profile.kind === session.kind && profile.id === session.profileId)?.name || session.name || session.id
  const stats = connection?.stats
  const zh = bootstrap.language.startsWith('zh')
  const path = closed ? copy.disconnected : connection?.state === 'recovering' ? copy.recovering : stats?.path === 'relay' ? copy.relay : stats?.path === 'direct' ? copy.direct : connecting ? copy.connecting : copy.connected
  const ready = !closed && !connecting && connection?.state === 'connected'
  const observation = useRemoteObservation(closed ? undefined : client, tabs, inventory, ready, bootstrap.theme, copy, connection?.capabilities)
  const readMessage = remoteErrorText(copy, readError)
  const forwardingAvailable = inventory?.forwardingEnabled === true && connection?.capabilities?.includes(forwardingCapability) === true
  const noteForwardRuntime = useMemo(() => client && remoteNoteForwarding(client), [client])
  useEffect(() => {
    if (!client || !noteForwardRuntime) return
    return client.onEvent(event => {
      if (event.type === 'forwarding_access_changed') noteForwardRuntime.invalidate()
    })
  }, [client, noteForwardRuntime])
  const policyRevision = inventory?.revision
  useLayoutEffect(() => {
    noteForwardRuntime?.invalidate()
  }, [closed, forwardingAvailable, policyRevision, noteForwardRuntime])
  const notesAvailable = connection?.capabilities?.includes('notes-v1') === true
  const snippetsGranted = connection?.capabilities?.includes(snippetsCapability) === true &&
    (inventory?.snippetAccess === 'read' || inventory?.snippetAccess === 'manage')
  const availableTools: Record<RemoteWorkbenchTool, boolean> = {
    desktop: connection?.capabilities?.includes('host-desktop-v1') === true,
    coding: connection?.capabilities?.some(cap => cap === 'coding_workbench_v1' || cap === 'coding_management_v1') === true,
    agent: Boolean(renderAgent),
    notes: notesAvailable,
    snippets: snippetsGranted,
    automation: connection?.capabilities?.includes(automationCapability) === true &&
      (inventory?.automation === 'manage' || inventory?.automation === 'run'),
    forwarding: forwardingAvailable,
  }
  useEffect(() => {
    if (ready && inventory && inventory.automation !== 'manage') {
      automationMemory.draft = undefined
      setDirtyScope(undefined)
    }
    if (ready && inventory && !availableTools.automation) {
      automationMemory.run = undefined
      automationMemory.pending = undefined
    }
  }, [ready, inventory, automationMemory, availableTools.automation])
  const activeView = view === 'overview' || view === 'session' || availableTools[view] ? view : 'overview'
  const forwardingActive = activeView === 'forwarding' && !closed
  const notesActive = activeView === 'notes' && !closed
  const snippetsActive = activeView === 'snippets' && !closed
  const codingRecovering = activeView === 'coding' && !closed && connection?.state === 'recovering'

  const navigate = (destination: Exclude<RemoteWorkbenchView, 'session'>) => {
    if (destination !== 'overview') {
      if (!availableTools[destination]) return
      setVisitedTools(previous => previous.has(destination) ? previous : new Set([...previous, destination]))
    }
    setView(destination)
    collapseNarrowResources()
  }
  const openAgent = () => navigate('agent')
  const openDeviceDesktop = availableTools.desktop ? () => navigate('desktop') : undefined
  const showResources = (tab: RemoteResourceTab) => {
    setResourceTab(tab)
    setSidebarCollapsed(false)
  }
  const noteForwarding = forwardingAvailable && !forwardingAccessChecking && !closed && inventory && noteForwardRuntime &&
    connection?.capabilities?.includes('notes-v1') && connection.capabilities.includes(noteForwardingCapability)
    ? {runtime: noteForwardRuntime, device: bootstrap.deviceName, remote: true, canWrite: ready,
      openTask: (id?: string) => {
        setForwardingTask({id: id ?? '', connection: connection.id, policy: inventory.revision})
        navigate('forwarding')
      }}
    : undefined
  const media = activeView === 'desktop' ? mediaDetails.host : activeView === 'session' ? mediaDetails[selected] : undefined
  const currentMedia = ready && media?.connectionId === connectionId ? media : undefined
  const desktopViewing = currentMedia?.phase === 'viewing'
  const desktopControlling = currentMedia?.controlling === true
  useEffect(() => {
    if (connectionId && connectionGeneration) bridge.reportDesktopActivity?.(connectionId, connectionGeneration, { viewing: desktopViewing, controlling: desktopControlling })
  }, [bridge, connectionId, connectionGeneration, desktopViewing, desktopControlling])

  const [transferOpen, setTransferOpen] = useState<string>()
  const [transferStatus, setTransferStatus] = useState<RemoteConnectionStatusState>()
  const transferBridge = bridge.remoteFileTransfer
  const canTransfer = !!transferBridge && !!connection?.capabilities?.includes(remoteFileTransferCapability)
  useEffect(() => transferBridge ? bridge.connectionStatus?.(setTransferStatus) : undefined, [bridge, transferBridge])
  const transferKey = connection && `${bootstrap.generation}/${connection.id}/${connection.scope.generation}`
  const transferVisible = !!transferKey && transferOpen === transferKey
  const transferActivity = !transferStatus?.stale && transferStatus?.snapshot?.generation === bootstrap.generation
    ? transferStatus.snapshot.connections.find(row => row.connection_id === connection?.id && row.connection_generation === connection?.scope.generation)?.transfer_activity
    : undefined

  return <ConfigProvider tooltip={tooltipConfig} select={selectConfig}><NoteForwardContext.Provider value={noteForwarding}>
    <DirectTransferContext.Provider value={canTransfer && ready && transferKey ? {
      open: () => setTransferOpen(transferKey), expanded: transferVisible, activity: transferActivity,
    } : undefined}><div className={styles.workbench}>
    {observation.observers}
    <header ref={header} className={styles.header} data-window-chrome={bridge.windowControls ? bootstrap.platform === 'darwin' ? 'macos' : 'custom' : undefined}>
      <Tooltip title={sidebarCollapsed ? copy.showSidebar : copy.hideSidebar} trigger={['hover', 'focus']}><PanelToggleButton ref={sidebarToggle} side="left" expanded={!sidebarCollapsed} className={styles['sidebar-toggle']}
        aria-label={sidebarCollapsed ? copy.showSidebar : copy.hideSidebar} aria-controls="remote-resources"
        onClick={() => setSidebarCollapsed(value => !value)} /></Tooltip>
      <div className={styles.identity}><span className={styles['device-icon']}><Monitor size={19} /></span><div><strong title={bootstrap.deviceName}>{bootstrap.deviceName}</strong><small>{copy.title}</small></div></div>
      <div className={styles['header-actions']}>
        <DirectTransferAction compact={workbenchWidth < 920} />
        <NoteForwardMonitor showPending />
        {client && ready ? <RemoteRetainedFiles client={client} copy={copy} localTasks={localTasks} changed={() => void refresh()} getContainer={() => content.current ?? document.body} /> : null}
        <RemoteConnectionStatus connection={connection} media={currentMedia} ready={ready} closed={closed} path={path} copy={copy} zh={zh} />
        <span className={styles.divider} />
        <Tooltip title={copy.reconnect}><Button type="text" icon={<RefreshCw size={16} />} aria-label={copy.reconnect} loading={connecting} disabled={!closed && connection?.state !== 'recovering'} onClick={reconnect} /></Tooltip>
        <Tooltip title={copy.disconnectHint}><Button className={styles.disconnect} aria-label={copy.disconnect} icon={<Unplug size={15} />} disabled={closed || connecting} onClick={() => void disconnect()}><span className={styles['disconnect-label']}>{copy.disconnect}</span></Button></Tooltip>
      </div>
      {bridge.windowControls && bootstrap.platform !== 'darwin' ? <RemoteWindowControls bridge={bridge} onError={setError} /> : null}
    </header>
    <div ref={content} className={styles.body} data-resources-visible={!sidebarCollapsed}>
      <div className={styles['resources-slot']}>
        <RemoteWorkbenchSidebar resources={resources} onHostSort={setHostSort} hidden={sidebarCollapsed} copy={copy} tab={resourceTab} filters={filters} icons={ready ? client?.hostIcons : undefined}
          deviceName={bootstrap.deviceName} openDeviceDesktop={openDeviceDesktop}
          selectedSession={activeView === 'session' ? selected : undefined} ready={ready} creating={busy} refreshEnabled={Boolean(client && !closed)}
          refreshing={refreshing} inventoryLoading={!inventory && (connecting || refreshing)}
          onTabChange={setResourceTab} onFilterChange={(tab, value) => setFilters(previous => ({ ...previous, [tab]: value }))}
          refresh={() => void refresh()} name={name} open={open} end={session => void endSession(session)} create={(id, kind) => void create(id, kind)}>
          <RemoteSidebarNavigation active={activeView} available={availableTools} ready={ready} hidden={sidebarCollapsed} copy={copy} navigate={navigate} />
        </RemoteWorkbenchSidebar>
      </div>
      {resizeResources && <SidebarResizeHandle controls="remote-resources" resize={resourcesResize} />}
      <main className={styles.main} aria-label={copy.title} inert={resourcePageVisible || codingRecovering || undefined}>
        {client && notesAvailable && visitedTools.has('notes') && !closed && <RemoteNotesWorkspace
          key={`${client.connection.id}:${client.connection.scope.generation}:${inventory?.revision ?? ''}`}
          client={client} copy={copy} contextName={bootstrap.deviceName} active={notesActive} connected={ready} />}
        {snippetsActive && (!ready || snippetAccessChecking) &&
          <div className={styles.loading} role="status"><Spin />{copy.loadingResources}</div>}
        {ready && client && snippetsGranted && !snippetAccessChecking && visitedTools.has('snippets') && <RemoteSnippetsWorkspace
          key={[client.connection.id, client.connection.scope.generation, inventory?.revision].join(':')}
          client={client} copy={copy} deviceName={bootstrap.deviceName} active={snippetsActive} manage={inventory?.snippetAccess === 'manage'} />}
        {activeView === 'automation' && !closed && (ready && client && inventory ? <RemoteWorkflowWorkspace
          key={[automationScope.key, client.connection.id, client.connection.scope.generation, inventory.automation, inventory.revision].join(':')}
          client={client} inventory={inventory} deviceName={bootstrap.deviceName} memory={automationMemory} onDirtyChange={onWorkflowDirty}
          onViewDesktop={id => {
            const session = inventory.sessions.find(item => item.kind === 'desktop' && item.id === id &&
              !['closed', 'stopping', 'failed'].includes(item.state))
            if (!session) throw new RemoteError('remote_resource_changed')
            open(session)
          }} /> : <RemoteWorkflowLoading />)}
        {forwardingActive && forwardingAccessChecking && <div className={styles.loading} role="status"><Spin size="large" />{copy.loadingResources}</div>}
        {client && inventory && forwardingAvailable && !forwardingAccessChecking && visitedTools.has('forwarding') && !closed && <RemoteForwarding
          key={`${client.connection.id}:${client.connection.scope.generation}:${inventory.revision}`} client={client} deviceName={bootstrap.deviceName}
          taskIntent={forwardingTask?.connection === client.connection.id && forwardingTask.policy === inventory.revision ? forwardingTask : undefined}
          onTaskIntentHandled={() => setForwardingTask(undefined)}
          active={forwardingActive} connected={ready} policyRevision={inventory.revision} copy={copy} />}
        {client && visitedTools.has('agent') && renderAgent && !closed ? <div className={styles['agent-surface']} hidden={activeView !== 'agent'}>{renderAgent(client, activeView === 'agent', quote)}</div> : null}
        {forwardingActive || notesActive || snippetsActive || activeView === 'automation' && !closed ? null : activeView === 'coding' && (ready || codingRecovering) && client ? <RemoteCodingWorkspace key={JSON.stringify([bootstrap.generation, client.connection.id])} client={client} accountScope={bootstrap.generation} /> : activeView === 'agent' && !closed ? null : closed ? <RemoteConnectionPanel
          state={connectionError ? 'failed' : 'idle'} title={connectionError && !isExpiredAccess(connectionError) ? copy.connectionFailed : copy.disconnected}
          message={connectionError ? remoteErrorText(copy, connectionError) : copy.disconnectHint}
          details={connectionError instanceof RemoteError && <RemoteFailureDetails zh={zh} code={connectionError.code} />}>
          <Button type="primary" icon={<RefreshCw size={15} />} loading={connecting} onClick={reconnect}>{copy.reconnect}</Button>
        </RemoteConnectionPanel> : !client || connecting && !inventory ? <RemoteConnectionPanel state="busy"
          title={restoringDesktop ? copy.recovering : client ? copy.loadingResources : zh ? '正在连接设备' : 'Connecting to device'}
          message={restoringDesktop ? (zh ? '连接恢复后将自动返回原桌面。' : 'Your desktop will reopen when the connection is restored.') : bootstrap.deviceName}>
          {restoringDesktop && <Button onClick={() => void disconnect()}>{copy.cancel}</Button>}
        </RemoteConnectionPanel> : !inventory && readError ? <RemoteConnectionPanel state="failed" title={copy.resourcesFailed} message={readMessage}
          details={readError instanceof RemoteError && <RemoteFailureDetails zh={zh} code={readError.code} />}>
          <Button type="primary" icon={<RefreshCw size={15} />} loading={refreshing} onClick={() => void refresh()}>{copy.refresh}</Button>
        </RemoteConnectionPanel> : activeView === 'desktop' ? <RemoteHostDesktop onMediaDetails={mediaChanged} key={connection?.id} client={client} active={ready || connection?.state === 'recovering' && !!client.activeDesktop} /> : activeView === 'session' && tabs.length ?
          <RemoteSessionPanels observation={observation.tools} onMediaDetails={mediaChanged} onQuote={inventory?.agentEnabled && renderAgent ? (session, text) => { setQuote({ key: Date.now(), text, sessionId: session.id, capturedAt: new Date().toISOString() }); openAgent() } : undefined}
            key={connection?.id} connected={ready} client={client} tabs={tabs} selected={selected} inventory={inventory} localTasks={localTasks} copy={copy} theme={bootstrap.theme} name={name}
            terminalToolsAvailable={!resourcePageVisible} snippetsAvailable={snippetsGranted && !snippetAccessChecking}
            reconnecting={busy} reconnect={session => void create(session.profileId, session.kind === 'desktop' ? 'desktop' : session.kind === 'ssh' ? 'ssh' : 'files', session.id)}
            select={setSelected} close={id => { const remaining = tabs.filter(tab => tab.id !== id); setTabs(remaining); if (id === selected) setSelected(remaining[remaining.length - 1]?.id ?? ''); if (!remaining.length) setView('overview') }} changed={() => void refresh()} /> :
          <RemoteOverview resources={resources} icons={ready ? client.hostIcons : undefined} copy={copy} deviceName={bootstrap.deviceName} filters={filters} disabled={busy || !ready} name={name} open={open}
            create={(id, kind) => void create(id, kind)} showResources={showResources} openAgent={renderAgent ? openAgent : undefined}
            openDeviceDesktop={openDeviceDesktop} />}
      </main>
    </div>
    <RemoteFeedbackStack inline>
      {error ? <RemoteFeedback message={remoteErrorText(copy, error)} closeLabel={copy.close} onClose={() => setError(undefined)} action={error instanceof RemoteError && error.uncertain && client && !closed ? <Button size="small" aria-label={copy.refresh} loading={refreshing} onClick={() => void refresh()}>{copy.refresh}</Button> : undefined} /> : null}
      {readError && (inventory || activeView === 'agent') && !closed ? <RemoteFeedback message={inventory && (isTransientRemoteReadError(readError) || readMessage === copy.error) ? copy.syncUnavailable : readMessage} action={<Button size="small" aria-label={copy.refresh} loading={refreshing} onClick={() => void refresh()}>{copy.refresh}</Button>} /> : null}
    </RemoteFeedbackStack>
    {client && !closed ? <RemoteTransfers client={client} tasks={inventory?.transfers ?? []} localTasks={localTasks} operations={inventory?.operations ?? []} sessions={inventory?.sessions ?? []} copy={copy} changed={() => void refresh()} /> : null}
    {transferVisible && transferBridge && connection && canTransfer && <RemoteFileTransferPanel
      key={`${connection.id}/${connection.scope.generation}`} bridge={transferBridge} peer={bootstrap.deviceName}
      parent={{ generation: bootstrap.generation, connection_id: connection.id, connection_generation: connection.scope.generation }}
      onClose={() => setTransferOpen(undefined)} />}
    <footer className={styles.footer}>
      <span><ShieldCheck size={12} />{ready ? copy.encrypted : path}</span>
      <div className={styles['footer-metrics']}>
        <span title={copy.sendRate}><ArrowUp size={12} />{ready && stats?.send_bytes_per_second !== undefined ? `${formatBytes(stats.send_bytes_per_second)}/s` : '—'}</span>
        <span title={copy.receiveRate}><ArrowDown size={12} />{ready && stats?.receive_bytes_per_second !== undefined ? `${formatBytes(stats.receive_bytes_per_second)}/s` : '—'}</span>
        <span>{copy.sessions}<strong>{inventory?.sessions.length ?? 0}</strong></span>
      </div>
    </footer>
  </div></DirectTransferContext.Provider></NoteForwardContext.Provider></ConfigProvider>
}
