import { desktopUpdateBridge, localSettingsGateway } from '#app/data-runtime'
import { useSettingsModule } from '#entities/settings'
import { NotificationControl } from '#app/notification-runtime'
import type { NotificationTarget } from '#entities/notification'
import type { CloudTab, CloudAuthorizationTarget, RemoteAccessLocation } from '#common/contracts'
import { DesktopPermissionReminder, RemoteConnectionDropdown } from '#features/remote-control'
import { DeviceSharingControl } from '#features/device-sharing'
import { useCloudSubscription } from './model/useCloudSubscription'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import { App as AntdApp, Button } from 'antd'
import { CodeXml } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { TermousUiProvider } from '#app/ui-runtime'
import { AppShell } from '#app/app-shell'
import { AppExitDialog } from './AppExitDialog'
import { AppSearchDialog, AppSearchTrigger } from '#features/app-search'
import { useNoteSearchNavigation } from './model/useNoteSearchNavigation'
import { ConfirmDialog, termousNotificationClassName } from '#shared/ui'
import { HostsPage, type HostsPageProps } from '#pages/hosts'
import { AgentPage } from '#pages/agent'
import { AuditPage } from '#pages/audit'
import { CodingAgentPage } from '#pages/coding-agent'
import { useCodingWorkbenchInbox } from '#features/coding-agent'
import type { InboxTarget } from '#common/coding-workbench'
import { projectAgentDesktopReferences } from './model/agentDesktopReferences.ts'
import { useAgentWorkflowReferences } from './model/useAgentWorkflowReferences.ts'
import { useStorageStatus } from './model/useStorageStatus.ts'
import {
  selectFileSessionForNavigation,
  selectFileSessionNavigationTarget,
} from '#entities/file'
import {
  selectCompanionSFTPFileAccessProfile,
} from '#entities/file-access-profile'
import {
  isForwardRestartCompleted,
  type ForwardTemporaryIntent,
} from '#features/forwards'
import {
  useSSHProfileReachability,
  type HostAccessWorkspaceGateway,
  type HostProvisionGateway,
} from '#features/host-access'
import { GlobalFileSearchRuntimeProvider } from '#features/remote-file'
import { FileSystemClipboardNotification } from '#features/files'
import { ProductTourGuide, type ProductTourStep } from '#features/product-tour'
import { DirectoryMountProvider } from '#features/mounts'
import { MountsPage } from '#pages/mounts'
import { useMountManagement } from './model/useMountManagement'
import { ForwardsPage, type ForwardsPageProps } from '#pages/forwards'
import { RemoteDesktopPage } from '#pages/remote-desktop'
import { SettingsDialog, type SettingsPageTabKey } from '#pages/settings'
import { AccountAuthDialog, AccountPage } from '#pages/account'
import { AccountApprovalCoordinator, useCloudProfile } from '#features/cloud-account'
import { useAccountWelcome } from './model/useAccountWelcome'
import { snippetToInput } from '#entities/snippet'
import { SnippetsPage, type SnippetsPageProps } from '#pages/snippets'
import { ConnectedNotesLibrary } from './ui/ConnectedNotesLibrary'
import { NoteNavigation, NoteForwardNavigation, NoteForwardContext, NoteForwardMonitor, NoteForwardRuntime, watchLocalNoteChanges, type NoteEditorRequest, type NoteLibraryIntent, type NoteReference } from '#entities/note'
import { buildNoteResources } from './model/noteResources'
import { VaultPage } from '#pages/vault'
import {
  HostKeyCoordinator,
  LocalConnectionsSettings,
  type HostLauncherData,
  type HostLauncherIntent,
  type HostManagementEntryTarget,
} from '#features/hosts'
import { WorkbenchPage, type WorkbenchPageProps } from '#widgets/workbench'
import { TransferRuntimeProvider } from '#app/transfer-runtime'
import { useTermousData } from '#app/data-runtime'
import { TerminalRuntimeProvider, type TerminalAIReferenceSelection } from '#features/terminal'
import { RemoteDesktopRuntimeProvider } from '#features/remote-desktop'
import { RemoteDesktopConnectionCoordinator } from '#widgets/remote-desktop-workspace'
import { CommandDispatchRuntimeProvider } from '#features/command-dispatch'
import { McpAccessRuntimeProvider, McpApprovalCoordinator } from '#features/mcp-access'
import {
  ShortcutRuntimeProvider,
  ShortcutWindowAdapter,
} from '#app/shortcut-runtime'
import {
  UpdateRuntimeProvider,
  UpdateRuntimeSummaryReporter,
} from '#app/update-runtime'
import { readDevelopmentUpdateSimulation } from '#app/update-simulation-slot'
import { useUpdateRuntime } from '#features/update'
import { usePersistentBooleanState } from '#shared/hooks'
import { getTermousBridge } from '#shared/bridge'
import type {
  AppLanguage as Language,
  AppTheme as ThemeMode,
  CoreFatalEvent,
  TerminalFont,
  TrayCommand,
  TrayMenuState,
} from '#common/contracts'
import type { CodeSnippet, CodeSnippetGroup, CodeSnippetInput } from '#entities/snippet'
import {
  assignAgentLaunchIntentKey,
  type AgentLaunchIntent,
  type AgentLaunchRequest,
  type AgentReferenceTargetsSnapshot,
  type AgentConnectionResourceReference,
  type AgentConnectionResourceState,
  type AgentReferenceTarget,
} from '#entities/agent'
import { buildTerminalReferenceLaunch, projectTerminalAIReferenceSnapshot } from './model/agentTerminalReference.ts'
import { buildConnectionReferenceLaunch, projectAgentFileResources, projectConnectionReferenceSnapshot } from './model/agentConnectionReference.ts'
import type { ConnectionProxy, ConnectionProxyInput } from '#entities/connection-proxy'
import type { CredentialInput, CredentialView } from '#entities/credential'
import type { ForwardEvent } from '#entities/forward'
import type { HostGroup, HostIcon, HostIconReorderItem } from '#entities/host'
import type { GroupReorderItem, NavigationTarget, PageKey } from '#shared/model'
import type { LocalShell, Session, SessionSnapshotEvent } from '#entities/session'
import styles from './App.module.scss'
import {
  canCommitFilesBookmarkManagementRequest,
  consumeFilesBookmarkManagementIntent,
  FilesPage,
  type FilesBookmarkManagementIntent,
  type FilesBookmarkManagementRequest,
  type FilesPageProps,
} from '#pages/files'
import { FilesWorkspaceRuntimeProvider } from '#widgets/files-workspace'
import { useFileSessionCoordinator } from './model/useFileSessionCoordinator'
import { useRealtimeStatusSubscriptions } from './model/useRealtimeStatusSubscriptions'
import { useSessionSnapshotSubscription } from './model/useSessionSnapshotSubscription'
import { projectAgentSSHResources } from './model/projectAgentSSHResources.ts'
import { projectAgentSlashCandidates } from './model/projectAgentSlashCandidates.ts'
import { useFileSessionSnapshotSubscription } from './model/useFileSessionSnapshotSubscription'
import { useDesktopBridgeRuntime } from './model/useDesktopBridgeRuntime'
import { useSystemClipboardRuntime } from './model/useSystemClipboardRuntime'
import { CoreFatalDialog } from './CoreFatalDialog'
import { ConnectionLauncherRuntimeBridge } from './ConnectionLauncherRuntimeBridge.tsx'

const APP_THEME_STORAGE_KEY = 'termous.ui.theme.v1'
const developmentUpdateSimulation = readDevelopmentUpdateSimulation()

function App() {
  useSystemClipboardRuntime()
  const { i18n } = useTranslation()
  const updateBridge = useMemo(() => desktopUpdateBridge(getTermousBridge()) ?? developmentUpdateSimulation?.mainBridge ?? null, [])
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme)
  const language: Language = i18n.resolvedLanguage?.startsWith('zh') ? 'zh-CN' : 'en-US'

  useLayoutEffect(() => {
    document.body.dataset.termousMainSurface = 'true'
    return () => {
      delete document.body.dataset.termousMainSurface
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem(APP_THEME_STORAGE_KEY, theme)
    } catch {
      // 本地镜像仅用于避免启动首帧闪烁，写入失败不影响后端持久化设置。
    }
  }, [theme])

  return (
    <TermousUiProvider language={language} theme={theme}>
      <UpdateRuntimeProvider
        bridge={updateBridge}
      >
        <AppContent theme={theme} setTheme={setTheme} />
      </UpdateRuntimeProvider>
    </TermousUiProvider>
  )
}

