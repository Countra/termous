import { useContext, useEffect, useEffectEvent, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, Drawer, Input, Modal } from 'antd'
import { Folder, FolderOpen, RefreshCw, Settings2, Unplug } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentGateway, CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import type { CodingAgentProject } from '#common/coding-workspace'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentItem, CodingAgentScope, CodingAgentSession } from '#common/coding-agent'
import { CodingAgentHost } from './hostControls'
import { getTermousBridge } from '#shared/bridge'
import { useElementWidth, usePersistentBooleanState, useRafResizablePanelWidth } from '#shared/hooks'
import { codingAgentEngineId, codingAgentSourceKey } from '#common/coding-agent'
import { FeedbackMessageScope, modalSurfaceStyles, PanelToggleButton, SelectControl, SidebarResizeHandle } from '#shared/ui'
import { useCodingAgent } from '../model/useCodingAgent'
import { useCodingAgentDirectory } from '../model/useCodingAgentDirectory'
import { useCodingAgentSettingsContext } from '../model/useSettingsContext'
import { CodingAgentSessionSettingsDialog } from './settings/CodingAgentSessionSettingsDialog'
import { fullAccessModeEnabled } from '../model/permissionPresets'
import { CodingAgentEngines } from './engines/CodingAgentEngines'
import { CodingAgentComposer } from './composer/CodingAgentComposer'
import { CodingAgentReadOnlyQueue } from './composer/queue/CodingAgentReadOnlyQueue'
import { usePlanReview } from '../model/usePlanReview'
import { latestCompletedPlan, latestHistoryPlan } from '../model/turnPresentation'
import { CodingAgentInteraction } from './CodingAgentInteraction'
import { CodingAgentQuestions } from './interactions/CodingAgentQuestions'
import { CodingAgentTimeline } from './timeline/CodingAgentTimeline'
import { CodingAgentSessionMenu } from './sessions/CodingAgentSessionMenu'
import { CodingAgentSessionFeatures } from './session-sidebar/CodingAgentSessionFeatures'
import { CodingAgentSessionList } from './sessions/CodingAgentSessionList'
import { CodingAgentSessionHome } from './sessions/CodingAgentSessionHome'
import { CodingAgentSessionContinue } from './sessions/CodingAgentSessionContinue'
import { CodingAgentDirectorySidebar } from './sessions/CodingAgentDirectorySidebar'
import { CodingAgentSessionRenameDialog } from './sessions/CodingAgentSessionRenameDialog'
import { CodingAgentSessionDeleteDialog } from './sessions/CodingAgentSessionDeleteDialog'
import { CodingAgentSessionDetailsDialog, type CodingAgentSessionDetailsTab } from './sessions/details/CodingAgentSessionDetailsDialog'
import { codingAgentEnginePresentation } from './engines/enginePresentation'
import { CodingAgentWorkspaceStartup } from './CodingAgentWorkspaceStartup'
import { CodingAgentIntegrations } from './integrations/CodingAgentIntegrations'
import type { McpSessionAuthorization } from './integrations/McpSessionAuthorization'
import type { McpIntegrationConfiguration } from '../model/useCodingAgentMcpStatus'
import { CodingAgentToolbarTooltip } from './primitives/CodingAgentToolbarTooltip'
import { CodingAgentOperationNotices } from './CodingAgentOperationNotices'
import { CodingAgentWorkspaceNotices } from './CodingAgentWorkspaceNotices'
import { CodingAgentPendingOperation, type CodingAgentOperationStore } from '../model/operation'
import styles from './CodingAgent.module.scss'

const minSidebarWidth = 216
const maxSidebarWidth = 480
const conversationMinWidth = 420