function AppContent({ theme, setTheme }: { theme: ThemeMode; setTheme: Dispatch<SetStateAction<ThemeMode>> }) {
  const { t } = useTranslation()
  const { notification } = AntdApp.useApp()
  const { gateways, runtimeConfigReady, data, initializing, apiReady, error, activeSession, forwardErrorEvent, fileSessionClosures, actions } = useTermousData()
  const mounts = useMountManagement(gateways.mounts, apiReady)
  useStorageStatus(gateways.runtime, apiReady)
  const hostIconSHAByID = useMemo(
    () => new Map(data.hostIcons.map((icon) => [icon.id, icon.sha256])),
    [data.hostIcons],
  )
  const getHostIconUrl = useCallback(
    (iconId: string) => gateways.hosts.hostIconFileUrl(iconId, hostIconSHAByID.get(iconId)),
    [gateways.hosts, hostIconSHAByID],
  )
  const createCredentialGateway = useCallback(
    () => Promise.resolve(gateways.credentials),
    [gateways.credentials],
  )
  const updateRuntime = useUpdateRuntime()
  const notifiedForwardFailuresRef = useRef(new Set<string>())
  const notifiedForwardRuntimeErrorsRef = useRef(new Map<string, string>())
  const showActionError = useCallback((actionError: unknown) => {
    notification.error({
      title: t('app.error'),
      description: actionError instanceof Error ? actionError.message : t('app.error'),
      duration: 5,
      role: 'alert',
      className: termousNotificationClassName,
    })
  }, [notification, t])
  const {
    displayedFileSessions,
    activeFileSession,
    closingFileSessionIds,
    activateFileSession,
    connectAndActivateFileSession,
    closeFileSession,
    restartFileSession,
  } = useFileSessionCoordinator({
    fileSessions: data.fileSessions,
    fileSessionClosures,
    connectFileSession: actions.connectFileSession,
    closeFileSession: actions.closeFileSession,
    supersedeFileSessionRecovery: actions.supersedeFileSessionRecovery,
    onCloseError: showActionError,
  })
  const forwardEventsUrl = useCallback(
    () => gateways.forwards.forwardEventsUrl(),
    [gateways.forwards],
  )
  const hostReachabilityEventsUrl = useCallback(
    () => gateways.hosts.hostReachabilityEventsUrl(),
    [gateways.hosts],
  )
  const snippetEventsUrl = useCallback(
    () => gateways.snippets.snippetEventsUrl(),
    [gateways.snippets],
  )
  const sessionEventsUrl = useCallback(
    () => gateways.sessions.sessionEventsUrl(),
    [gateways.sessions],
  )
  const fileSessionEventsUrl = useCallback(
    () => gateways.fileSessions.fileSessionSnapshotsUrl(),
    [gateways.fileSessions],
  )
  const [sessionSnapshotReady, setSessionSnapshotReady] = useState(false)
  const applyAgentAwareSessionSnapshot = useCallback((
    event: SessionSnapshotEvent,
    generation: number,
  ) => {
    actions.applySessionSnapshot(event, generation)
    setSessionSnapshotReady(true)
  }, [actions])
  useRealtimeStatusSubscriptions({
    enabled: apiReady,
    forwardEventsUrl,
    hostReachabilityEventsUrl,
    snippetEventsUrl,
    onForwardEvent: actions.updateForward,
    reloadForwards: actions.reloadForwardsSilent,
    reloadSnippets: actions.reloadSnippetsSilent,
    resetSnippetEventCursor: actions.resetSnippetEventCursor,
    onHostReachabilityEvent: actions.updateHostReachability,
  })
  useSessionSnapshotSubscription({
    enabled: apiReady,
    eventsUrl: sessionEventsUrl,
    onSnapshot: applyAgentAwareSessionSnapshot,
    onAwaitingSnapshot: () => setSessionSnapshotReady(false),
  })
  useFileSessionSnapshotSubscription({
    enabled: apiReady,
    eventsUrl: fileSessionEventsUrl,
    onSnapshot: actions.applyFileSessionSnapshot,
  })
  const cloudStatus = useSyncExternalStore(gateways.cloud.subscribeStatus, gateways.cloud.getStatus)
  const cloudProfile = useCloudProfile(gateways.cloud, cloudStatus?.generation ?? '', apiReady && cloudStatus?.authenticated ? cloudStatus.user_id : undefined)
  const { pending: accountWelcomePending, complete: completeAccountWelcome } = useAccountWelcome(cloudStatus?.authenticated === true)
  const [page, setCurrentPage] = useState<PageKey>('workbench')
  const [accountAuthOpen, setAccountAuthOpen] = useState(accountWelcomePending)
  const [accountAuthBusy, setAccountAuthBusy] = useState(false)
  const accountAfterAuthentication = useRef(false)
  const closeAccountAuth = useCallback(() => {
    accountAfterAuthentication.current = false
    setAccountAuthOpen(false)
    completeAccountWelcome()
  }, [completeAccountWelcome])
  useEffect(() => {
    if (page === 'account' && cloudStatus && !cloudStatus.authenticated) {
      setCurrentPage('workbench')
      setAccountAuthOpen(true)
    }
  }, [cloudStatus, page])
  const [hostNavigationBlocked, setHostNavigationBlocked] = useState(false)
  const hostNavigationBlockedRef = useRef(false)
  const noteSavingRef = useRef(false)
  const handleNoteBusy = useCallback((busy: boolean) => { noteSavingRef.current = busy }, [])
  const settingsBoundary = useRef({ dirty: false, busy: false })
  const [settingsDirty, setSettingsDirty] = useState(false)
  const [settingsBusy, setSettingsBusy] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const handleSettingsDirtyChange = useCallback((dirty: boolean) => {
    settingsBoundary.current.dirty = dirty
    setSettingsDirty(dirty)
  }, [])
  const handleSettingsBusyChange = useCallback((busy: boolean) => {
    settingsBoundary.current.busy = busy
    setSettingsBusy(busy)
  }, [])
  const handleHostNavigationBlockedChange = useCallback((blocked: boolean) => {
    hostNavigationBlockedRef.current = blocked
    setHostNavigationBlocked(blocked)
  }, [])
  const setPage = useCallback((nextPage: PageKey) => {
    // 主机提交和凭据弹窗持有导航锁，异步连接回调需要等待释放。
    if (hostNavigationBlockedRef.current || settingsBoundary.current.busy || settingsBoundary.current.dirty || (nextPage !== 'notes' && noteSavingRef.current)) return
    if (nextPage !== 'account') completeAccountWelcome()
    setCurrentPage(nextPage)
  }, [completeAccountWelcome])
  const completeAccountAuth = useCallback(() => {
    const openAccount = accountAfterAuthentication.current
    closeAccountAuth()
    if (openAccount) setPage('account')
  }, [closeAccountAuth, setPage])
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsPageTabKey>('general')
  const [codingAgentSettingsVersion, setCodingAgentSettingsVersion] = useState(0)
  const [vaultDirty, setVaultDirty] = useState(false)
  const [hostsDirty, setHostsDirty] = useState(false)
  const [snippetsDirty, setSnippetsDirty] = useState(false)
  const [noteResourceIntent, setNoteResourceIntent] = useState<NoteLibraryIntent>()
  const [noteForwardId, setNoteForwardId] = useState('')
  const [noteForwardTaskId, setNoteForwardTaskId] = useState('')
  const noteForwardRuntime = useMemo(() => new NoteForwardRuntime({
    preview: source => gateways.notes.previewForward(source),
    start: (source, version, operation) => gateways.notes.startForward(source, version, operation),
    stop: async (id, operation) => {
      await gateways.forwards.stopForward(id)
      return {operation_id: operation, instance_id: id}
    },
    receipt: async (operation, action) => action === 'start' ? gateways.notes.forwardReceipt(operation) : undefined,
    task: id => gateways.forwards.getForward(id),
  }), [gateways.notes, gateways.forwards])
  const [noteEpoch, setNoteEpoch] = useState(0)
  useEffect(() => watchLocalNoteChanges(() => setNoteEpoch(value => value + 1)), [])
  const noteResources = useMemo(() => buildNoteResources({
    hostAssets: data.hostAssets, sshAccessProfiles: data.sshAccessProfiles, fileAccessProfiles: data.fileAccessProfiles,
    remoteDesktopProfiles: data.remoteDesktopProfiles, forwardProfiles: data.forwardProfiles,
  }), [data.hostAssets, data.sshAccessProfiles, data.fileAccessProfiles, data.remoteDesktopProfiles, data.forwardProfiles])
  const accessCatalogVersion = useMemo(() => JSON.stringify([
    data.hostAssets.map(host => [host.id, host.name]),
    data.sshAccessProfiles.map(profile => [profile.id, profile.host_id, profile.name]),
    data.fileAccessProfiles.map(profile => [profile.id, profile.host_id, profile.name, profile.engine]),
    data.remoteDesktopProfiles.map(profile => [profile.id, profile.host_id, profile.name, profile.protocol]),
  ]), [data.hostAssets, data.sshAccessProfiles, data.fileAccessProfiles, data.remoteDesktopProfiles])
  const [workflowDirty, setWorkflowDirty] = useState(false)
  const [workflowDetached, setWorkflowDetached] = useState(false)
  const workflowNavigationBlocked = page === 'remote-desktop' && workflowDirty && !workflowDetached
  const [workflowResetKey, setWorkflowResetKey] = useState(0)
  const [remoteDesktopOpened, setRemoteDesktopOpened] = useState(page === 'remote-desktop')
  useEffect(() => { if (page === 'remote-desktop') setRemoteDesktopOpened(true) }, [page])
  const [pendingPage, setPendingPage] = useState<PageKey | null>(null)
  const navigationResultRef = useRef<((accepted: boolean) => void) | undefined>(undefined)
  const [agentDetached, setAgentDetached] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistentBooleanState('termous.ui.sidebarCollapsed.v1', false)
  const smoothScroll = useSettingsModule('terminal_local', { gateway: localSettingsGateway })
  const localConnectionBinding = useSettingsModule('local_connections', { gateway: runtimeConfigReady ? gateways.settings : null })
  const bindingHostId = localConnectionBinding.snapshot?.value.host_id
  const localHostId = typeof bindingHostId === 'string' && bindingHostId ? bindingHostId : undefined
  const sshSmoothScrollEnabled = smoothScroll.snapshot?.value.ssh_smooth_scroll === true
  const [selectedHostId, setSelectedHostId] = useState('')
  const [filesBookmarkManagementIntent, setFilesBookmarkManagementIntent] =
    useState<FilesBookmarkManagementIntent | null>(null)
  const nextFilesBookmarkManagementIntentIdRef = useRef(0)
  const filesBookmarkManagementRequestRef =
    useRef<FilesBookmarkManagementRequest | null>(null)
  const pageRef = useRef(page)
  const sessionsRef = useRef(data.sessions)
  pageRef.current = page
  sessionsRef.current = data.sessions
  const [hostLauncherState, setHostLauncherState] = useState<{
    open: boolean
    instanceKey: number
    intent: HostLauncherIntent
  }>({
    open: false,
    instanceKey: 0,
    intent: 'terminal',
  })
  const [hostEntryIntent, setHostEntryIntent] = useState<HostsPageProps['entryIntent']>(null)
  const nextHostEntryIntentKeyRef = useRef(0)
  const [hostAccessIntent, setHostAccessIntent] = useState<{
    key: number
    hostId: string
  } | null>(null)
  const nextHostAccessIntentKeyRef = useRef(0)
  const [forwardTemporaryIntent, setForwardTemporaryIntent] =
    useState<ForwardTemporaryIntent | null>(null)
  const nextForwardTemporaryIntentKeyRef = useRef(0)
  const [notificationSessionId, setNotificationSessionId] = useState<string>()
  const [notificationTransferId, setNotificationTransferId] = useState<string>()
  const [notificationApprovalId, setNotificationApprovalId] = useState<string>()
  const [agentLaunchIntent, setAgentLaunchIntent] = useState<AgentLaunchIntent | null>(null)
  const nextAgentLaunchIntentKeyRef = useRef(0)
  const agentLaunchPendingRef = useRef(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [productTourRequestKey, setProductTourRequestKey] = useState(0)
  const [productTourGuided, setProductTourGuided] = useState(false)
  const [productTourDesktopIntent, setProductTourDesktopIntent] = useState<{ key: number; view: 'desktops' | 'workflow'; workflowView?: 'scripts' | 'runs' }>()
  const productTourDesktopSequence = useRef(0)
  const handleProductTourSessionChange = useCallback((guided: boolean) => {
    setProductTourGuided(guided)
    if (!guided) setProductTourDesktopIntent(undefined)
  }, [])
  const [hostKeyApprovalBlocking, setHostKeyApprovalBlocking] = useState(false)
  const [desktopConnectionBlocking, setDesktopConnectionBlocking] = useState(false)
  const [activeRemoteDesktopCount, setActiveRemoteDesktopCount] = useState(0)
  const [agentRuntimeSummary, setAgentRuntimeSummary] = useState({
    agentRunCount: 0,
    snapshotComplete: false,
  })
  const [agentReferenceTargets, setAgentReferenceTargets] = useState<AgentReferenceTargetsSnapshot>({ ready: false, targets: [] })
  const [remoteDesktopRuntimeSessions, setRemoteDesktopRuntimeSessions] = useState(
    data.remoteDesktopSessions,
  )

  const requestHostEntry = useCallback((target: HostManagementEntryTarget) => {
    nextHostEntryIntentKeyRef.current += 1
    setHostEntryIntent({ key: nextHostEntryIntentKeyRef.current, ...target })
  }, [])

  const invalidateFilesBookmarkManagementRequest = useCallback(() => {
    nextFilesBookmarkManagementIntentIdRef.current += 1
    filesBookmarkManagementRequestRef.current = null
    setFilesBookmarkManagementIntent(null)
  }, [])

  const notificationNavigationBlocked = useRef(false)
  const [accountTab, setAccountTab] = useState<CloudTab>('sync')
  const [remoteAccessLocation, setRemoteAccessLocation] = useState<RemoteAccessLocation>()
  const [codingAgentTarget, setCodingAgentTarget] = useState<{ engine_id?: string; source_id: string; session_id: string }>()
  const [inboxIntent, setInboxIntent] = useState<InboxTarget & { generation: string }>()
  const handleInboxIntent = useCallback((target: InboxTarget) => {
    setInboxIntent(current => current === target ? undefined : current)
  }, [])
  const inboxGeneration = apiReady && cloudStatus?.authenticated && cloudStatus.device_status === 'active' ? cloudStatus.generation : undefined
  useEffect(() => {
    if (page !== 'account' || accountTab !== 'devices' || remoteAccessLocation?.generation !== inboxGeneration) setRemoteAccessLocation(undefined)
  }, [page, accountTab, remoteAccessLocation, inboxGeneration])
  const inbox = useCodingWorkbenchInbox(gateways.codingWorkbench, gateways.cloud, inboxGeneration)
  const inboxSeen = useRef<{ generation: string; keys: Set<string> }>(undefined)
  useEffect(() => {
    if (!inboxGeneration) { inboxSeen.current = undefined; return }
    if (!inbox.value) return
    const activity = inbox.value.cards.filter(card => card.status === 'pending' || card.kind === 'final' || card.status === 'failed')
    const cardKey = (card: typeof activity[number]) => JSON.stringify([card.host,card.grant,card.session,card.turn,card.item,card.kind,card.status,card.digest])
    const keys = new Set(activity.map(cardKey))
    const previous = inboxSeen.current
    inboxSeen.current = { generation: inboxGeneration, keys }
    if (previous?.generation !== inboxGeneration) return
    const changed = activity.find(card => !previous.keys.has(cardKey(card)))
    if (!changed) return
    notification.info({
      key: 'coding-workbench', title: t('codingAgent.workbenchActivity'), duration: 6,
      icon: <CodeXml size={16} aria-hidden="true" />,
      showProgress: false, role: 'status',
      actions: <Button color="primary" variant="filled" size="small" onClick={() => {
        if (hostNavigationBlockedRef.current || noteSavingRef.current || notificationNavigationBlocked.current || gateways.cloud.getStatus()?.generation !== inboxGeneration) return
        setInboxIntent({ generation: inboxGeneration, host: changed.host, grant: changed.grant, session: changed.session })
        setPage('coding-agent')
        notification.destroy('coding-workbench')
      }}>{t('codingAgent.openWorkbench')}</Button>,
    })
  }, [inbox.value, inboxGeneration, gateways.cloud, notification, setPage, t, hostNavigationBlockedRef])
  useEffect(() => () => notification.destroy('coding-workbench'), [inboxGeneration, notification])
  const [accountAuthorization, setAccountAuthorization] = useState<{ generation: string; target: CloudAuthorizationTarget }>()
  const authorizationTarget = accountAuthorization?.generation === cloudStatus?.generation ? accountAuthorization?.target : undefined
  const openAccountAuthorization = useCallback((target: CloudAuthorizationTarget) => {
    const generation = gateways.cloud.getStatus()?.generation
    if (generation) setAccountAuthorization({ generation, target })
  }, [gateways.cloud])
  useEffect(() => { setAccountAuthorization(undefined) }, [cloudStatus?.generation])
  const reloadCatalog = actions.reloadCloudDatasets
  const reloadCloudDatasets = useCallback(async (datasets: string[], current: () => boolean) => {
    await reloadCatalog(datasets, current)
    if (current() && datasets.some(dataset => dataset === 'notes' || dataset === 'note_groups')) setNoteEpoch(value => value + 1)
  }, [reloadCatalog])
  useCloudSubscription(gateways.cloud, apiReady, hostsDirty || vaultDirty || snippetsDirty || hostNavigationBlocked, reloadCloudDatasets)
  useEffect(() => { notificationNavigationBlocked.current = hostsDirty || vaultDirty || snippetsDirty || workflowNavigationBlocked || settingsOpen || accountAuthOpen }, [hostsDirty, vaultDirty, snippetsDirty, workflowNavigationBlocked, settingsOpen, accountAuthOpen])
  const navigateNotification = useCallback(async (target: NotificationTarget): Promise<boolean> => {
    if (target.kind === 'device_transfer') {
      const status = gateways.cloud.getStatus()
      const reveal = getTermousBridge()?.deviceSharing?.revealCompletion
      if (!status?.authenticated || !status.generation || !reveal) return false
      try { return (await reveal(status.generation, target)).ok } catch { return false }
    }
    if (target.kind === 'remote_agent') {
      const generation = gateways.cloud.getStatus()?.generation
      const remote = getTermousBridge()?.remoteControl
      if (!generation || !remote) return false
      try { return (await remote.openAgent(generation, target)).ok } catch { return false }
    }
    if (target.kind === 'approval') {
      if (hostKeyApprovalBlocking) return false
      try {
        const snapshot = await gateways.mcpAccess.approvals()
        if (!snapshot.items.some((item) => item.id === target.approval_id && item.state === 'pending' && Date.parse(item.expires_at) > Date.now())) return false
        setNotificationApprovalId(target.approval_id)
        return true
      } catch { return false }
    }
    if (hostNavigationBlockedRef.current || noteSavingRef.current || notificationNavigationBlocked.current) return false
    try {
      if (target.kind === 'cloud') {
        const status = await gateways.cloud.status()
        // 当前绑定认证失效时打开登录弹层；其他账号的历史消息只展示保留摘要。
        if (status.binding_id !== target.binding_id || hostNavigationBlockedRef.current || noteSavingRef.current || notificationNavigationBlocked.current) return false
        setAccountTab(target.tab)
        setAccountAuthorization(target.authorization ? { generation: status.generation, target: target.authorization } : undefined)
        if (status.authenticated) setPage('account')
        else { accountAfterAuthentication.current = true; setAccountAuthOpen(true) }
        return true
      }
      if (target.kind === 'coding_agent') {
        setInboxIntent(undefined)
        setCodingAgentTarget({ engine_id: target.engine_id, source_id: target.source_id, session_id: target.session_id })
        setPage('coding-agent')
        return true
      }
      if (target.kind === 'agent') {
        const session = await gateways.agentWorkspace.session(target.session_id)
        if (session.archived_at || hostNavigationBlockedRef.current || noteSavingRef.current || notificationNavigationBlocked.current) return false
        setNotificationSessionId(target.session_id)
        if (!agentDetached) setPage('agent')
        return true
      }
      if (target.kind === 'transfer') {
        const tasks = await gateways.transfers.transfers()
        if (hostNavigationBlockedRef.current || noteSavingRef.current || notificationNavigationBlocked.current || !tasks.some((task) => task.id === target.transfer_id)) return false
        setNotificationTransferId(target.transfer_id)
        setPage('files')
        return true
      }
      return false
    } catch { return false }
  }, [agentDetached, gateways, hostNavigationBlockedRef, setPage, hostKeyApprovalBlocking])

  const clearAgentLaunchIntent = useCallback(() => {
    agentLaunchPendingRef.current = false
    setAgentLaunchIntent(null)
  }, [])

  const navigateToPage = useCallback((
    nextPage: NavigationTarget,
    options?: { settingsTab?: SettingsPageTabKey; accountTab?: CloudTab },
  ) => {
    if (accountAuthBusy || hostNavigationBlockedRef.current || noteSavingRef.current) return Promise.resolve(false)
    if (nextPage === 'settings') {
      if (!settingsOpen) {
        setAccountAuthOpen(false)
        setSettingsInitialTab(options?.settingsTab ?? 'general')
        setSettingsOpen(true)
      }
      return Promise.resolve(true)
    }
    if (settingsOpen) {
      if (settingsBoundary.current.busy || settingsBoundary.current.dirty) return Promise.resolve(false)
      setSettingsOpen(false)
    }
    if (nextPage === 'account' && !gateways.cloud.getStatus()?.authenticated) {
      setAccountTab(options?.accountTab ?? 'profile')
      accountAfterAuthentication.current = false
      setAccountAuthOpen(true)
      return Promise.resolve(true)
    }
    setAccountAuthOpen(false)
    navigationResultRef.current?.(false)
    navigationResultRef.current = undefined
    setPendingPage(null)
    // 向导只暂缓待导入引用；普通离页仍撤销未接管的引用，独立窗口继续由宿主处理。
    if (nextPage !== 'agent' && !agentDetached && !productTourGuided) clearAgentLaunchIntent()
    if (settingsBoundary.current.busy) return Promise.resolve(false)
    if (nextPage === 'account') setAccountTab(options?.accountTab ?? 'profile')
    if (nextPage === page) {
      return Promise.resolve(true)
    }
    if ((page === 'vault' && vaultDirty) || (page === 'hosts' && hostsDirty) || workflowNavigationBlocked) {
      setPendingPage(nextPage)
      return new Promise<boolean>(resolve => { navigationResultRef.current = resolve })
    }
    invalidateFilesBookmarkManagementRequest()
    setPage(nextPage)
    return Promise.resolve(true)
  }, [accountAuthBusy, gateways.cloud, agentDetached, clearAgentLaunchIntent, hostsDirty, invalidateFilesBookmarkManagementRequest, page, setPage, vaultDirty, workflowNavigationBlocked, settingsOpen, productTourGuided])

  const noteSearch = useNoteSearchNavigation({
    api: gateways.search, page, navigate: navigateToPage, restorePage: setPage,
    clearRelated: () => setNoteResourceIntent(undefined), onError: showActionError,
  })
  const openRelatedNotes = useCallback((target: NoteReference, editor?: NoteEditorRequest) => {
    void navigateToPage('notes').then(opened => {
      if (!opened) return
      if (!editor) {
        setNoteResourceIntent({target})
        return
      }
      const intent: NoteLibraryIntent = {target, editor: {...editor, settle: accepted => {
        setNoteResourceIntent(current => current === intent ? undefined : current)
        return editor.settle?.(accepted) ?? true
      }}}
      setNoteResourceIntent(intent)
    })
  }, [navigateToPage])
  const openNoteForward = useCallback((id: string) => {
    void navigateToPage('forwards').then(opened => { if (opened) setNoteForwardId(id) })
  }, [navigateToPage])
  const openNoteForwardTask = useCallback((id?: string) => {
    void navigateToPage('forwards').then(opened => {if (opened) setNoteForwardTaskId(id ?? '')})
  }, [navigateToPage])

  const openAgentSettings = useCallback(() => {
    navigateToPage('settings', { settingsTab: 'agent' })
  }, [navigateToPage])

  const openAgentModelSettings = useCallback(() => {
    navigateToPage('settings', { settingsTab: 'models' })
  }, [navigateToPage])

  const launchAgent = useCallback((request: AgentLaunchRequest) => {
    if (hostNavigationBlockedRef.current || agentLaunchPendingRef.current) return
    agentLaunchPendingRef.current = true
    nextAgentLaunchIntentKeyRef.current += 1
    setAgentLaunchIntent(assignAgentLaunchIntentKey(
      request,
      nextAgentLaunchIntentKeyRef.current,
    ))
    if (!agentDetached) void navigateToPage('agent')
  }, [agentDetached, navigateToPage])

  useEffect(() => {
    if (page !== 'files') {
      invalidateFilesBookmarkManagementRequest()
    }
  }, [invalidateFilesBookmarkManagementRequest, page])

  useEffect(() => {
    const firstHostId = data.hostAssets[0]?.id ?? data.hosts[0]?.id
    if (!selectedHostId && firstHostId) {
      setSelectedHostId(firstHostId)
    }
  }, [data.hostAssets, data.hosts, selectedHostId])

  useEffect(() => {
    const preventFileDropNavigation = (event: globalThis.DragEvent) => {
      if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) {
        return
      }
      // 阻止 Chromium 把拖入的本地文件当作页面导航目标。
      event.preventDefault()
    }

    window.addEventListener('dragover', preventFileDropNavigation, true)
    window.addEventListener('drop', preventFileDropNavigation, true)
    return () => {
      window.removeEventListener('dragover', preventFileDropNavigation, true)
      window.removeEventListener('drop', preventFileDropNavigation, true)
    }
  }, [])

  useEffect(() => {
    if (!forwardErrorEvent) {
      return
    }
    notifyForwardError(
      forwardErrorEvent,
      notification,
      t,
      notifiedForwardFailuresRef,
      notifiedForwardRuntimeErrorsRef,
    )
  }, [forwardErrorEvent, notification, t])

  const selectedLegacyHostIdStable = useMemo(() => {
    if (data.hosts.some((host) => host.id === selectedHostId)) {
      return selectedHostId
    }
    return data.hosts[0]?.id ?? ''
  }, [data.hosts, selectedHostId])

  const selectedHostAssetIdStable = useMemo(() => {
    if (data.hostAssets.some((host) => host.id === selectedHostId)) {
      return selectedHostId
    }
    return data.hostAssets[0]?.id ?? ''
  }, [data.hostAssets, selectedHostId])

  const trayRecentHosts = useMemo(
    () =>
      [...data.hosts]
        .filter((host) => Boolean(host.last_connected_at))
        .sort((left, right) => {
          return readTimestamp(right.last_connected_at) - readTimestamp(left.last_connected_at)
        })
        .slice(0, 5)
        .map((host) => ({ id: host.id, name: host.name })),
    [data.hosts],
  )
  const trayLabels = useMemo(
    () => ({
      openApp: t('tray.openApp'),
      connectHost: t('tray.connectHost'),
      recentHosts: t('tray.recentHosts'),
      emptyRecentHosts: t('tray.emptyRecentHosts'),
      forwards: t('tray.forwards'),
      updateAvailable: t('tray.updateAvailable'),
      updateDownloading: t('tray.updateDownloading'),
      updateDownloaded: t('tray.updateDownloaded'),
      quit: t('tray.quit'),
    }),
    [t],
  )
  const trayState = useMemo<TrayMenuState>(() => ({
    language: data.settings.language,
    recentHosts: trayRecentHosts,
    labels: trayLabels,
  }), [data.settings.language, trayLabels, trayRecentHosts])

  const hostManagementData = useMemo<HostsPageProps['data']>(() => ({
    localHostId,
    hosts: data.hosts,
    hostAssets: data.hostAssets,
    sshAccessProfiles: data.sshAccessProfiles,
    groups: data.groups,
    proxies: data.proxies,
    credentials: data.credentials,
    hostIcons: data.hostIcons,
    sessions: data.sessions,
    fileSessions: data.fileSessions,
    forwards: data.forwards,
    remoteDesktopSessions: remoteDesktopRuntimeSessions,
  }), [
    data.credentials,
    data.fileSessions,
    data.forwards,
    data.groups,
    data.hostAssets,
    localHostId,
    data.hostIcons,
    data.hosts,
    data.proxies,
    data.sessions,
    data.sshAccessProfiles,
    remoteDesktopRuntimeSessions,
  ])
  const agentSSHResources = useMemo(
    () => projectAgentSSHResources(data.sessions, data.hosts, data.sshAccessProfiles),
    [data.hosts, data.sessions, data.sshAccessProfiles],
  )
  const referenceTerminalSelection = useCallback((selection: TerminalAIReferenceSelection) => {
    try {
      launchAgent(buildTerminalReferenceLaunch(selection, agentSSHResources))
    } catch (error) {
      notification.warning({
        title: t('agent.terminalReference.failed'),
        description: t(`agent.terminalReference.errors.${error instanceof Error ? error.message : 'unknown'}`, {
          defaultValue: t('agent.terminalReference.errors.unknown'),
        }),
        className: termousNotificationClassName,
      })
    }
  }, [agentSSHResources, launchAgent, notification, t])
  const agentFileResources = useMemo(() => projectAgentFileResources(data.fileAccessProfiles, data.hostAssets, data.sshAccessProfiles),
    [data.fileAccessProfiles, data.hostAssets, data.sshAccessProfiles])
  const workflowReferences = useAgentWorkflowReferences(gateways.desktopWorkflow, apiReady && !error && !initializing)
  const desktopReferences = useMemo(() => projectAgentDesktopReferences(remoteDesktopRuntimeSessions, data.remoteDesktopProfiles, data.hostAssets, workflowReferences.scripts),
    [remoteDesktopRuntimeSessions, data.remoteDesktopProfiles, data.hostAssets, workflowReferences.scripts])
  const agentSlashCandidates = useMemo(() => desktopReferences.extend(projectAgentSlashCandidates({
    sessions: data.sessions,
    displayedFileSessions,
    hosts: data.hosts,
    hostAssets: data.hostAssets,
    sshAccessProfiles: data.sshAccessProfiles,
    fileAccessProfiles: data.fileAccessProfiles,
    closingFileSessionIds,
  })), [
    desktopReferences,
    closingFileSessionIds,
    data.fileAccessProfiles,
    data.hostAssets,
    data.hosts,
    data.sessions,
    data.sshAccessProfiles,
    displayedFileSessions,
  ])
  const agentResources = useMemo(() => [
    ...agentSSHResources, ...agentFileResources,
    ...desktopReferences.resources.filter((resource) => resource.kind === 'desktop_session'),
  ], [agentSSHResources, agentFileResources, desktopReferences])
  const referenceAgentConnection = useCallback((source: AgentConnectionResourceState, target: AgentReferenceTarget) => {
    try {
      launchAgent(buildConnectionReferenceLaunch(source, target, agentResources))
    } catch (error) {
      notification.warning({ title: t('agent.connectionReference.failed'),
        description: t(`agent.connectionReference.errors.${error instanceof Error ? error.message : 'unknown'}`, {
          defaultValue: t('agent.connectionReference.errors.unknown'),
        }), className: termousNotificationClassName })
    }
  }, [agentResources, launchAgent, notification, t])
  const hostAccessActionsRef = useRef(actions)
  hostAccessActionsRef.current = actions
  const hostAccessGateway = useMemo<HostAccessWorkspaceGateway & HostProvisionGateway>(() => ({
    loadCatalog: (hostId) => hostAccessActionsRef.current.hostAccessCatalog(hostId),
    listSSHProfiles: () => hostAccessActionsRef.current.sshAccessProfiles(),
    provisionHost: (...input) => hostAccessActionsRef.current.provisionHost(...input),
    updateHostAsset: (...input) => hostAccessActionsRef.current.updateHostAsset(...input),
    createSSHProfile: (...input) => hostAccessActionsRef.current.createSSHAccessProfile(...input),
    updateSSHProfile: (...input) => hostAccessActionsRef.current.updateSSHAccessProfile(...input),
    deleteSSHProfile: (...input) => hostAccessActionsRef.current.deleteSSHAccessProfile(...input),
    setDefaultSSHProfile: (...input) => hostAccessActionsRef.current.setDefaultSSHAccessProfile(...input),
    inspectSSHProfileReferences: (id) => hostAccessActionsRef.current.inspectSSHAccessProfileReferences(id),
    createFileProfile: (...input) => hostAccessActionsRef.current.createFileAccessProfile(...input),
    updateFileProfile: (...input) => hostAccessActionsRef.current.updateFileAccessProfile(...input),
    inspectFileProfileReferences: (id) => hostAccessActionsRef.current.inspectFileAccessProfileReferences(id),
    deleteFileProfile: (...input) => hostAccessActionsRef.current.deleteFileAccessProfile(...input),
    setDefaultFileProfile: (...input) => hostAccessActionsRef.current.setDefaultFileAccessProfile(...input),
    createRemoteDesktopProfile: (input) => hostAccessActionsRef.current.createRemoteDesktopAccessProfile(input),
    updateRemoteDesktopProfile: (...input) => hostAccessActionsRef.current.updateRemoteDesktopAccessProfile(...input),
    deleteRemoteDesktopProfile: (...input) => hostAccessActionsRef.current.deleteRemoteDesktopAccessProfile(...input),
    saveRemoteDesktopTargetAuth: (...input) => hostAccessActionsRef.current.saveRemoteDesktopTargetAuth(...input),
    deleteRemoteDesktopTargetAuth: (...input) => hostAccessActionsRef.current.deleteRemoteDesktopTargetAuth(...input),
    setDefaultRemoteDesktopProfile: (...input) => hostAccessActionsRef.current.setDefaultRemoteDesktopAccessProfile(...input),
    loadSSHProfileReachability: () => gateways.hosts.sshProfileReachability(),
    refreshSSHProfileReachability: (profileIds, force) => (
      gateways.hosts.refreshSSHProfileReachability(profileIds, force)
    ),
    sshProfileReachabilityEventsUrl: () => gateways.hosts.sshProfileReachabilityEventsUrl(),
  }), [gateways.hosts])
  const launcherProfileReachability = useSSHProfileReachability(
    hostAccessGateway,
    hostLauncherState.open,
  )
  const workbenchHostView = useMemo<WorkbenchPageProps['hostView']>(() => ({
    localHostId,
    hosts: data.hosts,
    hostAssets: data.hostAssets,
    groups: data.groups,
    proxies: data.proxies,
    credentials: data.credentials,
    hostReachability: data.hostReachability,
    sshAccessProfiles: data.sshAccessProfiles,
  }), [data.credentials, data.groups, data.hostAssets, data.hostReachability, data.hosts, data.proxies, data.sshAccessProfiles, localHostId])
  const hostLauncherData = useMemo<HostLauncherData>(() => ({
    localHostId,
    hostAssets: data.hostAssets,
    groups: data.groups,
    proxies: data.proxies,
    credentials: data.credentials,
    hostReachability: data.hostReachability,
    sshProfileReachability: launcherProfileReachability.states,
    sshAccessProfiles: data.sshAccessProfiles,
    fileAccessProfiles: data.fileAccessProfiles,
    remoteDesktopProfiles: data.remoteDesktopProfiles,
  }), [
    data.credentials,
    data.fileAccessProfiles,
    data.groups,
    data.hostAssets,
    data.hostReachability,
    data.proxies,
    data.remoteDesktopProfiles,
    data.sshAccessProfiles,
    launcherProfileReachability.states,
    localHostId,
  ])
  const forwardManagementData = useMemo<ForwardsPageProps['data']>(() => ({
    hosts: data.hosts,
    sshAccessProfiles: data.sshAccessProfiles,
    forwardProfiles: data.forwardProfiles,
    forwards: data.forwards,
  }), [data.forwardProfiles, data.forwards, data.hosts, data.sshAccessProfiles])
  const snippetManagementData = useMemo<SnippetsPageProps['data']>(() => ({
    snippetGroups: data.snippetGroups,
    snippets: data.snippets,
  }), [data.snippetGroups, data.snippets])
  const workbenchSessionView = useMemo<WorkbenchPageProps['sessionView']>(() => ({
    sessions: data.sessions,
    terminalSettings: data.settings.terminal,
  }), [data.sessions, data.settings.terminal])
  const workbenchFilesView = useMemo<WorkbenchPageProps['filesView']>(() => ({
    fileBookmarkGroups: data.fileBookmarkGroups,
    fileBookmarks: data.fileBookmarks,
    fileSessions: data.fileSessions,
    fileAccessProfiles: data.fileAccessProfiles,
  }), [
    data.fileBookmarkGroups,
    data.fileBookmarks,
    data.fileAccessProfiles,
    data.fileSessions,
  ])

  const filesPageData = useMemo<FilesPageProps['data']>(() => ({
    localHostId,
    fileAccessProfiles: data.fileAccessProfiles,
    sshAccessProfiles: data.sshAccessProfiles,
    hosts: data.hosts,
    hostAssets: data.hostAssets,
    fileSessions: displayedFileSessions,
    fileBookmarkGroups: data.fileBookmarkGroups,
    fileBookmarks: data.fileBookmarks,
    localPathMappings: data.localPathMappings,
    settings: {
      terminal: data.settings.terminal,
    },
  }), [
    data.fileBookmarkGroups,
    data.fileBookmarks,
    data.hosts,
    data.hostAssets,
    data.localPathMappings,
    data.fileAccessProfiles,
    data.sshAccessProfiles,
    data.settings.terminal,
    displayedFileSessions,
    localHostId,
  ])
  const updatePreferencesRuntime = useMemo(() => {
    if (!updateRuntime.bridgeAvailable) {
      return null
    }
    return {
      generation: updateRuntime.runtimeGeneration,
      phase: updateRuntime.snapshot?.phase,
      loadFailed: updateRuntime.initializationFailed,
      preferences: updateRuntime.snapshot?.preferences ?? null,
      retry: updateRuntime.retryInitialization,
      setPreferences: async (
        patch: Parameters<typeof updateRuntime.setUpdatePreferences>[0],
      ) => {
        const preferences = await updateRuntime.setUpdatePreferences(patch)
        if (!preferences) {
          throw new Error('update_bridge_unavailable')
        }
        return preferences
      },
    }
  }, [updateRuntime])

  const runAction = useCallback(async <T,>(task: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setActionBusy(true)
    try {
      const result = await task()
      if (success) {
        notification.success({
          title: success,
          duration: 3,
          role: 'status',
          className: termousNotificationClassName,
        })
      }
      return result
    } catch (actionError) {
      notification.error({
        title: t('app.error'),
        description: actionError instanceof Error ? actionError.message : t('app.error'),
        duration: 5,
        role: 'alert',
        className: termousNotificationClassName,
      })
      return undefined
    } finally {
      setActionBusy(false)
    }
  }, [notification, t])

  const runLauncherAction = useCallback(async <T,>(task: () => Promise<T>): Promise<T> => {
    setActionBusy(true)
    try {
      return await task()
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    } finally {
      setActionBusy(false)
    }
  }, [showActionError])

  const restartForward = useCallback(async (id: string) => {
    const restart = await runAction(() => actions.restartForward(id))
    if (!restart) {
      return
    }
    void restart.completion.then((forward) => {
      if (!isForwardRestartCompleted(forward)) {
        return
      }
      notification.success({
        title: t('forwards.restartCompleted'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
    }).catch((error) => {
      console.error('等待端口转发重启终态失败', error)
    })
  }, [actions, notification, runAction, t])

  const createHostGroup = async (name: string): Promise<HostGroup> => {
    setActionBusy(true)
    try {
      const group = await actions.createHostGroup(name)
      notification.success({
        title: t('hosts.groupCreated'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
      return group
    } catch (actionError) {
      notification.error({
        title: t('app.error'),
        description: actionError instanceof Error ? actionError.message : t('app.error'),
        duration: 5,
        role: 'alert',
        className: termousNotificationClassName,
      })
      throw actionError
    } finally {
      setActionBusy(false)
    }
  }

  const renameHostGroup = (id: string, name: string): Promise<HostGroup | undefined> =>
    runAction(
      () => actions.updateHostGroup(id, name),
      t('hosts.groupUpdated'),
    )

  const reorderHostGroups = (items: GroupReorderItem[]): Promise<HostGroup[] | undefined> =>
    runAction(() => actions.reorderHostGroups(items))

  const createConnectionProxy = (input: ConnectionProxyInput): Promise<ConnectionProxy | undefined> =>
    runAction(
      () => actions.createConnectionProxy(input),
      t('proxies.created'),
    )

  const updateConnectionProxy = (
    id: string,
    input: ConnectionProxyInput,
  ): Promise<ConnectionProxy | undefined> =>
    runAction(
      () => actions.updateConnectionProxy(id, input),
      t('proxies.updated'),
    )

  const saveCredential = (id: string | null, input: CredentialInput): Promise<CredentialView | undefined> =>
    runAction(async () => {
      if (id) {
        return actions.updateCredential(id, input)
      }
      return actions.createCredential(input)
    }, t('app.save'))

  const saveCodeSnippet = (id: string | null, input: CodeSnippetInput): Promise<CodeSnippet | undefined> =>
    runAction(async () => {
      if (id) {
        return actions.updateCodeSnippet(id, input)
      }
      return actions.createCodeSnippet(input)
    }, t('app.save'))

  const createCodeSnippetGroup = (name: string): Promise<CodeSnippetGroup | undefined> =>
    runAction(
      () => actions.createCodeSnippetGroup({ name }),
      t('snippets.groupCreated'),
    )

  const renameCodeSnippetGroup = (id: string, name: string): Promise<CodeSnippetGroup | undefined> =>
    runAction(
      () => actions.updateCodeSnippetGroup(id, { name }),
      t('snippets.groupUpdated'),
    )

  const reorderCodeSnippetGroups = (items: GroupReorderItem[]): Promise<CodeSnippetGroup[] | undefined> =>
    runAction(() => actions.reorderCodeSnippetGroups(items))

  const toggleCodeSnippetFavorite = (snippet: CodeSnippet) =>
    runAction(async () => {
      await actions.updateCodeSnippet(snippet.id, { ...snippetToInput(snippet), favorite: !snippet.favorite })
    })

  const saveTerminalSettings = async (terminalSettings: Parameters<typeof actions.setTerminalSettings>[0]) => {
    try {
      await actions.setTerminalSettings(terminalSettings)
    } catch (actionError) {
      showActionError(actionError)
    }
  }

  const uploadTerminalFont = async (file: File): Promise<TerminalFont> => {
    try {
      const font = await actions.uploadTerminalFont(file)
      notification.success({
        title: t('settings.fontImported'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
      return font
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const deleteTerminalFont = async (id: string) => {
    try {
      await actions.deleteTerminalFont(id)
      notification.success({
        title: t('settings.fontDeleted'),
        duration: 3,
        role: 'status',
        className: termousNotificationClassName,
      })
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const uploadHostIcon = async (file: File): Promise<HostIcon> => {
    try {
      return await actions.uploadHostIcon(file)
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const renameHostIcon = async (id: string, displayName: string): Promise<HostIcon> => {
    try {
      return await actions.renameHostIcon(id, displayName)
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const reorderHostIcons = async (items: HostIconReorderItem[]): Promise<HostIcon[]> => {
    try {
      return await actions.reorderHostIcons(items)
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const deleteHostIcon = async (id: string) => {
    try {
      await actions.deleteHostIcon(id)
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const openFilesFromSession = async (session: Session) => {
    if (
      session.kind !== 'ssh'
      || session.status !== 'connected'
      || !session.host_id
      || !session.ssh_profile_id
    ) {
      return
    }
    const fileProfile = selectCompanionSFTPFileAccessProfile(
      data.fileAccessProfiles,
      session.host_id,
      session.ssh_profile_id,
    )
    if (!fileProfile) {
      return
    }
    invalidateFilesBookmarkManagementRequest()
    setSelectedHostId(session.host_id)
    setPage('files')
    const existing = selectFileSessionNavigationTarget(
      data.fileSessions,
      fileSessionClosures,
      session.host_id,
      session.id,
      fileProfile.id,
      session.ssh_profile_id,
    )
    if (existing) {
      activateFileSession(existing.id)
      return
    }
    try {
      const fileSession = await actions.connectFileSession({
        fileAccessProfileId: fileProfile.id,
        sourceSessionId: session.id,
      })
      activateFileSession(fileSession.id)
    } catch (actionError) {
      showActionError(actionError)
    }
  }

  const saveCompletionSettings = async (
    completionSettings: Parameters<typeof actions.setCompletionSettings>[0],
  ) => {
    try {
      await actions.setCompletionSettings(completionSettings)
    } catch (actionError) {
      showActionError(actionError)
    }
  }

  const saveConnectionSettings = async (
    connectionSettings: Parameters<typeof actions.setConnectionSettings>[0],
  ) => {
    try {
      await actions.setConnectionSettings(connectionSettings)
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const saveShortcutSettings = async (
    patch: Parameters<typeof actions.updateShortcutSettings>[0],
  ) => {
    try {
      await actions.updateShortcutSettings(patch)
    } catch (actionError) {
      showActionError(actionError)
      throw actionError
    }
  }

  const openFileBookmarksFromSession = async (session: Session) => {
    if (
      session.kind !== 'ssh'
      || session.status !== 'connected'
      || !session.host_id
      || !session.ssh_profile_id
    ) {
      return
    }
    const fileProfile = selectCompanionSFTPFileAccessProfile(
      data.fileAccessProfiles,
      session.host_id,
      session.ssh_profile_id,
    )
    if (!fileProfile) {
      return
    }
    nextFilesBookmarkManagementIntentIdRef.current += 1
    const request: FilesBookmarkManagementRequest = {
      requestId: nextFilesBookmarkManagementIntentIdRef.current,
      sourceSessionId: session.id,
      hostId: session.host_id,
    }
    filesBookmarkManagementRequestRef.current = request
    setFilesBookmarkManagementIntent(null)
    setSelectedHostId(session.host_id)
    pageRef.current = 'files'
    setPage('files')
    const existing = selectFileSessionNavigationTarget(
      data.fileSessions,
      fileSessionClosures,
      session.host_id,
      session.id,
      fileProfile.id,
      session.ssh_profile_id,
    )
    try {
      const fileSession = existing
        ?? await actions.connectFileSession({
          fileAccessProfileId: fileProfile.id,
          sourceSessionId: session.id,
        })
      if (!canCommitFilesBookmarkManagementRequest(
        request,
        filesBookmarkManagementRequestRef.current,
        pageRef.current === 'files',
        sessionsRef.current,
      )) {
        return
      }
      filesBookmarkManagementRequestRef.current = null
      activateFileSession(fileSession.id)
      setFilesBookmarkManagementIntent({
        requestId: request.requestId,
        fileSessionId: fileSession.id,
      })
    } catch (actionError) {
      if (canCommitFilesBookmarkManagementRequest(
        request,
        filesBookmarkManagementRequestRef.current,
        pageRef.current === 'files',
        sessionsRef.current,
      )) {
        filesBookmarkManagementRequestRef.current = null
        showActionError(actionError)
      }
    }
  }

  const openHostCreate = () => {
    if (hostNavigationBlockedRef.current) return
    requestHostEntry({ mode: 'create' })
    setPage('hosts')
  }

  const openHostEdit = (hostId: string) => {
    if (hostNavigationBlockedRef.current) return
    requestHostEntry({ mode: 'edit', hostId })
    setSelectedHostId(hostId)
    setPage('hosts')
  }

  const openHostAccess = (hostId: string) => {
    if (hostNavigationBlockedRef.current) return
    nextHostAccessIntentKeyRef.current += 1
    requestHostEntry({ mode: 'edit', hostId })
    setSelectedHostId(hostId)
    setHostAccessIntent({
      key: nextHostAccessIntentKeyRef.current,
      hostId,
    })
    setPage('hosts')
  }

  const openFilesForProfile = async (
    fileProfileId: string,
    hostId: string,
    rethrowError = false,
  ) => {
    const fileProfile = data.fileAccessProfiles.find((profile) => (
      profile.id === fileProfileId && profile.host_id === hostId
    ))
    try {
      if (!fileProfile) {
        throw new Error(t('workbench.hostLauncher.profiles.selectionMissing'))
      }
      const existing = selectFileSessionForNavigation(
        data.fileSessions,
        hostId,
        '',
        fileProfile.id,
      )
      const fileSession = existing && (
        existing.status === 'connected'
        || existing.status === 'connecting'
        || existing.status === 'waiting_trust'
      )
        ? existing
        : existing
          ? await actions.reconnectFileSession(existing.id)
          : await actions.connectFileSession({ fileAccessProfileId: fileProfile.id })
      invalidateFilesBookmarkManagementRequest()
      setSelectedHostId(hostId)
      setPage('files')
      activateFileSession(fileSession.id)
    } catch (actionError) {
      showActionError(actionError)
      if (rethrowError) {
        throw actionError
      }
    }
  }

  const openTemporaryForwardForProfile = (hostId: string, sshProfileId: string) => {
    nextForwardTemporaryIntentKeyRef.current += 1
    setSelectedHostId(hostId)
    setForwardTemporaryIntent({
      key: nextForwardTemporaryIntentKeyRef.current,
      hostId,
      sshProfileId,
    })
    setPage('forwards')
  }

  const handleForwardTemporaryIntent = useCallback((key: number) => {
    setForwardTemporaryIntent((current) => current?.key === key ? null : current)
  }, [])

  const openHostLauncher = useCallback((intent: HostLauncherIntent) => {
    if (actionBusy || hostNavigationBlockedRef.current) {
      return
    }
    setHostLauncherState((current) => (
      current.open
        ? current
        : {
            open: true,
            instanceKey: current.instanceKey + 1,
            intent,
          }
    ))
  }, [actionBusy])

  const openPageConnectionLauncher = useCallback(
    () => openHostLauncher(
      page === 'remote-desktop' ? 'remote_desktop' : page === 'files' ? 'files' : 'terminal',
    ),
    [openHostLauncher, page],
  )

  const openFileSessionLauncher = useCallback(
    () => openHostLauncher('files'),
    [openHostLauncher],
  )

  const openTerminalSessionLauncher = useCallback(
    () => openHostLauncher('terminal'),
    [openHostLauncher],
  )

  const closeHostLauncher = useCallback(() => {
    setHostLauncherState((current) => ({ ...current, open: false }))
  }, [])

  const connectSSHProfileFromLauncher = (profileId: string) =>
    runLauncherAction(async () => {
      await actions.connectSSHProfile(profileId)
      setPage('workbench')
    })

  const openLocalTerminalFromTopbar = (shell: LocalShell) => {
    if (actionBusy || hostNavigationBlockedRef.current) {
      return
    }
    setPage('workbench')
    void runAction(() => actions.openLocalTerminal(shell).then(() => undefined))
  }

  const handleTrayCommand = useCallback((command: TrayCommand) => {
    if (hostNavigationBlockedRef.current) return
    if (command.type === 'open-host-launcher') {
      openHostLauncher('terminal')
      return
    }
    if (command.type === 'open-forwards') {
      setPage('forwards')
      return
    }
    if (command.type === 'connect-recent-host') {
      void runAction(async () => {
        await actions.connect(command.hostId)
        setPage('workbench')
      })
    }
  }, [actions, openHostLauncher, runAction, setPage])

  const { buildInfo, nativeCoreFatal } = useDesktopBridgeRuntime({
    initialBuildInfo: developmentUpdateSimulation?.buildInfo ?? null,
    initializing,
    startupFailed: Boolean(error),
    startupFailureMessage: error ?? undefined,
    apiReady,
    appearanceTheme: data.settings.appearance.theme,
    onThemeChange: setTheme,
    trayState,
    onTrayCommand: handleTrayCommand,
  })
  const appVersion = buildInfo?.version ?? import.meta.env.VITE_TERMOUS_APP_VERSION ?? '0.0.0-dev'
  const coreFatal: CoreFatalEvent | null = nativeCoreFatal ?? (error ? {
    title: t('app.coreFatalTitle'),
    message: error,
    code: 'LOCAL_API_UNAVAILABLE',
  } : null)
  const searchBlocked = !apiReady || Boolean(coreFatal) || actionBusy || hostNavigationBlocked || settingsOpen || accountAuthOpen
  const productTourReady = !initializing && apiReady && !coreFatal
  const codingAgentGateway = (getTermousBridge()?.platform ?? 'web') === 'web' ? undefined : gateways.codingAgent
  const agentReferenceResourcesReady = apiReady && !coreFatal && sessionSnapshotReady
  const agentFileResourcesReady = apiReady && !coreFatal && !initializing
  const getAgentReferenceSnapshot = useCallback((sourceSessionId: string) => projectTerminalAIReferenceSnapshot(
    sourceSessionId, agentSSHResources, agentReferenceTargets, agentReferenceResourcesReady,
  ), [agentReferenceTargets, agentSSHResources, agentReferenceResourcesReady])
  const getAgentConnectionReferenceSnapshot = useCallback((reference: AgentConnectionResourceReference) => projectConnectionReferenceSnapshot(
    reference, agentResources, agentReferenceTargets, reference.kind === 'ssh_session' ? agentReferenceResourcesReady : agentFileResourcesReady,
  ), [agentReferenceTargets, agentResources, agentReferenceResourcesReady, agentFileResourcesReady])
  const productTourBlocked = !productTourReady
    || (accountAuthOpen && !productTourGuided)
    || hostKeyApprovalBlocking
    || desktopConnectionBlocking
    || actionBusy
    || hostNavigationBlocked
    || Boolean(pendingPage)
  const prepareProductTourStep = async (step: ProductTourStep, signal: AbortSignal) => {
    if (
      actionBusy
      || hostNavigationBlockedRef.current
      || pendingPage
      || !apiReady
      || coreFatal
      || signal.aborted
      || isProductTourTransitionBlocked(step, step)
    ) {
      return false
    }
    if (step.route) {
      if (step.route === 'hosts' && page !== 'hosts') {
        if (step.preparation === 'hostCatalog') {
          requestHostEntry({ mode: 'catalog' })
        } else if (
          step.preparation === 'hostEditor'
          || step.preparation === 'hostConnections'
        ) {
          requestHostEntry({ mode: 'create' })
        }
      }
      if (!await navigateToPage(step.route, { accountTab: step.accountTab }) || signal.aborted) return false
      if (step.desktopView) {
        const view = step.desktopView
        setProductTourDesktopIntent({ key: ++productTourDesktopSequence.current, view, workflowView: step.workflowView })
      }
    }
    return true
  }
  const isProductTourTransitionBlocked = useCallback((
    _currentStep: ProductTourStep,
    nextStep: ProductTourStep,
  ) => {
    if (settingsDirty || settingsBusy || accountAuthBusy || noteSavingRef.current) return true
    if (nextStep.route === 'settings') return false
    if (workflowNavigationBlocked && nextStep.route && nextStep.route !== 'remote-desktop') return true
    if (page === 'vault' && vaultDirty) {
      return nextStep.preparation === 'vaultCatalog'
        || (nextStep.route !== undefined && nextStep.route !== 'vault')
    }
    if (page === 'hosts' && hostsDirty) {
      return nextStep.preparation === 'hostCatalog'
        || (nextStep.route !== undefined && nextStep.route !== 'hosts')
    }
    if (page === 'snippets' && snippetsDirty) {
      return nextStep.route !== undefined && nextStep.route !== 'snippets'
    }
    return false
  }, [accountAuthBusy, hostsDirty, page, snippetsDirty, vaultDirty, settingsDirty, settingsBusy, workflowNavigationBlocked])
  const showProductTourBlocked = useCallback(() => {
    notification.warning({
      title: t('productTour.menuLabel'),
      description: t('productTour.blocked'),
      duration: 4,
      role: 'status',
      className: termousNotificationClassName,
    })
  }, [notification, t])

  return (
    <ShortcutRuntimeProvider settings={data.settings.shortcuts}>
      <AppExitDialog closeBehavior={apiReady ? data.settings.window.close_behavior : undefined} />
      {inboxGeneration && getTermousBridge()?.desktopPermissions && <DesktopPermissionReminder key={inboxGeneration}
        generation={inboxGeneration} blocked={productTourBlocked || productTourGuided || settingsOpen || accountWelcomePending}
        onOpen={() => void navigateToPage('settings', { settingsTab: 'remote-desktop' })} />}
      {apiReady && !coreFatal && <FileSystemClipboardNotification />}
      <ShortcutWindowAdapter handlers={{
        'app.search.open': () => {
          if (searchBlocked || noteSavingRef.current) return 'blocked'
          noteSearch.show()
          return 'handled'
        },
        'app.host_launcher.open': () => {
          if (actionBusy || hostNavigationBlockedRef.current || settingsOpen) {
            return 'blocked'
          }
          openPageConnectionLauncher()
          return 'handled'
        },
      }} />
      <DirectoryMountProvider {...mounts} fileProfiles={data.fileAccessProfiles} hosts={data.hostAssets}
        sessions={data.fileSessions} closing={closingFileSessionIds} onView={() => navigateToPage('mounts')}>
      <FilesWorkspaceRuntimeProvider
        fileSessions={data.fileSessions}
        tabSessions={displayedFileSessions}
        closingFileSessionIds={closingFileSessionIds}
      >
        <TransferRuntimeProvider api={gateways.transfers} enabled={runtimeConfigReady}>
          <UpdateRuntimeSummaryReporter
            apiReady={apiReady}
            sessions={data.sessions}
            fileSessions={data.fileSessions}
            forwards={data.forwards}
            remoteDesktopCount={activeRemoteDesktopCount}
            agentRunCount={agentRuntimeSummary.agentRunCount}
            agentSnapshotComplete={agentRuntimeSummary.snapshotComplete}
          />
          <TerminalRuntimeProvider
            api={gateways.terminal}
            sessions={data.sessions}
            theme={theme}
            terminalSettings={data.settings.terminal}
            sshSmoothScrollEnabled={sshSmoothScrollEnabled}
            completionSettings={data.settings.completion}
            terminalFonts={data.terminalFonts}
            onSessionEvent={actions.updateSession}
          >
            <CommandDispatchRuntimeProvider
              api={gateways.commandDispatch}
              enabled={runtimeConfigReady}
            >
              <McpAccessRuntimeProvider api={gateways.mcpAccess} codexMcp={gateways.codingAgent} enabled={apiReady && !coreFatal}>
                <GlobalFileSearchRuntimeProvider
                  api={gateways.files}
                  fileSessions={data.fileSessions}
                >
                  <RemoteDesktopRuntimeProvider
                    settingsGateway={gateways.settings}
                    api={gateways.remoteDesktop}
                    enabled={apiReady && !coreFatal}
                    profiles={data.remoteDesktopProfiles}
                    initialSessions={data.remoteDesktopSessions}
                    onSessionCountChange={setActiveRemoteDesktopCount}
                    onSessionsChange={setRemoteDesktopRuntimeSessions}
                  >
                    <NoteNavigation.Provider value={openRelatedNotes}>
                    <NoteForwardNavigation.Provider value={openNoteForward}>
                    <NoteForwardContext.Provider value={{runtime: noteForwardRuntime, device: t('notes.forward.localDevice'),
                      canWrite: true, remote: false, openTask: openNoteForwardTask}}>
                      <NoteForwardMonitor />
                    <AppShell
                      account={{ authenticated: cloudStatus?.authenticated === true, email: cloudStatus?.email, name: cloudProfile.profile?.name, avatar: cloudProfile.profile?.avatar }}
                      onOpenAccount={(tab) => navigateToPage('account', { accountTab: tab })}
                      notificationControl={<NotificationControl api={gateways.notifications} enabled={runtimeConfigReady && !coreFatal} navigate={navigateNotification} />}
                      searchControl={<AppSearchTrigger open={noteSearch.open} disabled={searchBlocked} onClick={noteSearch.show} />}
                      deviceSharingControl={<DeviceSharingControl generation={inboxGeneration} signedIn={cloudStatus?.authenticated === true}
                        onOpenAccount={() => { void navigateToPage('account', { accountTab: 'devices' }) }} />}
                      remoteConnectionControl={<RemoteConnectionDropdown key={inboxGeneration} generation={inboxGeneration} account={cloudStatus}
                        onOpenAccount={() => { void navigateToPage('account', { accountTab: 'devices' }) }}
                        onView={target => {
                          if (target.generation !== gateways.cloud.getStatus()?.generation) return
                          void navigateToPage('account', { accountTab: 'devices' }).then(opened => {
                            if (opened && target.generation === gateways.cloud.getStatus()?.generation) setRemoteAccessLocation(target)
                          })
                        }} />}
                      page={page}
                      appVersion={appVersion}
                      sidebarCollapsed={sidebarCollapsed}
                      contentInert={settingsOpen || accountAuthOpen}
                      actionBusy={actionBusy || hostNavigationBlocked}
                      connectionLauncherOpen={hostLauncherState.open}
                      onNavigate={target => { void navigateToPage(target) }}
                      onOpenConnectionLauncher={openPageConnectionLauncher}
                      onOpenLocalTerminal={openLocalTerminalFromTopbar}
                      onOpenProductTour={() => { completeAccountWelcome(); setProductTourRequestKey((current) => current + 1) }}
                      onToggleSidebar={() => setSidebarCollapsed((current) => !current)}
                      onCloseError={showActionError}
                    >
                      <div
                        className={`${styles['app-keepalive-page']} ${page === 'workbench' ? styles['is-active'] : styles['is-hidden']}`}
                        inert={page !== 'workbench'}
                      >
                        <WorkbenchPage
                          notes={{api: gateways.notes, resources: noteResources, syncEpoch: noteEpoch}}
                          fileGateway={gateways.files}
                          observabilityGateway={gateways.observability}
                          serviceGateway={gateways.service}
                          crontabGateway={gateways.crontab}
                          dockerGateway={gateways.docker}
                          firewallGateway={gateways.firewall}
                          aliasGateway={gateways.alias}
                          getHostIconUrl={getHostIconUrl}
                          hostView={workbenchHostView}
                          sessionView={workbenchSessionView}
                          filesView={workbenchFilesView}
                          forwards={data.forwards}
                          snippetView={snippetManagementData}
                          fileSessionClosures={fileSessionClosures}
                          theme={theme}
                          active={page === 'workbench'}
                          selectedHostId={selectedLegacyHostIdStable}
                          activeSession={activeSession}
                          actionBusy={actionBusy}
                          onOpenConnectionLauncher={openTerminalSessionLauncher}
                          onQuickConnectSSHProfile={async (profileId) => {
                            setActionBusy(true)
                            try {
                              await actions.connectSSHProfile(profileId)
                            } finally {
                              setActionBusy(false)
                            }
                          }}
                          onConnectSSHProfile={(sshProfileId) => runAction(
                            () => actions.connectSSHProfile(sshProfileId).then(() => undefined),
                          ).then(() => undefined)}
                          onSelectSession={actions.selectSession}
                          onDisconnect={async (sessionId) => (
                            await runAction(async () => {
                              await actions.disconnect(sessionId)
                              return true
                            })
                          ) === true}
                          onRefreshInventory={actions.refreshSessionInventory}
                          onOpenFiles={openFilesFromSession}
                          onManageBookmarks={openFileBookmarksFromSession}
                          onConnectFileSession={actions.connectFileSession}
                          onReconnectFileSession={actions.reconnectFileSession}
                          onUpdateFileSession={actions.updateFileSession}
                          onCreateFileBookmark={actions.createFileBookmark}
                          onUpdateFileBookmark={actions.updateFileBookmark}
                          onSnippetUsed={(snippetId) => runAction(
                            () => actions.markCodeSnippetUsed(snippetId).then(() => undefined),
                          ).then(() => undefined)}
                          onToggleSnippetFavorite={toggleCodeSnippetFavorite}
                          onStartForward={(input) => actions.startForward(input)}
                          onRestartForward={restartForward}
                          onStopForward={(id) => runAction(() => actions.stopForward(id), t('forwards.stopAccepted'))}
                          onOpenAgentSettings={openAgentSettings}
                          getAgentConnectionReferenceSnapshot={getAgentConnectionReferenceSnapshot}
                          onReferenceAgentConnection={referenceAgentConnection}
                          getAgentReferenceSnapshot={getAgentReferenceSnapshot}
                          onReferenceTerminalSelection={referenceTerminalSelection}
                        />
                      </div>

                      <div
                        className={`${styles['app-keepalive-page']} ${page === 'agent' ? styles['is-active'] : styles['is-hidden']}`}
                        inert={page !== 'agent'}
                      >
                        <AgentPage
                          appearance={{ theme, language: data.settings.language }}
                          onDetachedChange={setAgentDetached}
                          onReturnToPage={() => navigateToPage('agent')}
                          notificationSessionId={notificationSessionId}
                          onNotificationSessionHandled={() => setNotificationSessionId(undefined)}
                          gateway={gateways.agentWorkspace}
                          integrationsGateway={gateways.agentIntegrations}
                          setupGateway={gateways.agentSetup}
                          sshResources={agentSSHResources}
                          sshProfileResourcesReady={agentFileResourcesReady}
                          fileResources={agentFileResources}
                          fileResourcesReady={agentFileResourcesReady}
                          slashCandidates={agentSlashCandidates}
                          desktopResources={desktopReferences.resources}
                          desktopResourcesReady={agentFileResourcesReady}
                          workflowResourcesReady={workflowReferences.ready}
                          sshResourcesReady={apiReady && !coreFatal && sessionSnapshotReady}
                          enabled={apiReady && !coreFatal}
                          active={page === 'agent'}
                          guided={productTourGuided}
                          launchIntent={page === 'agent' || agentDetached ? agentLaunchIntent : null}
                          onLaunchIntentHandled={(key) => {
                            if (agentLaunchIntent?.key === key) {
                              clearAgentLaunchIntent()
                            }
                          }}
                          onRuntimeSummaryChange={setAgentRuntimeSummary}
                          onReferenceTargetsChange={setAgentReferenceTargets}
                          onOpenSettings={openAgentSettings}
                          onOpenModelSettings={openAgentModelSettings}
                        />
                      </div>

                      {page === 'hosts' ? (
                        <HostsPage
                          data={hostManagementData}
                          selectedHostId={selectedHostId || selectedHostAssetIdStable}
                          entryIntent={hostEntryIntent}
                          onEntryIntentHandled={(key) => {
                            setHostEntryIntent((current) => current?.key === key ? null : current)
                          }}
                          accessIntent={hostAccessIntent}
                          onAccessIntentHandled={(key) => {
                            setHostAccessIntent((current) => (
                              current?.key === key ? null : current
                            ))
                          }}
                          actionBusy={actionBusy}
                          accessGateway={hostAccessGateway}
                          credentialCreationGateway={{
                            create: actions.createCredential,
                            refresh: actions.refreshCredentials,
                            createKeyGateway: createCredentialGateway,
                          }}
                          onSelectHost={setSelectedHostId}
                          onDelete={(id) => runAction(async () => {
                            await actions.deleteHost(id)
                            await mounts.reload()
                            return true
                          })}
                          onCreateGroup={createHostGroup}
                          onRenameGroup={renameHostGroup}
                          onDeleteGroup={(id) => runAction(
                            () => actions.deleteHostGroup(id),
                            t('hosts.groupDeleted'),
                          ).then(() => undefined)}
                          onReorderGroups={reorderHostGroups}
                          onCreateProxy={createConnectionProxy}
                          onUpdateProxy={updateConnectionProxy}
                          onDeleteProxy={(id) => runAction(async () => {
                            await actions.deleteConnectionProxy(id)
                            return true
                          }, t('proxies.deleted'))}
                          onUploadHostIcon={uploadHostIcon}
                          onRenameHostIcon={renameHostIcon}
                          onReorderHostIcons={reorderHostIcons}
                          onDeleteHostIcon={deleteHostIcon}
                          getHostIconUrl={getHostIconUrl}
                          onDirtyChange={setHostsDirty}
                          onNavigationBlockedChange={handleHostNavigationBlockedChange}
                        />
                      ) : null}

                      {page === 'vault' ? (
                        <VaultPage
                          credentials={data.credentials}
                          actionBusy={actionBusy}
                          onSave={saveCredential}
                          onDelete={(id) => runAction(async () => {
                            await actions.deleteCredential(id)
                            return true
                          })}
                          onDirtyChange={setVaultDirty}
                          createGateway={createCredentialGateway}
                        />
                      ) : null}

                      {page === 'files' ? (
                        <FilesPage
                          notificationTransferId={notificationTransferId}
                          onNotificationTransferHandled={() => setNotificationTransferId(undefined)}
                          fileGateway={gateways.files}
                          automaticRemoteRequestsEnabled={!productTourGuided}
                          getHostIconUrl={getHostIconUrl}
                          data={filesPageData}
                          theme={theme}
                          activeFileSession={activeFileSession}
                          closingFileSessionIds={closingFileSessionIds}
                          bookmarkManagementIntent={filesBookmarkManagementIntent}
                          onConsumeBookmarkManagementIntent={(requestId) => {
                            setFilesBookmarkManagementIntent((current) => (
                              consumeFilesBookmarkManagementIntent(current, requestId)
                            ))
                          }}
                          onOpenFileSessionLauncher={openFileSessionLauncher}
                          onConnectFileSession={async (input) => {
                            invalidateFilesBookmarkManagementRequest()
                            const fileSession = await connectAndActivateFileSession(input)
                            return fileSession
                          }}
                          onSelectFileSession={(fileSessionId) => {
                            invalidateFilesBookmarkManagementRequest()
                            activateFileSession(fileSessionId)
                          }}
                          onCloseFileSession={closeFileSession}
                          onRestartFileSession={restartFileSession}
                          onReconnectFileSession={actions.reconnectFileSession}
                          onUpdateFileSession={actions.updateFileSession}
                          onCreateFileBookmark={actions.createFileBookmark}
                          onUpdateFileBookmark={actions.updateFileBookmark}
                          onDeleteFileBookmark={actions.deleteFileBookmark}
                          onReorderFileBookmarks={actions.reorderFileBookmarks}
                          onCreateFileBookmarkGroup={actions.createFileBookmarkGroup}
                          onUpdateFileBookmarkGroup={actions.updateFileBookmarkGroup}
                          onDeleteFileBookmarkGroup={actions.deleteFileBookmarkGroup}
                          onReorderFileBookmarkGroups={actions.reorderFileBookmarkGroups}
                          onCreateLocalPathMapping={actions.createLocalPathMapping}
                          onUpdateLocalPathMapping={actions.updateLocalPathMapping}
                          onDeleteLocalPathMapping={actions.deleteLocalPathMapping}
                          onReorderLocalPathMappings={actions.reorderLocalPathMappings}
                          getAgentConnectionReferenceSnapshot={getAgentConnectionReferenceSnapshot}
                          onReferenceAgentConnection={referenceAgentConnection}
                        />
                      ) : null}

                      {page === 'mounts' ? <MountsPage {...mounts} fileProfiles={data.fileAccessProfiles} hosts={data.hostAssets} /> : null}
                      {page === 'forwards' ? (
                        <ForwardsPage
                          initialProfileId={noteForwardId}
                          initialInstanceId={noteForwardTaskId}
                          onInitialInstanceHandled={() => setNoteForwardTaskId('')}
                          onInitialProfileHandled={() => setNoteForwardId('')}
                          data={forwardManagementData}
                          actionBusy={actionBusy}
                          temporaryIntent={forwardTemporaryIntent}
                          onTemporaryIntentHandled={handleForwardTemporaryIntent}
                          onCreateProfile={(input) => actions.createForwardProfile(input)}
                          onUpdateProfile={(id, input) => actions.updateForwardProfile(id, input)}
                          onDeleteProfile={(id) => runAction(() => actions.deleteForwardProfile(id))}
                          onStartForward={(input) => actions.startForward(input)}
                          onRestartForward={restartForward}
                          onStopForward={(id) => runAction(() => actions.stopForward(id), t('forwards.stopAccepted'))}
                        />
                      ) : null}

                      <ConnectedNotesLibrary active={page === 'notes'} api={gateways.notes} resources={noteResources}
                        resourceIntent={noteResourceIntent} searchIntent={noteSearch.intent} onBusyChange={handleNoteBusy} syncEpoch={noteEpoch} />
                      {page === 'snippets' ? (
                        <SnippetsPage
                          data={snippetManagementData}
                          actionBusy={actionBusy}
                          onSave={saveCodeSnippet}
                          onDelete={(id) => runAction(async () => {
                            await actions.deleteCodeSnippet(id)
                            return true
                          })}
                          onCreateGroup={createCodeSnippetGroup}
                          onRenameGroup={renameCodeSnippetGroup}
                          onDeleteGroup={(id) => runAction(
                            () => actions.deleteCodeSnippetGroup(id),
                            t('snippets.groupDeleted'),
                          )}
                          onReorderGroups={reorderCodeSnippetGroups}
                          onDirtyChange={setSnippetsDirty}
                        />
                      ) : null}

                      {page === 'audit' ? <AuditPage api={gateways.audit} /> : null}
                      {page === 'coding-agent' ? <CodingAgentPage api={gateways.codingAgent} workspaceApi={gateways.codingWorkspace} target={codingAgentTarget} settingsVersion={codingAgentSettingsVersion}
                        inbox={gateways.codingWorkbench} cloud={gateways.cloud} generation={inboxGeneration} snapshot={inbox.value} readError={inbox.error} refresh={inbox.refresh} inboxIntent={inboxIntent?.generation === inboxGeneration ? inboxIntent : undefined} onInboxIntentHandled={handleInboxIntent} drafts={inbox.drafts}
                        onOpenSettings={() => { void navigateToPage('settings', { settingsTab: 'coding-agent' }) }}
                        integrationActive={!settingsOpen}
                        onOpenMCPSettings={() => { void navigateToPage('settings', { settingsTab: 'mcp' }) }} /> : null}
                      {page === 'account' ? <AccountPage api={gateways.cloud} settingsGateway={gateways.settings} profile={cloudProfile} authorizationTarget={authorizationTarget} onOpenAuthorization={openAccountAuthorization} remoteAccessLocation={remoteAccessLocation}
                        accessCatalogVersion={accessCatalogVersion} localHostId={localHostId}
                        openLocalConnections={() => { void navigateToPage('settings', { settingsTab: 'local-connections' }) }}
                        onUseOffline={() => navigateToPage('workbench')} activeTab={accountTab} onTabChange={setAccountTab} /> : null}

                      {page === 'remote-desktop' || remoteDesktopOpened ? <div
                        className={`${styles['app-keepalive-page']} ${page === 'remote-desktop' ? styles['is-active'] : styles['is-hidden']}`}
                        inert={page !== 'remote-desktop'}
                      >
                        <RemoteDesktopPage
                          guideIntent={productTourDesktopIntent}
                          guided={productTourGuided}
                          active={page === 'remote-desktop'}
                          appearance={{ theme, language: data.settings.language }}
                          workflowShortcuts={data.settings.shortcuts}
                          workflowResetKey={workflowResetKey}
                          onDetachedChange={setWorkflowDetached}
                          onReturnToPage={() => navigateToPage('remote-desktop')}
                          workflow={gateways.desktopWorkflow}
                          workflowExchange={gateways.workflowExchange}
                          profiles={data.remoteDesktopProfiles}
                          hosts={data.hostAssets}
                          localHostId={localHostId}
                          sshAccessProfiles={data.sshAccessProfiles}
                          getHostIconUrl={getHostIconUrl}
                          onDirtyChange={setWorkflowDirty}
                          onOpenConnectionLauncher={() => openHostLauncher('remote_desktop')}
                          aiRuntimeGateway={gateways.aiRuntime}
                          onOpenAnalysisSettings={async () => { await navigateToPage('settings', { settingsTab: 'screen-analysis' }) }}
                          getAgentConnectionReferenceSnapshot={getAgentConnectionReferenceSnapshot}
                          onReferenceAgentConnection={referenceAgentConnection}
                        />
                      </div> : null}
                    </AppShell>
                    <AppSearchDialog api={gateways.search} open={noteSearch.open} epoch={noteEpoch}
                      close={noteSearch.close} beginSelection={noteSearch.beginSelection} openMatch={noteSearch.openMatch} />
                    </NoteForwardContext.Provider>
                    </NoteForwardNavigation.Provider>
                    </NoteNavigation.Provider>
                    {accountAuthOpen && page !== 'account' ? <AccountAuthDialog api={gateways.cloud} onClose={closeAccountAuth} onAuthenticated={completeAccountAuth}
                      guided={productTourGuided} onBusyChange={setAccountAuthBusy} /> : null}
                    <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} guided={productTourGuided}
                      transferGeneration={inboxGeneration}
                      settingsGateway={gateways.settings} aiRuntimeGateway={gateways.aiRuntime} analysisGateway={gateways.desktopWorkflow} initialTab={settingsInitialTab}
                       localConnections={<LocalConnectionsSettings gateway={gateways.settings} access={hostAccessGateway}
                         data={hostManagementData} getHostIconUrl={getHostIconUrl} disabled={actionBusy}
                         refreshCatalog={async signal => {
                           await gateways.settings.readModule('local_connections', signal)
                           if (!signal.aborted) await reloadCatalog(['hosts', 'remote_desktop_profiles'], () => !signal.aborted)
                         }}
                         credentialCreationGateway={{
                           create: input => actions.createCredential(input, true),
                           refresh: actions.refreshCredentials,
                           createKeyGateway: createCredentialGateway,
                         }} />}
                      codingAgentGateway={codingAgentGateway} onCodingAgentSettingsSaved={() => setCodingAgentSettingsVersion(version => version + 1)}
                      onDirtyChange={handleSettingsDirtyChange} onBusyChange={handleSettingsBusyChange}
                      language={data.settings.language} appearanceSettings={data.settings.appearance}
                      terminalSettings={data.settings.terminal} sshSmoothScrollEnabled={sshSmoothScrollEnabled}
                      completionSettings={data.settings.completion} connectionSettings={data.settings.connection}
                      shortcutSettings={data.settings.shortcuts} windowSettings={data.settings.window}
                      terminalFonts={data.terminalFonts} appVersion={appVersion}
                      dataPortabilityGateway={gateways.dataPortability} mountSettingsGateway={gateways.settings}
                      auditSettingsGateway={gateways.settings} agentSetupGateway={gateways.agentSetup}
                      integrationsGateway={gateways.agentIntegrations}
                      defaultModelStatusGateway={gateways.terminal} updatePreferencesRuntime={updatePreferencesRuntime}
                      actionBusy={actionBusy}
                      onLanguageChange={(language) => runAction(() => actions.setLanguage(language))}
                      onAppearanceSettingsChange={(appearance) => runAction(() => actions.setAppearanceSettings(appearance))}
                      onTerminalSettingsChange={saveTerminalSettings}
                      onSshSmoothScrollChange={(enabled) => { void smoothScroll.update({ ssh_smooth_scroll: enabled }) }}
                      onCompletionSettingsChange={saveCompletionSettings} onConnectionSettingsChange={saveConnectionSettings}
                      onShortcutSettingsChange={saveShortcutSettings}
                      onWindowSettingsChange={(windowSettings) => runAction(() => actions.setWindowSettings(windowSettings))}
                      onUploadTerminalFont={uploadTerminalFont} onDeleteTerminalFont={deleteTerminalFont} />
                    <ProductTourGuide
                      ready={productTourReady && !accountWelcomePending}
                      codingAgentAvailable={Boolean(codingAgentGateway)}
                      autoStartEligible={
                        data.credentials.length === 0
                        && data.hostAssets.length === 0
                        && data.hosts.length === 0
                      }
                      blocked={productTourBlocked}
                      isTransitionBlocked={isProductTourTransitionBlocked}
                      manualRequestKey={productTourRequestKey}
                      onPrepareStep={prepareProductTourStep}
                      onBlocked={showProductTourBlocked}
                      onError={showActionError}
                      onSessionChange={handleProductTourSessionChange}
                    />
                    <ConnectionLauncherRuntimeBridge
                      open={hostLauncherState.open}
                      instanceKey={hostLauncherState.instanceKey}
                      intent={hostLauncherState.intent}
                      data={hostLauncherData}
                      selectedHostId={selectedHostAssetIdStable}
                      actionBusy={actionBusy}
                      onClose={closeHostLauncher}
                      onSelectHost={setSelectedHostId}
                      onConnectSSHProfile={connectSSHProfileFromLauncher}
                      onCreateHost={openHostCreate}
                      onEditHost={openHostEdit}
                      onManageHostAccess={openHostAccess}
                      onOpenFileProfile={(profileId, hostId) => (
                        openFilesForProfile(profileId, hostId, true)
                      )}
                      onOpenForward={openTemporaryForwardForProfile}
                      onToggleFavorite={(hostId) => runAction(() => actions.toggleHostFavorite(hostId))}
                      onRefreshReachability={(hostIds, force) => actions.refreshHostReachability(hostIds, force)}
                      onRefreshSSHProfileReachability={launcherProfileReachability.refreshMany}
                      getHostIconUrl={getHostIconUrl}
                      onRemoteDesktopConnected={() => setPage('remote-desktop')}
                      onRemoteDesktopConnectionError={showActionError}
                    />
                    <RemoteDesktopConnectionCoordinator blocked={hostKeyApprovalBlocking} onBlockingChange={setDesktopConnectionBlocking} />
                  </RemoteDesktopRuntimeProvider>
                  <McpApprovalCoordinator blocked={hostKeyApprovalBlocking || desktopConnectionBlocking} preferredApprovalId={notificationApprovalId} />
                </GlobalFileSearchRuntimeProvider>
              </McpAccessRuntimeProvider>
            </CommandDispatchRuntimeProvider>
      <ConfirmDialog
        open={Boolean(pendingPage)}
        title={t(page === 'remote-desktop' ? 'desktopWorkflow.unsavedTitle' : page === 'hosts' ? 'hosts.unsavedTitle' : 'vault.unsavedTitle')}
        description={t(page === 'remote-desktop' ? 'desktopWorkflow.unsavedDescription' : page === 'hosts' ? 'hosts.leaveUnsavedDescription' : 'vault.unsavedDescription')}
        confirmLabel={t(page === 'remote-desktop' ? 'desktopWorkflow.discard' : page === 'hosts' ? 'hosts.discardAndContinue' : 'vault.discardAndContinue')}
        cancelLabel={t('app.cancel')}
        danger
        onCancel={() => {
          navigationResultRef.current?.(false)
          navigationResultRef.current = undefined
          if (pendingPage === 'agent' && !agentDetached) {
            clearAgentLaunchIntent()
          }
          setPendingPage(null)
        }}
        onConfirm={() => {
          if (hostNavigationBlockedRef.current || settingsBoundary.current.busy || noteSavingRef.current) return
          const nextPage = pendingPage
          setPendingPage(null)
          if (page === 'hosts') {
            setHostsDirty(false)
          } else if (page === 'vault') {
            setVaultDirty(false)
          } else if (page === 'remote-desktop') {
            setWorkflowDirty(false)
            setWorkflowResetKey(value => value + 1)
          }
          if (nextPage) {
            setPage(nextPage)
          }
          navigationResultRef.current?.(Boolean(nextPage))
          navigationResultRef.current = undefined
        }}
      />
      <HostKeyCoordinator
        api={gateways.hostKeys}
        enabled={apiReady && !coreFatal}
        hosts={data.hosts}
        onBlockingChange={setHostKeyApprovalBlocking}
      />
      {apiReady && !coreFatal && cloudStatus?.authenticated ? <AccountApprovalCoordinator key={cloudStatus.generation} api={gateways.cloud} status={cloudStatus}
        blocked={hostKeyApprovalBlocking || desktopConnectionBlocking} target={authorizationTarget} onClose={() => setAccountAuthorization(undefined)} /> : null}
      <CoreFatalDialog key={coreFatal?.code ?? 'none'} fatal={coreFatal} />
          </TerminalRuntimeProvider>
        </TransferRuntimeProvider>
      </FilesWorkspaceRuntimeProvider>
      </DirectoryMountProvider>
    </ShortcutRuntimeProvider>
  )
}

function readInitialTheme(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(APP_THEME_STORAGE_KEY)
    if (stored === 'dark' || stored === 'light') {
      return stored
    }
  } catch {
    // 本地存储不可用时继续使用系统主题作为启动回退值。
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

export default App

function shouldNotifyForwardFailure(event: ForwardEvent) {
  return event.type === 'error' || (event.forward.status === 'failed' && event.type !== 'snapshot')
}

function shouldNotifyForwardRuntimeError(event: ForwardEvent) {
  return event.type === 'update' && event.forward.status === 'running'
}

function notifyForwardError(
  event: ForwardEvent,
  notification: ReturnType<typeof AntdApp.useApp>['notification'],
  t: (key: string, options?: Record<string, unknown>) => string,
  failedRef: React.MutableRefObject<Set<string>>,
  runtimeRef: React.MutableRefObject<Map<string, string>>,
) {
  if (event.forward.status !== 'failed') {
    failedRef.current.delete(event.forward.id)
  }
  if (event.forward.last_error) {
    const previousError = runtimeRef.current.get(event.forward.id)
    if (shouldNotifyForwardRuntimeError(event) && previousError !== event.forward.last_error) {
      runtimeRef.current.set(event.forward.id, event.forward.last_error)
      notification.error({
        title: t('forwards.runtimeError', { mode: t(`forwards.modeName.${event.forward.mode}`) }),
        description: event.forward.last_error,
        duration: 6,
        role: 'alert',
        className: termousNotificationClassName,
      })
      return
    }
  } else {
    runtimeRef.current.delete(event.forward.id)
  }
  if (shouldNotifyForwardFailure(event) && !failedRef.current.has(event.forward.id)) {
    failedRef.current.add(event.forward.id)
    const recoveryFailed = (event.forward.reconnect_max_attempts ?? 0) > 0
    notification.error({
      title: t(recoveryFailed ? 'forwards.reconnectFailed' : 'forwards.startFailed'),
      description: event.message || event.forward.last_error || event.forward.status_message || t('app.error'),
      duration: 6,
      role: 'alert',
      className: termousNotificationClassName,
    })
  }
}

function readTimestamp(value?: string) {
  const timestamp = new Date(value ?? '').getTime()
  return Number.isFinite(timestamp) ? timestamp : 0
}