export function CodingAgentWorkspace({ api, workspaceApi, target, onOpenSettings, onOpenMCPSettings, mcpConfiguration, mcpAuthorization, integrationActive, settingsVersion, workbenchAction, operationStore }: {
  api: CodingAgentGateway
  workspaceApi?: CodingAgentWorkspaceGateway
  target?: { engine_id?: string; source_id: string; session_id: string }
  onOpenSettings?: () => void
  onOpenMCPSettings?: () => void
  mcpConfiguration?: McpIntegrationConfiguration | null
  mcpAuthorization?: McpSessionAuthorization
  integrationActive?: boolean
  settingsVersion?: number
  workbenchAction?: ReactNode
  operationStore?: CodingAgentOperationStore
}) {
  const { t } = useTranslation(), state = useCodingAgent(api, target, workspaceApi, settingsVersion, operationStore), [modal, holder] = Modal.useModal()
  const host = useContext(CodingAgentHost)
  const [listOpen, setListOpen] = useState(false), [create, setCreate] = useState(false), [directory, setDirectory] = useState('')
  const [sidebarCollapsed, setSidebarCollapsed] = usePersistentBooleanState('termous.coding-agent.sidebar-collapsed' + (host ? '.' + host.storageKey : ''), false), sidebarId = useId()
  const workspaceRef = useRef<HTMLElement>(null)
  const workspaceWidth = useElementWidth(workspaceRef)
  const resizeEnabled = state.initialized && state.connected && !sidebarCollapsed && workspaceWidth > 780
  const sidebarLimit = workspaceWidth
    ? Math.min(maxSidebarWidth, Math.max(minSidebarWidth, workspaceWidth - conversationMinWidth)) : maxSidebarWidth
  const sidebarResize = useRafResizablePanelWidth({
    storageKey: host ? 'termous.coding-agent.remote-session-list-width.v1' : 'termous.coding-agent.session-list-width.v1',
    defaultWidth: workspaceWidth > 0 && workspaceWidth <= 1000 ? 232 : 264, minWidth: minSidebarWidth, maxWidth: sidebarLimit,
    side: 'left', targetRef: workspaceRef, cssVariableName: '--workspace-sidebar-width', enabled: resizeEnabled,
  })
  const [rename, setRename] = useState<{ scope: CodingAgentScope; session: CodingAgentSession }>()
  const [deletion, setDeletion] = useState<{ source: string; generation: string; session: CodingAgentSession }>()
  const [sessionSettings, setSessionSettings] = useState<{ sourceKey: string; generation: string; sessionId: string }>()
  const [initialDetailTab, setInitialDetailTab] = useState<CodingAgentSessionDetailsTab>('overview')
  const [resumeAfterRead, setResumeAfterRead] = useState<string>()
  const can = (action: CodingAgentAction | 'answer' | 'approve') => !host || host.permits(state.selected, action)
  useEffect(() => { host?.select(state.selected) }, [host, state.selected])
  const scope = state.snapshot.connection
  const engine = codingAgentEngineId(scope)
  const presentation = codingAgentEnginePresentation(engine)
  const connectionStatus = t(`codingAgent.${scope.state}`, { defaultValue: scope.state })
  useEffect(() => { if (!state.connected) setListOpen(false) }, [state.connected])
  const organization = useCodingAgentDirectory(workspaceApi, scope, state.connected, state.search, state.archived, host?.storageKey, state.deletedSessions)
  const { refreshVisible } = organization
  const { refreshSelectedSession } = state
  useEffect(() => {
    if (!state.connected || state.snapshot.closing) return
    let lastRefresh = 0
    function syncSessionMetadata() {
      if (document.visibilityState !== 'visible' || Date.now() - lastRefresh < 1_000) return
      lastRefresh = Date.now()
      refreshVisible()
      refreshSelectedSession()
    }
    // 其他 Codex 客户端写入原生名称时，本连接可能收不到通知。
    window.addEventListener('focus', syncSessionMetadata)
    document.addEventListener('visibilitychange', syncSessionMetadata)
    const timer = window.setInterval(() => {
      if (document.hasFocus()) syncSessionMetadata()
    }, 30_000)
    return () => {
      window.removeEventListener('focus', syncSessionMetadata)
      document.removeEventListener('visibilitychange', syncSessionMetadata)
      window.clearInterval(timer)
    }
  }, [state.connected, state.snapshot.closing, refreshVisible, refreshSelectedSession])
  const [createProject, setCreateProject] = useState('')
  const session = state.selectedSession?.id === state.selected ? state.selectedSession : state.sessions.find((s) => s.id === state.selected) ?? state.snapshot.sessions.find((s) => s.id === state.selected)
  const sessionId = session?.id
  const integrationTarget = useMemo(() => sessionId && ({ session_id: sessionId, engine_id: engine, source_id: scope.source_id, generation: scope.generation }),
    [engine, scope.generation, scope.source_id, sessionId])
  const desktopBridge = !host && onOpenMCPSettings ? getTermousBridge() : undefined
  const skillBridge = desktopBridge?.skillInstall
  const sessionTitle = session?.title || session?.preview || t('codingAgent.untitled')
  const sessionArchived = session?.archived ?? state.archived
  const configuration = useCodingAgentSettingsContext(api, scope, session?.directory ?? '', state.connected && (!host || host.full))
  const activeSessionSettings = state.connected && sessionSettings && sessionSettings.sessionId === session?.id
    && sessionSettings.sourceKey === codingAgentSourceKey(scope) && sessionSettings.generation === scope.generation
    ? sessionSettings : undefined
  useEffect(() => {
    if (!activeSessionSettings) setSessionSettings(undefined)
  }, [activeSessionSettings])
  const fullAccessEnabled = !!state.settings && fullAccessModeEnabled(state.settings.value)
  const running = session?.status === 'inProgress' || session?.status === 'active'
  const interrupts = state.presentation.interrupts
  const stopping = useSyncExternalStore(interrupts.subscribe, () => running && !!session?.turn_id && interrupts.has(scope, session.id, session.turn_id))
  const interactions = state.snapshot.interactions.filter(item => item.session_id === state.selected)
  const isQuestionnaire = (item: typeof interactions[number]) => item.kind === 'questions' && item.supported && item.questions.length > 0 && item.decisions.includes('submit')
  const questionnaires = interactions.filter(isQuestionnaire)
  const questionnaire = questionnaires.find(item => item.blocking && item.state === 'pending')
    ?? questionnaires.find(item => item.state === 'pending')
    ?? questionnaires[0]
  const planAvailable = scope.capabilities.plan?.available ?? false
  const canReview = planAvailable && session?.loaded && session.execution_settings?.mode === 'plan' && !sessionArchived && !session.failure
    && session.input_allowed !== false && !interactions.some(item => item.blocking) && !running && !session.compacting
  const nativeReview = scope.capabilities.plan_review?.available === true
  const reviewDocument = usePlanReview(api, scope, nativeReview && canReview ? session.id : undefined, session?.turn_id, state.setError)
  const history = useMemo(() => {
    if (!reviewDocument || !state.history) return state.history
    return { ...state.history, items: state.history.items.map(item => item.kind === 'plan' && item.id === reviewDocument.item_id && item.turn_id === reviewDocument.turn_id
      ? { ...item, text: reviewDocument.text, truncated: false } : item) }
  }, [reviewDocument, state.history])
  const planReview = canReview ? nativeReview
    ? reviewDocument && JSON.stringify([reviewDocument.turn_id, reviewDocument.item_id, reviewDocument.digest])
    : latestCompletedPlan(history, session.turn_id) : undefined
  const sidebarPlan = useMemo<CodingAgentItem | undefined>(() => {
    const item = latestHistoryPlan(history)
    if (!reviewDocument) return item
    const metadata = item?.turn_id === reviewDocument.turn_id && item.id === reviewDocument.item_id ? item : undefined
    return { ...metadata, kind: 'plan', id: reviewDocument.item_id, turn_id: reviewDocument.turn_id,
      text: reviewDocument.text, status: 'completed', truncated: false }
  }, [history, reviewDocument])
  const pending = state.pendingCommand
  const awaitingTurn = pending?.action === 'send' && pending.sessionId === state.selected && pending.generation === scope.generation
    && pending.previousTurnId === session?.turn_id
  const showTurnActivity = !session?.compacting && !interactions.some(item => item.blocking && (!item.turn_id || !session?.turn_id || item.turn_id === session.turn_id))
  const renameCurrent = rename?.scope.source_id === scope.source_id && rename?.scope.generation === scope.generation && state.connected
  const openRename = (value: CodingAgentSession) => { setListOpen(false); setRename({ scope, session: value }) }
  function openSessionSettings(id: string) {
    if (activeSessionSettings?.sessionId === id) return
    configuration.refresh()
    setSessionSettings({ sourceKey: codingAgentSourceKey(scope), generation: scope.generation, sessionId: id })
  }
  function openSettings() {
    if (state.connected && session) openSessionSettings(session.id)
    else onOpenSettings?.()
  }
  const inspected = state.properties
  const inspectedOrganization = inspected && organization.find(inspected.session.id)?.organization
  function openSessionDetails(value: CodingAgentSession, initialTab: CodingAgentSessionDetailsTab = 'overview') {
    setListOpen(false)
    setInitialDetailTab(initialTab)
    state.inspect(value)
  }
  const command = (action: CodingAgentAction, body?: Partial<CodingAgentCommand>) => state.command(action, body)
  const composer = session && !sessionArchived && (!host || can('send') || can('steer')) ? <CodingAgentComposer key={`composer:${codingAgentSourceKey(scope)}:${scope.generation}:${session.id}`}
    api={api} scope={scope} sessionId={session.id} directory={session.directory} models={state.models}
    queueVersion={state.queueRevision}
    queuePending={state.operations.some(operation => operation.session_id === session.id && operation.source_id === scope.source_id
      && operation.generation === scope.generation && operation.action.startsWith('queue-')
      && (operation.state === 'submitted' || operation.state === 'uncertain'))}
    settings={{ model: session.model, ...session.execution_settings }} context={configuration.data} usage={state.usage ?? session.usage}
    compacting={session.compacting} goal={session.goal} goalCapability={scope.capabilities.goal} retry={state.refresh}
    fullAccessEnabled={fullAccessEnabled} openMcpDetails={() => openSessionDetails(session, 'mcp')}
    running={running} stopping={stopping} loaded={session.loaded && session.input_allowed !== false && !state.snapshot.closing} busy={state.busy}
    turnId={session.turn_id} planAvailable={planAvailable} planReview={planReview} reviewDocument={reviewDocument} drafts={state.presentation.drafts}
    draftKey={`${codingAgentSourceKey(scope)}:${session.id}`} send={command} upload={(file, signal) => api.upload(scope, file, session.id, signal)}
    onError={(error, operation) => state.report('composer', error, operation ?? 'command')} /> : null
  const archiveSelected = () => modal.confirm({ rootClassName: modalSurfaceStyles.root, title: t('codingAgent.archive'), content: t('codingAgent.confirmArchive'), onOk: () => command('archive', { confirmed: true }) })
  const actionUnavailable = state.disconnecting || state.snapshot.closing
  const mutationUnavailable = actionUnavailable || state.busy
  const sourceKey = codingAgentSourceKey(scope)
  const activeDeletion = deletion?.source === sourceKey && deletion.generation === scope.generation ? deletion : undefined
  const deletionId = activeDeletion?.session.id
  const deleteReceipt = state.operations.find(operation => operation.action === 'delete' && operation.source_id === scope.source_id &&
    operation.session_id === deletionId && (operation.state === 'uncertain' || operation.state === 'submitted'))
  const deleteAvailable = state.connected && !actionUnavailable && !!scope.capabilities['command/delete']?.available && (!host || host.full)
  function deleteAction(target: CodingAgentSession) {
    if (!deleteAvailable || target.subagent || state.deletedSessions.has(target.id)) return
    return () => setDeletion({ source: sourceKey, generation: scope.generation, session: target })
  }
  const liveDeletion = state.snapshot.sessions.find(value => value.id === deletionId)
    ?? (session?.id === deletionId ? session : undefined) ?? activeDeletion?.session
  const deletionRunning = !!liveDeletion && (['active', 'inProgress', 'uncertain'].includes(liveDeletion.status) || liveDeletion.compacting)
  const deleteBlocked = deletionId && state.deletedSessions.has(deletionId) ? t('codingAgent.diagnostic.reasons.session_not_found')
    : !deleteAvailable ? t('codingAgent.deleteSessionDialog.unavailable')
      : deletionRunning
        ? t('codingAgent.diagnostic.reasons.delete_running')
        : mutationUnavailable ? t('codingAgent.diagnostic.reasons.busy') : undefined
  const unresolved = (id: string, action: 'resume' | 'fork') => state.operations.some(operation => operation.source_id === scope.source_id
    && operation.generation === scope.generation && operation.session_id === id && operation.action === action
    && (operation.state === 'uncertain' || operation.state === 'submitted'))
  function continueSession(id: string) {
    if (!state.connected || state.archived || actionUnavailable || state.pendingCommand || state.isResuming(id) || unresolved(id, 'resume')) return
    void state.command('resume', { confirmed: true }, id).catch(() => { /* 命令层展示占用状态、待确认回执或实际错误。 */ })
  }
  const resumeSelected = useEffectEvent(continueSession)
  const resumeAllowed = !!resumeAfterRead && state.selected === resumeAfterRead && host?.permits(resumeAfterRead, 'resume')
  useEffect(() => {
    if (!resumeAllowed || !resumeAfterRead) return
    setResumeAfterRead(undefined)
    if (!state.selectedSession?.loaded) resumeSelected(resumeAfterRead)
  }, [resumeAllowed, resumeAfterRead, state.selectedSession?.loaded])
  async function forkSession(id: string) {
    if (mutationUnavailable || unresolved(id, 'fork')) return
    const projectId = organization.find(id)?.organization?.project_id
    try {
      const result = await state.command('fork', { project_id: projectId }, id)
      if (workspaceApi) {
        organization.refresh()
        if ('organization_pending' in result && result.organization_pending) organization.setError(t('codingAgent.organizationPending'))
      }
    } catch { /* 命令层保留错误及待确认操作。 */ }
  }
  function openDirectorySession(id: string, summary: CodingAgentSession, continueOnSelect: boolean) {
    const known = state.snapshot.sessions.find(value => value.id === id)
      ?? (session?.id === id ? session : state.sessions.find(value => value.id === id))
      ?? summary
    state.select(id, known)
    setListOpen(false)
    setResumeAfterRead(undefined)
    if (continueOnSelect && !known.loaded) {
      if (!host || host.permits(id, 'resume')) continueSession(id)
      else setResumeAfterRead(id)
    }
  }
  function openCreate(project?: CodingAgentProject) {
    if (host && !host.create) return
    const chosen = project ?? (host && !host.full ? organization.state.projects.find(p => host.createInProject(p.id)) : undefined)
    setCreateProject(chosen?.id ?? '')
    if (chosen || host) setDirectory(chosen?.directories.length === 1 ? chosen.directories[0].path : '')
    state.clear('create')
    setListOpen(false); setCreate(true)
  }
  async function start() {
    try {
      const result = await state.command('start', { directory, project_id: createProject || undefined })
      setCreate(false)
      organization.refresh()
      if ('organization_pending' in result && result.organization_pending) organization.setError(t('codingAgent.organizationPending'))
      if (!host && state.settings) await state.saveSettings({ recent_directories: [directory, ...state.settings.value.recent_directories.filter(d => d !== directory)].slice(0, 20) })
    } catch (error) {
      if (error instanceof CodingAgentPendingOperation) setCreate(false)
    }
  }
  const visibleOperations = state.operations.filter(operation => operation.source_id === scope.source_id &&
    (!operation.session_id || operation.session_id === state.selected || operation.action === 'start' || operation.action === 'fork' || operation.action === 'delete') &&
    operation.id !== deleteReceipt?.id)
  const sessionList = () => workspaceApi ? <CodingAgentDirectorySidebar showSearch={false} directory={organization} source={scope.source_id} engine={engine} sessions={state.snapshot.sessions} pending={new Set(state.snapshot.interactions.filter(i => i.state === 'pending').map(i => i.session_id))} selected={state.selected} query={state.search} archived={state.archived} connected={state.connected}
    select={openDirectorySession} search={state.setSearch} setArchived={state.setArchived} create={openCreate} rename={openRename} properties={openSessionDetails} deleteAction={deleteAction}
    archive={value => { modal.confirm({ rootClassName: modalSurfaceStyles.root, title: t('codingAgent.archive'), content: t('codingAgent.confirmArchive'), onOk: () => state.command('archive', { confirmed: true }, value.id) }) }} />
    : <CodingAgentSessionList showSearch={false} query={state.search} sessions={state.sessions} selected={state.selected} archived={state.archived} next={state.next} select={id => { state.select(id); setListOpen(false) }} search={state.setSearch} setArchived={state.setArchived} more={state.moreSessions} create={() => openCreate()} rename={openRename} properties={openSessionDetails} deleteAction={deleteAction} />
  const conversationHeader = <>
    <h2 className={styles['conversation-title']}>
      <Folder size={15} aria-hidden="true" />
      <span title={sessionTitle}>{sessionTitle}</span>
    </h2>
    {session && !session.subagent && integrationTarget && desktopBridge && onOpenMCPSettings && (api.integration || skillBridge?.management) && (
      <CodingAgentIntegrations key={JSON.stringify([engine, scope.source_id, scope.generation, session.id])} target={integrationTarget}
        bridge={skillBridge} gateway={api} loaded={session.loaded} active={integrationActive !== false}
        configuration={mcpConfiguration} authorization={mcpAuthorization} onOpenMCP={onOpenMCPSettings} />
    )}
    {session && !session.subagent && <CodingAgentSessionMenu key={JSON.stringify([scope.generation, session.id])}
      permitted={host && (action => action === 'properties' || can(action))} archived={sessionArchived} onAction={action => {
        if (action === 'settings') openSessionSettings(session.id)
        else if (action === 'rename') openRename(session)
        else if (action === 'properties') openSessionDetails(session)
        else if (action === 'archive') archiveSelected()
        else if (action === 'fork') void forkSession(session.id)
        else void command(action).catch(() => undefined)
      }} />}
  </>
  const showSettings = (state.connected || !state.initialized) && (session ? can('settings') : !!onOpenSettings)
  const settingsLabel = t(state.connected && session ? 'codingAgent.sessionSettings' : 'codingAgent.settingsTitle')
  const refreshLabel = t('codingAgent.refreshWorkspace')
  const disconnectLabel = t('codingAgent.disconnect')
  const openSessionsLabel = t('codingAgent.openSessions')
  const toggleSessionsLabel = t(sidebarCollapsed ? 'codingAgent.showSessions' : 'codingAgent.hideSessions')
  const feedbackScope = JSON.stringify(['coding-agent', sidebarId, codingAgentSourceKey(scope), scope.generation])
  return <FeedbackMessageScope scope={feedbackScope} active={integrationActive !== false}><section
    ref={workspaceRef} className={styles.workspace} data-surface={host ? 'remote' : undefined} aria-label={t('codingAgent.title')}>
    {holder}
    <CodingAgentWorkspaceNotices state={state} creating={create} futureTarget={state.connected && !!target && codingAgentSourceKey(target) !== codingAgentSourceKey(scope)} />
    <header className={styles.header}>
      <div className={styles.heading}>
        {state.connected && <>
          <CodingAgentToolbarTooltip title={toggleSessionsLabel}>
            <PanelToggleButton side="left" expanded={!sidebarCollapsed} className={styles['desktop-list-button']}
              aria-label={toggleSessionsLabel} aria-controls={sidebarId} onClick={() => setSidebarCollapsed(value => !value)} />
          </CodingAgentToolbarTooltip>
          <CodingAgentToolbarTooltip title={openSessionsLabel}>
            <PanelToggleButton side="left" expanded={listOpen} className={styles['mobile-list-button']}
              aria-label={openSessionsLabel} onClick={() => setListOpen(true)} />
          </CodingAgentToolbarTooltip>
        </>}
        {state.connected ? <><presentation.Icon size={18} /><h1 title={presentation.name}>{presentation.name}</h1>
          <CodingAgentToolbarTooltip title={connectionStatus}>
            <span className={styles['connection-status']} role="img" aria-label={connectionStatus} data-connected />
          </CodingAgentToolbarTooltip>
        </> : <h1>{t('codingAgent.title')}</h1>}
      </div>
      <div className={styles.actions}>
        {(showSettings || state.connected) && <div className={styles['engine-actions']}>
          {showSettings && <CodingAgentToolbarTooltip title={settingsLabel}><Button type="text" aria-label={settingsLabel}
            className={styles['header-action']} icon={<Settings2 size={16} aria-hidden="true" />} onClick={openSettings} /></CodingAgentToolbarTooltip>}
          {state.connected && <>
            <CodingAgentToolbarTooltip title={refreshLabel}><Button type="text" aria-label={refreshLabel}
              className={styles['header-action']} icon={<RefreshCw size={16} aria-hidden="true" />}
              onClick={() => { state.refresh(); organization.refresh(); configuration.refresh() }} /></CodingAgentToolbarTooltip>
            <CodingAgentOperationNotices operations={visibleOperations} check={async operation => { await state.reconcile(operation) }}
              buttonClassName={styles['header-action']} />
            {(!host || host.full) && <CodingAgentToolbarTooltip title={state.disconnecting ? t('codingAgent.disconnecting') : disconnectLabel}>
              <Button type="text" danger aria-label={disconnectLabel} aria-busy={state.disconnecting} loading={state.disconnecting}
                className={styles['header-action']} icon={<Unplug size={17} aria-hidden="true" />} onClick={() => modal.confirm({
                  rootClassName: modalSurfaceStyles.root, title: disconnectLabel, content: t('codingAgent.confirmDisconnect'),
                  okText: t('codingAgent.confirm'), cancelText: t('codingAgent.cancel'), onOk: state.disconnect,
                })} />
            </CodingAgentToolbarTooltip>}
          </>}
        </div>}
        {workbenchAction && <div className={styles['workbench-action']}>{workbenchAction}</div>}
      </div>
    </header>
    {state.snapshot.interactions.length > 0 && <div className={styles.pending}>{state.snapshot.interactions.map((i) => <Button key={i.id} size="small" onClick={() => { setSessionSettings(undefined); state.select(i.session_id) }}>{t('codingAgent.pending')}</Button>)}</div>}
    {!state.initialized ? <CodingAgentWorkspaceStartup error={state.startupError} retry={state.retryStartup} /> : <div className={styles.body} data-sidebar-resizing={sidebarResize.resizing || undefined}>
      {state.connected && <nav id={sidebarId} aria-label={t('codingAgent.history')} className={styles.sidebar} data-tour="coding-agent-sessions" data-collapsed={sidebarCollapsed || undefined} aria-hidden={sidebarCollapsed || undefined} inert={sidebarCollapsed}><div className={styles['sidebar-content']}>{sessionList()}</div></nav>}
      {resizeEnabled && <SidebarResizeHandle controls={sidebarId} resize={sidebarResize} />}
      {!state.connected ? <CodingAgentEngines api={api} settings={state.launcherSettings} settingsError={state.settingsError} retrySettings={state.retrySettings} connection={scope}
        closing={state.disconnecting || state.snapshot.closing} onConnected={state.accept} onOpenSettings={onOpenSettings}
        retryDisconnect={!host || host.full ? state.disconnect : undefined} disconnecting={state.disconnecting} />
        : !state.selected ? <CodingAgentSessionHome engine={engine} creatingDisabled={host?.create === false || state.busy || state.disconnecting || state.snapshot.closing}
          onCreate={() => openCreate()} />
          : <CodingAgentSessionFeatures api={api} scope={scope} root={host ? '' : state.selected}
            subagents={!!scope.capabilities.subagents?.available && !session?.subagent}
            events={state.subagentEvents} showReasoning={state.settings?.value.show_reasoning_summaries}
            header={conversationHeader} directory={session?.directory} plan={sidebarPlan}>
          <div className={styles.conversation}>
        <CodingAgentTimeline awaitingTurn={showTurnActivity && awaitingTurn} activeTurnId={showTurnActivity && running ? session?.turn_id : undefined}
          failure={session?.failure} failed={session?.status === 'failed' || session?.status === 'systemError'}
          historyUnavailable={!!state.feedback.history}
          showReasoningSummaries={state.settings?.value.show_reasoning_summaries} api={api} scope={scope} session={state.selected} directory={session?.directory} key={`timeline:${scope.generation}:${state.selected}`} history={history} reading={state.reading} older={state.older} newer={state.newer} latest={state.latest} processViews={state.presentation.processViews} />
        {host && !composer && session && state.selectedSession?.id === session.id && (scope.capabilities.project_queue?.available || scope.capabilities['command/queue-add']?.available) &&
          <CodingAgentReadOnlyQueue key={session.id} api={api} scope={scope} id={session.id} version={state.queueRevision} />}
        {interactions.filter(item => !isQuestionnaire(item)).map((i) => <CodingAgentInteraction key={`${scope.generation}:${i.id}`} value={i} disabled={!can(i.kind === 'questions' ? 'answer' : 'approve')} answer={(decision, fields) => api.answer(scope, i.id, decision, fields, i.session_id, i.turn_id)} onError={state.setError} />)}
        {!session?.subagent && (questionnaire ? <CodingAgentQuestions key={JSON.stringify([scope.generation, state.selected, questionnaire.id])}
          value={questionnaire} disabled={state.snapshot.closing || !can('answer')} answer={fields => api.answer(scope, questionnaire.id, 'submit', fields, questionnaire.session_id, questionnaire.turn_id)} onError={state.setError}
          deferredContent={questionnaires.some(item => item.blocking) ? undefined : composer} />
          : session?.loaded ? composer : session && !sessionArchived && <CodingAgentSessionContinue
            inUse={state.sessionInUse} continuing={state.isResuming(session.id)}
            forking={pending?.sessionId === session.id && pending.action === 'fork'}
            continueDisabled={!can('resume') || actionUnavailable || !!state.pendingCommand || state.isResuming(session.id) || unresolved(session.id, 'resume')}
            forkDisabled={!can('fork') || mutationUnavailable || unresolved(session.id, 'fork')}
            onContinue={() => continueSession(session.id)} onFork={() => void forkSession(session.id)} />)}
      </div></CodingAgentSessionFeatures>}
    </div>}
    <Drawer open={state.connected && listOpen} onClose={() => setListOpen(false)} placement="left" title={t('codingAgent.history')} styles={{ body: { padding: 0 } }} destroyOnHidden>{state.connected && listOpen && sessionList()}</Drawer>
    <Modal rootClassName={modalSurfaceStyles.root} open={create} title={t('codingAgent.newSession')} onCancel={() => setCreate(false)} onOk={start} confirmLoading={state.busy} okButtonProps={{ disabled: !directory.trim() }} destroyOnHidden>
      {workspaceApi && <label className={styles.field}>{t('codingAgent.project')}<SelectControl value={createProject} options={[...(!host || host.full ? [{ value: '', label: t('codingAgent.otherSessions') }] : []), ...organization.state.projects.filter(p => !host || host.createInProject(p.id)).map(project => ({ value: project.id, label: project.name }))]} onChange={value => { setCreateProject(value); const project = organization.state.projects.find(p => p.id === value); setDirectory(project?.directories.length === 1 ? project.directories[0].path : '') }} /></label>}<label className={styles.field}>{t('codingAgent.directory')}<Input value={directory} onChange={(e) => setDirectory(e.target.value)} suffix={<Button type="text" aria-label={t('codingAgent.chooseDirectory')} icon={<FolderOpen size={15} />} onClick={() => { void (host ? host.pick({ directory, projectId: createProject }) : getTermousBridge()?.files?.pickDirectory())?.then((paths) => { if (paths[0]) setDirectory(paths[0]) }).catch((e: Error) => state.setError(e.message)) }} />} /></label><SelectControl className={styles.recent} aria-label={t('codingAgent.recentDirectories')} placeholder={t('codingAgent.recentDirectories')} value={undefined} options={[...new Set([...(organization.state.projects.find(p => p.id === createProject)?.directories.map(d => d.path) ?? []), ...(state.settings?.value.recent_directories ?? [])])].map(d => ({ value: d, label: d }))} onChange={setDirectory} /></Modal>
    {activeSessionSettings && session && <CodingAgentSessionSettingsDialog
      key={`${codingAgentSourceKey(scope)}:${scope.generation}:${session.id}`} engine={engine} session={session} usage={state.usage ?? session.usage}
      context={configuration.data} contextError={configuration.error} contextLoading={configuration.loading} retry={configuration.refresh}
      busy={state.busy || state.snapshot.closing || sessionArchived} fullAccessEnabled={fullAccessEnabled}
      apply={async options => { await state.command('settings', { options }, activeSessionSettings.sessionId) }}
      close={() => setSessionSettings(current => current === activeSessionSettings ? undefined : current)}
      openGlobalSettings={onOpenSettings} />}
    {rename && renameCurrent && <CodingAgentSessionRenameDialog key={`${rename.scope.generation}:${rename.session.id}`} title={rename.session.title} busy={state.busy}
      save={title => state.command('rename', { title }, rename.session.id)} close={() => setRename(value => value === rename ? undefined : value)} />}
    {activeDeletion && <CodingAgentSessionDeleteDialog key={`${activeDeletion.generation}:${activeDeletion.session.id}`}
      title={activeDeletion.session.title || activeDeletion.session.preview || t('codingAgent.untitled')}
      blocked={deleteBlocked} receipt={deleteReceipt} targetMissing={state.deletedSessions.has(activeDeletion.session.id)}
      remove={() => state.command('delete', { confirmed: true }, activeDeletion.session.id)} check={state.reconcile}
      close={() => setDeletion(value => value === activeDeletion ? undefined : value)} />}
    {inspected && <CodingAgentSessionDetailsDialog
      key={JSON.stringify([codingAgentSourceKey(scope), scope.generation, inspected.session.id, initialDetailTab])}
      {...inspected} api={api} connection={scope} initialTab={initialDetailTab} organization={inspectedOrganization}
      projectName={organization.state.projects.find(project => project.id === inspectedOrganization?.project_id)?.name} />}
  </section></FeedbackMessageScope>
}
