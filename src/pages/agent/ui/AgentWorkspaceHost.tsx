import { useAgentHostDesktopSources } from '../model/host/useAgentHostDesktopSources.ts'
import { useAgentNavigation } from '../model/host/useAgentNavigation.ts'
import { useAgentIntegrationActions } from '../model/host/useAgentIntegrationActions.ts'
import { useAgentLocalDirectory } from '../model/host/useAgentLocalDirectory.ts'
import { useAgentDesktopTasks } from '../model/host/useAgentDesktopTasks.ts'
import type { AgentDesktopResourceState } from '#entities/agent'
import {
  isAgentModelRunnable,
  type AgentFileResourceState,
  type AgentLaunchIntent,
  type AgentReferenceTargetsSnapshot,
  type AgentResourceReferenceLaunch,
  type AgentSSHResourceState,
  type AgentSession,
  type AgentSlashCandidateCatalog
} from '#entities/agent'
import { isTransientRemoteReadError } from '#entities/remote-control'
import {
  agentApprovalModeFromBypass,
  agentApprovalModeToBypass,
  type AgentApprovalMode,
} from '#features/agent-approval-policy'
import {
  AgentDraftSessionCoordinator,
  AgentWorkspaceController,
  loadAgentMessageText,
  projectAgentReferenceTargets,
  useAgentArchives,
  useAgentQueuedTurnEditOwners,
  useAgentSessionManagement,
  useAgentTerminalReferenceImport,
  type AgentWorkspaceGateway
} from '#features/agent-runtime'
import { loadAgentModelCatalog, type AgentSetupGateway } from '#features/agent-setup'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { resolveAgentModelReasoningLevel } from '../model/agentModelSelection.ts'
import {
  agentRunInteractionBlocked,
  agentWorkspaceInfrastructureReady,
  latestSessionRun,
  projectAgentMessages,
  projectAgentModelOptions
} from '../model/agentWorkspaceProjection.ts'
import { createAgentMessageProjector } from '../model/agentMessageProjectionCache.ts'
import { createAgentSessionProjector } from '../model/agentSessionProjectionCache.ts'
import { createOperationBusy, notifyError, type AgentOperationBusy } from '../model/host/agentHostHelpers.ts'
import { createAgentQueueActions } from '../model/host/createAgentQueueActions.ts'
import { createAgentResourceActions } from '../model/host/createAgentResourceActions.ts'
import { createAgentSessionActions } from '../model/host/createAgentSessionActions.ts'
import { createAgentSlashActions } from '../model/host/createAgentSlashActions.ts'
import { createAgentSubmissionActions } from '../model/host/createAgentSubmissionActions.ts'
import { projectAgentSurfaceStatus } from '../model/host/projectAgentSurfaceStatus.ts'
import { useAgentAttachmentWorkspace } from '../model/host/useAgentAttachmentWorkspace.ts'
import { useAgentDraftOwnership } from '../model/host/useAgentDraftOwnership.ts'
import { useAgentOperationLanes } from '../model/host/useAgentOperationLanes.ts'
import { useAgentResourceWorkspace } from '../model/host/useAgentResourceWorkspace.ts'
import { useAgentSetupState } from '../model/host/useAgentSetupState.ts'
import type { AgentSurfaceModel } from '../model/surface/agentSurfaceModel.ts'
import { useAgentSyncWarning } from '../model/useAgentSyncWarning.ts'
import { loadAgentFinalText } from '#features/agent-runtime'
import { projectConversationMessages } from '../model/agentConversationProjection.ts'

const noSSHResources: AgentSSHResourceState[] = []
const noSlashCandidates: AgentSlashCandidateCatalog = {
  session: { ssh: [], file: [] },
  profile: { ssh: [], file: [] },
}

export function AgentWorkspaceHost({
  integrationsGateway,
  backgroundActive = false,
  feedback,
  renderSurface,
  notificationSessionId,
  onNotificationSessionHandled,
  onSessionDeleted,
  gateway,
  setupGateway,
  sshResources = noSSHResources,
  sshResourcesReady = false,
  fileResources = [],
  fileResourcesReady = sshResourcesReady,
  sshProfileResourcesReady = fileResourcesReady,
  desktopResources: providedDesktopResources = [],
  desktopResourcesReady = false,
  workflowResourcesReady = false,
  slashCandidates: providedSlashCandidates = noSlashCandidates,
  enabled,
  active,
  guided = false,
  launchIntent,
  onLaunchIntentHandled,
  onRuntimeSummaryChange,
  onReferenceTargetsChange,
  onOpenSettings,
  onOpenModelSettings,
  remote = false,
}: {
  integrationsGateway?: import('#entities/agent-integrations').AgentIntegrationsGateway
  backgroundActive?: boolean
  feedback: import('../model/surface/agentFeedback.ts').AgentFeedback
  renderSurface: (model: AgentSurfaceModel) => import('react').ReactNode
  gateway: AgentWorkspaceGateway
  setupGateway: Pick<AgentSetupGateway, 'readiness' | 'modelProviders' | 'models'> & Partial<Pick<AgentSetupGateway, 'setup' | 'subscribeChanges'>>
  remote?: boolean
  sshResources?: AgentSSHResourceState[]
  sshResourcesReady?: boolean
  sshProfileResourcesReady?: boolean
  fileResources?: AgentFileResourceState[]
  fileResourcesReady?: boolean
  desktopResources?: AgentDesktopResourceState[]
  desktopResourcesReady?: boolean
  workflowResourcesReady?: boolean
  slashCandidates?: AgentSlashCandidateCatalog
  enabled: boolean
  active: boolean
  guided?: boolean
  notificationSessionId?: string
  onNotificationSessionHandled?: () => void
  onSessionDeleted?: (sessionId: string) => void
  launchIntent?: AgentLaunchIntent | null
  onLaunchIntentHandled?: (key: number) => void
  onRuntimeSummaryChange?: (snapshot: {
    agentRunCount: number
    snapshotComplete: boolean
  }) => void
  onReferenceTargetsChange?: (snapshot: AgentReferenceTargetsSnapshot) => void
  onOpenSettings?: () => void
  onOpenModelSettings?: () => void
}) {
  const { t } = useTranslation()
  const { notification, modal } = feedback
  const controller = useMemo(() => new AgentWorkspaceController({ gateway }), [gateway])
  const draftSessionCoordinator = useMemo(() => new AgentDraftSessionCoordinator(), [])
  const getQueuedEditOwner = useAgentQueuedTurnEditOwners(controller)
  const [composerFocusKey, setComposerFocusKey] = useState(0)
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const conversationVersion = useSyncExternalStore(controller.conversation.subscribe, controller.conversation.getSnapshot, controller.conversation.getSnapshot)
  const management = useAgentSessionManagement(controller, gateway, state.sessions, enabled && active)
  const [archivesOpen, setArchivesOpen] = useState(false)
  const archives = useAgentArchives(gateway, archivesOpen && enabled && active, state.sessions)
  const [notificationArchive, setNotificationArchive] = useState<string>()
  useEffect(() => {
    if (!active || !state.snapshot_complete || !notificationSessionId) return
    if (controller.getSnapshot().sessions.some(session => session.id === notificationSessionId)) {
      controller.selectSession(notificationSessionId)
      onNotificationSessionHandled?.()
      return
    }
    const abort = new AbortController()
    void gateway.session(notificationSessionId, abort.signal).then(session => {
      if (abort.signal.aborted) return
      if (session.archived_at) { setArchivesOpen(true); setNotificationArchive(session.id) }
      else onNotificationSessionHandled?.()
    }).catch(() => {
      if (!abort.signal.aborted) { notification.error({ message: t('agent.error.degraded') }); onNotificationSessionHandled?.() }
    })
    return () => abort.abort()
  }, [active, controller, gateway, notificationSessionId, onNotificationSessionHandled, state.snapshot_complete, notification, t])
  useEffect(() => {
    if (!notificationArchive || archives.listLoading || !archives.sessions.some(session => session.id === notificationArchive)) return
    archives.selectSession(notificationArchive)
    setNotificationArchive(undefined)
    onNotificationSessionHandled?.()
  }, [notificationArchive, archives, onNotificationSessionHandled])
  const [draftGroupId, setDraftGroupId] = useState<string>()

  const [operationsBySession, setOperationsBySession] = useState<Record<string, AgentOperationBusy>>({})
  const operationBusy = operationsBySession[state.selected_session_id ?? "new"] ?? createOperationBusy()

  const [dismissedProfileConnectionKey, setDismissedProfileConnectionKey] = useState<string>()
  const [slashExecutionSessionIds, setSlashExecutionSessionIds] = useState<ReadonlySet<string>>(() => new Set())

  const operationBusyRef = useRef<Record<string, AgentOperationBusy>>({})

  const notificationRef = useRef(notification)
  const tRef = useRef(t)
  const previousQueuedTurnEditSessionIdsRef = useRef(new Map<string, string>())
  const previousReferenceTargetsRef = useRef('')
  const committedQueuedTurnEditSessionIdsRef = useRef(new Set<string>())
  const slashCandidatesRef = useRef<AgentSlashCandidateCatalog>(noSlashCandidates)
  const sshResourcesRef = useRef<readonly AgentSSHResourceState[]>(noSSHResources)
  const slashExecutionSessionIdsRef = useRef(new Set<string>())
  notificationRef.current = notification
  tRef.current = t
  const { readiness, setReadiness, providers, models, setupLoading, draftModelId, setDraftModelId, draftReasoningLevel, setDraftReasoningLevel, activeSetupEpochRef, activeSetupAbortRef, acceptSetupSnapshot, markActiveSetupReady, captureSetupValidity, hydrateActiveSetup, activeSetupReady, activeSetupFailed } = useAgentSetupState({ setupGateway, controller, remote, notificationRef, tRef, enabled, active, guided })
  const hostSources = useAgentHostDesktopSources(gateway, enabled && active && !remote && readiness?.mcp_policy?.host_desktop?.read === true)
  const desktopResources = useMemo(() => [...providedDesktopResources, ...hostSources.resources], [providedDesktopResources, hostSources.resources])
  const slashCandidates = useMemo(() => ({ ...providedSlashCandidates, session: { ...providedSlashCandidates.session, desktop: [...(providedSlashCandidates.session.desktop ?? []), ...hostSources.candidates] } }), [providedSlashCandidates, hostSources.candidates])

  const providerById = useMemo(
    () => new Map(providers.map((provider) => [provider.id, provider])),
    [providers],
  )
  const modelById = useMemo(
    () => new Map(models.map((model) => [model.id, model])),
    [models],
  )
  const firstRunnableModelId = useMemo(
    () => models.find((model) => isAgentModelRunnable(model, providerById.get(model.provider_id)))?.id,
    [models, providerById],
  )
  const workspaceModelOptions = useMemo(
    () => projectAgentModelOptions(models, providerById),
    [models, providerById],
  )
  const projectSessions = useMemo(() => createAgentSessionProjector(), [])
  const projectSearchSessions = useMemo(() => createAgentSessionProjector(), [])
  const workspaceSessions = useMemo(
    () => projectSessions(state.sessions, models, providers, state.runs),
    [projectSessions, models, providers, state.runs, state.sessions],
  )
  const searchSessions = useMemo(
    () => projectSearchSessions(management.searchResults, models, providers, state.runs),
    [projectSearchSessions, management.searchResults, models, providers, state.runs],
  )
  const archiveMessages = useMemo(() => projectConversationMessages(archives.conversation, archives.selectedSessionId,
    archives.conversation.supported ? [] : archives.messages, {}, messages => projectAgentMessages(messages, undefined, [])),
  // 过程缓存变化不修改外层消息，独立版本必须参与归档投影失效。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [archives.conversation, archives.conversationVersion, archives.selectedSessionId, archives.messages])
  const referenceTargets = useMemo(() => projectAgentReferenceTargets(state, enabled), [state, enabled])
  useEffect(() => {
    const signature = JSON.stringify(referenceTargets)
    if (signature === previousReferenceTargetsRef.current) return
    previousReferenceTargetsRef.current = signature
    onReferenceTargetsChange?.(referenceTargets)
  }, [onReferenceTargetsChange, referenceTargets])

  useEffect(() => {
    if (draftGroupId && !state.session_groups.some(({ id }) => id === draftGroupId)) setDraftGroupId(undefined)
  }, [draftGroupId, state.session_groups])

  useEffect(() => {
    if (!enabled) return
    controller.start()
    return () => controller.close()
  }, [controller, enabled])

  useEffect(() => {
    onRuntimeSummaryChange?.({
      agentRunCount: Object.keys(state.active_run_ids).length,
      snapshotComplete: enabled && state.snapshot_complete,
    })
  }, [enabled, onRuntimeSummaryChange, state.active_run_ids, state.snapshot_complete])

  const { perform, performResourceMutation } = useAgentOperationLanes({ controller, operationBusyRef, setOperationsBySession, notificationRef, tRef, remote })

  const changeApprovalMode = useCallback(async (mode: AgentApprovalMode) => {
    if (remote) throw new Error('REMOTE_OPERATION_UNSUPPORTED')
    const policy = readiness?.mcp_policy
    if (!policy) throw new Error('AGENT_MCP_POLICY_MISSING')
    const isCurrent = captureSetupValidity()
    const updated = await perform(async () => {
      try {
        const next = await gateway.updateMcpPolicy({
          approval_bypass: agentApprovalModeToBypass(mode),
          sync_scopes: false,
          expected_revision: policy.revision,
        })
        // 离页或重新水合后，旧策略回执不能覆盖当前页面的审批模式。
        if (!isCurrent()) return
        setReadiness((current) => current ? { ...current, mcp_policy: next } : current)
      } catch (error) {
        if (!isCurrent()) return
        try {
          const nextReadiness = await setupGateway.readiness()
          if (isCurrent()) setReadiness(nextReadiness)
        } catch {
          // 保留原始策略更新错误；后续刷新仍会重新获取权威状态。
        }
        if (isCurrent()) throw error
      }
    })
    if (!updated) throw new Error('AGENT_MCP_POLICY_UPDATE_FAILED')
  }, [captureSetupValidity, gateway, perform, readiness?.mcp_policy, setReadiness, setupGateway, remote])

  const selected = state.sessions.find((session) => session.id === state.selected_session_id)
  const reviewSessionId = selected?.id
  const archiveReviewSessionId = archives.selectedSession?.id
  const loadFileReview = useMemo<NonNullable<AgentSurfaceModel['workspace']>['onLoadFileReview']>(() => gateway.fileReview && reviewSessionId
    ? (id, digest, cursor) => gateway.fileReview!(reviewSessionId, id, digest, cursor) : undefined, [gateway, reviewSessionId])
  const loadArchiveFileReview = useMemo<NonNullable<AgentSurfaceModel['archive']>['onLoadFileReview']>(() => gateway.fileReview && archiveReviewSessionId
    ? (id, digest, cursor) => gateway.fileReview!(archiveReviewSessionId, id, digest, cursor) : undefined, [gateway, archiveReviewSessionId])
  const newSessionModelId = draftModelId
    ?? readiness?.settings.default_model_id
    ?? firstRunnableModelId
  const newSessionModel = newSessionModelId ? modelById.get(newSessionModelId) : undefined
  const newSessionModelRunnable = Boolean(newSessionModel && isAgentModelRunnable(
    newSessionModel,
    providerById.get(newSessionModel.provider_id),
  ))
  const newSessionReasoningLevel = resolveAgentModelReasoningLevel(
    newSessionModel,
    draftReasoningLevel ?? newSessionModel?.effective_default_reasoning_level ?? 'off',
  )
  const workspaceInfrastructureReady = Boolean(
    readiness && agentWorkspaceInfrastructureReady(readiness),
  )
  const { createDraftSession, ensureDraftSession, ensureAttachmentSession } = useAgentDraftOwnership({ controller, newSessionModelId, modelById, providerById, tRef, draftGroupId, newSessionReasoningLevel, setDraftGroupId, draftSessionCoordinator })
  const integrationActions = useAgentIntegrationActions(integrationsGateway,selected?.id,ensureAttachmentSession)
  const localDirectoryActions = useAgentLocalDirectory(gateway, selected?.id, ensureAttachmentSession)

  const { loadAttachmentContent, loadToolImage, draftAttachments, queuedTurnEditAttachments } = useAgentAttachmentWorkspace({ notificationRef, tRef, gateway, ensureAttachmentSession, controller, committedQueuedTurnEditSessionIdsRef, getQueuedEditOwner, state, previousQueuedTurnEditSessionIdsRef })

  const syncWarningVisible = useAgentSyncWarning(
    activeSetupFailed ? 'setup' : state.error_code,
    remote && !activeSetupFailed && isTransientRemoteReadError({ code: state.error_code }),
  )
  const selectedRun = useMemo(() => {
    if (!selected) return undefined
    const activeRun = selected && state.active_run_ids[selected.id] ? state.runs[state.active_run_ids[selected.id]!] : undefined
    return activeRun?.session_id === selected.id
      ? activeRun
      : latestSessionRun(selected.id, state.runs)
  }, [selected, state.active_run_ids, state.runs])
  const selectedMessageEntities = selected ? state.messages[selected.id] : undefined
  const selectedRunEvents = selectedRun ? state.run_events[selectedRun.id] : undefined
  const navigateMessage = useCallback((messageId: string, requestId: string) => {
    if (!selected?.id) return Promise.reject(new Error('AGENT_NAVIGATION_UNAVAILABLE'))
    return controller.navigateMessage(selected.id, messageId, requestId)
  }, [controller, selected?.id])
  const cancelNavigation = useCallback(() => controller.cancelNavigation(), [controller])
  const navigationVersion = `${selectedRun?.id ?? ''}:${selectedRun?.status ?? ''}:${selectedMessageEntities?.filter(message => message.role === 'user').map(message => message.id).join(',') ?? ''}`
  const navigation = useAgentNavigation(gateway, active ? selected?.id : undefined, navigationVersion, navigateMessage, cancelNavigation,
    state.navigation_target?.session_id === selected?.id ? state.navigation_target : undefined)
  const archiveNavigation = useAgentNavigation(gateway, archivesOpen && active ? archives.selectedSessionId : undefined,
    archives.selectedSession?.revision.toString() ?? '', archives.navigateMessage, archives.cancelNavigation, archives.navigationTarget)
  const projectMessages = useMemo(() => createAgentMessageProjector(), [])
  const projectedMessages = useMemo(
    () => active ? projectConversationMessages(controller.conversation, selected?.id, selectedMessageEntities ?? [], state.runs, messages => projectMessages(messages, selectedRun, selectedRunEvents ?? [])) : [],
    // 读取器身份固定，独立展示订阅的版本变化负责使该投影缓存失效。
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, projectMessages, controller, conversationVersion, selected?.id, selectedMessageEntities, selectedRun, selectedRunEvents, state.runs],
  )
  const onDesktopTasksSettled = useCallback(() => {
    if (selected?.id && selectedRun?.status === 'completed' && controller.conversation.supported
      && !controller.conversation.window(selected.id)?.historical
      && controller.conversation.window(selected.id)?.items.find(item => item.message.id === selectedRun.assistant_message_id)?.content.scope === 'full') void controller.conversation.load(selected.id)
  }, [controller, selected?.id, selectedRun?.status, selectedRun?.assistant_message_id])
  const workspaceMessages = useAgentDesktopTasks(gateway, selectedRun, projectedMessages, active && enabled, onDesktopTasksSettled)
  const selectedQueuedTurnEdit = selected ? state.queued_turn_edits?.[selected.id] : undefined
  const selectedQueuedTurns = selected ? state.queued_turns?.[selected.id] ?? [] : []
  const selectedQueueState = selected ? state.queue_states?.[selected.id] : undefined
  const { recovery, profileConnection, connectSSHProfileBinding, profileConnectionPresentationKey, projectedDraftAttachments, resources, currentSlashCandidates, resourceContexts, notifyResourceBindingCompleted } = useAgentResourceWorkspace({ controller, notificationRef, tRef, gateway, selected, enabled, active, state, selectedQueueState, sshResources, readiness, backgroundActive, setDismissedProfileConnectionKey, remote, selectedQueuedTurnEdit, queuedTurnEditAttachments, getQueuedEditOwner, draftAttachments, slashCandidates, fileResources, desktopResources, slashCandidatesRef, sshResourcesRef, workflowResourcesReady, desktopResourcesReady, fileResourcesReady, sshProfileResourcesReady, sshResourcesReady })

  const approvalBypass = readiness?.mcp_policy?.approval_bypass
  const createReferenceSession = useCallback(async (request: AgentResourceReferenceLaunch) => {
    let selectionRevision = controller.getSnapshot().selection_intent_revision
    const pendingDraftSession = draftSessionCoordinator.acquire(selectionRevision)
    if (pendingDraftSession) {
      let attachmentSession: AgentSession | undefined
      try {
        attachmentSession = await pendingDraftSession.catch(() => undefined)
      } finally {
        draftSessionCoordinator.release(pendingDraftSession)
      }
      const current = controller.getSnapshot()
      // 附件会话自动选中仍属于原发起动作；等待期间的用户选择不得被后续创建覆盖。
      if (attachmentSession && current.selected_session_id === attachmentSession.id
        && current.selection_intent_revision === selectionRevision + 1) {
        selectionRevision = current.selection_intent_revision
      }
    }
    return createDraftSession(request.resource_reference, selectionRevision)
  }, [controller, createDraftSession, draftSessionCoordinator])
  const referenceImport = useAgentTerminalReferenceImport({
    paused: guided,
    intent: launchIntent ?? undefined,
    controller,
    active,
    ready: enabled && activeSetupReady && readiness?.status === 'ready' && workspaceInfrastructureReady && state.snapshot_complete,
    modelReady: newSessionModelRunnable,
    resourcesReady: { ssh_session: sshResourcesReady, file_profile: fileResourcesReady, desktop_session: desktopResourcesReady },
    resources,
    createSession: createReferenceSession,
    getOwnerId: (sessionId) => getQueuedEditOwner(sessionId) ?? 'draft',
    addReference: (sessionId, request, ownerId) => {
      if (ownerId !== 'draft' && committedQueuedTurnEditSessionIdsRef.current.has(sessionId)) {
        throw new Error('AGENT_TERMINAL_REFERENCE_EDIT_SAVING')
      }
      return (ownerId === 'draft' ? draftAttachments : queuedTurnEditAttachments)
        .addTerminalReference(sessionId, { text: request.text, origin: request.origin }, ownerId)
    },
    onHandled: onLaunchIntentHandled,
    onFocus: () => setComposerFocusKey((current) => current + 1),
  })
  const reference: AgentSurfaceModel['reference'] = active ? {
    job: referenceImport.current,
    resources: resources,
    onConfirm: referenceImport.confirm,
    onRetry: referenceImport.retry,
    onDismiss: referenceImport.dismiss,
    onOpenSettings: onOpenSettings,
  } : undefined
  const approvalPolicy = useMemo(() => activeSetupReady && approvalBypass !== undefined
    ? {
      status: 'ready' as const,
      mode: agentApprovalModeFromBypass(approvalBypass),
      ...(remote ? { readOnly: true } : {}),
    }
    : { status: 'unavailable' as const }, [activeSetupReady, approvalBypass, remote])

  const readinessView: AgentSurfaceModel['readiness'] = {
    readiness: readiness,
    loading: setupLoading || operationBusy.workspace,
    onRefresh: () => void hydrateActiveSetup(activeSetupEpochRef.current),
    remote: remote,
    onPrepare: remote || !setupGateway.setup ? undefined : () => void perform(async () => {
      if (!enabled || !active) return
      const epoch = activeSetupEpochRef.current
      activeSetupAbortRef.current?.abort()
      const requestAbort = new AbortController()
      activeSetupAbortRef.current = requestAbort
      try {
        const result = await setupGateway.setup!(requestAbort.signal)
        requestAbort.signal.throwIfAborted()
        const catalog = await loadAgentModelCatalog(setupGateway, requestAbort.signal)
        if (requestAbort.signal.aborted || activeSetupEpochRef.current !== epoch) return
        acceptSetupSnapshot(result, catalog.providers, catalog.models)
        markActiveSetupReady(epoch)
      } catch (error) {
        // 离页会撤销本次准备，迟到响应不再加载目录或更新当前页面。
        if (!requestAbort.signal.aborted) throw error
      } finally {
        if (activeSetupAbortRef.current === requestAbort) activeSetupAbortRef.current = null
      }
    }),
  }
  if (!enabled || !readiness || readiness.status !== 'ready' || !workspaceInfrastructureReady) {
    return renderSurface({ readiness: readinessView,
      onRefreshSetup: () => void hydrateActiveSetup(activeSetupEpochRef.current) })
  }

  const { resourceRunBlocked, resourceRecoveryBlocked, resourceConnectionBlocked, activeRun, selectedModel, selectedReasoningLevel, selectedModelRunnable, queuedTurnCounts, slashExecutionCurrent, slashAvailability, inspector } = projectAgentSurfaceStatus({ resourceContexts, recovery, profileConnection, selected, state, modelById, newSessionModelId, newSessionReasoningLevel, providerById, selectedQueuedTurns, slashExecutionSessionIds, activeSetupReady, workspaceInfrastructureReady, selectedQueuedTurnEdit, operationBusy, workflowResourcesReady, remote, desktopResourcesReady, readiness })

  const { executeSlashCommand } = createAgentSlashActions({ slashExecutionSessionIdsRef, setSlashExecutionSessionIds, modal, t, controller, slashAvailability, ensureDraftSession, notificationRef, tRef, remote, slashCandidatesRef, recovery, profileConnection, readiness, connectSSHProfileBinding, performResourceMutation, notifyResourceBindingCompleted, sshResourcesRef, draftSessionCoordinator, setDraftGroupId, setComposerFocusKey })

  const sessionActions = createAgentSessionActions({ workspaceInfrastructureReady, controller, setDraftGroupId, readiness, firstRunnableModelId, modelById, setDraftModelId, setDraftReasoningLevel, activeRun, workspaceSessions, management, draftAttachments, notificationRef, tRef, remote, perform, selected, providerById, newSessionReasoningLevel, selectedModel, onSessionDeleted })

  const submissionActions = createAgentSubmissionActions({ activeSetupReady, workspaceInfrastructureReady, perform, controller, slashExecutionSessionIdsRef, resourceRunBlocked, selected, recovery, profileConnection, draftSessionCoordinator, newSessionModelId, modelById, providerById, t, draftGroupId, newSessionReasoningLevel, setDraftModelId, setDraftReasoningLevel, setDraftGroupId, draftAttachments, resourceContexts })

  const queueActions = createAgentQueueActions({ selected, workspaceInfrastructureReady, perform, slashExecutionSessionIdsRef, recovery, profileConnection, controller, draftAttachments, resourceContexts, committedQueuedTurnEditSessionIdsRef })

  const resourceActions = createAgentResourceActions({ selected, controller, readiness, connectSSHProfileBinding, performResourceMutation, recovery })

  const workspace: AgentSurfaceModel['workspace'] = {
    ...navigation,
    ...integrationActions,
    ...localDirectoryActions,
    composerFocusKey: composerFocusKey,
    composerActive: active,
    sessions: workspaceSessions,
    session_management: {
      groups: state.session_groups,
      pendingIds: management.pendingIds,
      disabled: !state.snapshot_complete || state.phase === 'reconnecting',
      searchQuery: management.query,
      searchResults: searchSessions,
      searchLoading: management.searchLoading,
      searchError: management.searchError,
      onSearchQueryChange: management.setQuery,
      onSearchRetry: management.reloadSearch,
      onRename: async (id, title) => { await management.metadata(id, { title }) },
      onPin: async (id, pinned) => { await management.metadata(id, { pinned }) },
      onMoveToGroup: async (id, groupId, unpin) => {
        await management.metadata(id, { group_id: groupId ?? '', ...(unpin ? { pinned: false } : {}) })
      },
      onCreateGroup: management.createGroup,
      onRenameGroup: management.renameGroup,
      onDeleteGroup: management.deleteGroup,
      onMoveGroup: management.moveGroup,
      onMovePin: management.movePin,
      onMoveSession: management.moveSession,
      onOpenArchives: () => setArchivesOpen(true),
    },
    selected_session_id: state.selected_session_id,
    messages: workspaceMessages,
    models: workspaceModelOptions,
    selected_model_id: selected?.model_id ?? newSessionModelId,
    default_model_id: readiness.settings.default_model_id ?? firstRunnableModelId,
    selected_reasoning_level: selectedReasoningLevel,
    response_options_overridden: !selected && (draftModelId !== undefined || draftReasoningLevel !== undefined),
    approval_policy: approvalPolicy,
    inspector: inspector,
    draft: state.drafts[selected?.id ?? 'new']?.text ?? '',
    draft_attachments: projectedDraftAttachments,
    queued_turns: selectedQueuedTurns,
    queued_turn_counts: queuedTurnCounts,
    queue_state: selectedQueueState,
    queued_turn_edit: selectedQueuedTurnEdit,
    supports_images: selectedRun && selectedRun.id === activeRun?.id
      ? selectedRun.model_snapshot.supports_images
      : selectedModel?.supports_images ?? false,
    model_runnable: selectedModelRunnable,
    show_turn_token_usage: readiness.settings.show_turn_token_usage,
    loading: state.phase === 'loading' || Boolean(selected && controller.conversation.window(selected.id)?.loading),
    busy: operationBusy.workspace,
    queue_busy: operationBusy.queue,
    stop_busy: operationBusy.stop,
    active_run: activeRun ? {
      session_id: activeRun.session_id,
      status: activeRun.status,
    } : undefined,
    run_blocked: !activeSetupReady || agentRunInteractionBlocked(
      activeRun?.id,
      selectedRun,
      state.runtime_status,
    ),
    resource_run_blocked: resourceRunBlocked,
    resource_contexts: resourceContexts,
    execution_blocked: !workspaceInfrastructureReady,
    resource_recovery_blocked: resourceRecoveryBlocked || resourceConnectionBlocked || slashExecutionCurrent,
    resource_recovery_disabled: !enabled || !state.snapshot_complete || Boolean(selected?.archived_at)
      || Boolean(activeRun && activeRun.session_id === selected?.id),
    slashCandidates: currentSlashCandidates,
    slashAvailability: slashAvailability,
    sshProfileAssociationMode: readiness?.settings.connect_ssh_profile_on_bind ? 'immediate' : 'on_demand',
    profileConnection: profileConnectionPresentationKey
      && profileConnectionPresentationKey === dismissedProfileConnectionKey
      ? undefined
      : profileConnection.state ? {
        operation: profileConnection.state.view?.operation,
        checking: profileConnection.state.checking,
        submitting: profileConnection.state.submitting,
        uncertain: profileConnection.state.uncertain,
        reconciling: profileConnection.state.reconciling,
        error_code: profileConnection.state.error_code,
      } : undefined,
    ...sessionActions,
    onOpenSettings: onOpenModelSettings ?? onOpenSettings ?? (() => undefined),
    onDraftChange: (value) => controller.updateDraft(selected?.id ?? 'new', value),
    onAttachFiles: (files) => {
      const selection = controller.getSnapshot()
      const sessionId = selection.selected_session_id
      if (!sessionId && !workspaceInfrastructureReady) return Promise.resolve()
      const ownerId = sessionId ? getQueuedEditOwner(sessionId) ?? 'draft' : 'draft'
      const attachments = ownerId === 'draft' ? draftAttachments : queuedTurnEditAttachments
      if (sessionId) return attachments.add(files, { sessionId, ownerId })
      return attachments.add(files, undefined, () => {
        const latest = controller.getSnapshot()
        return !latest.selected_session_id && latest.selection_intent_revision === selection.selection_intent_revision
      })
    },
    onRemoveAttachment: selected && selectedQueuedTurnEdit
      ? queuedTurnEditAttachments.remove
      : draftAttachments.remove,
    onRetryAttachment: selected && selectedQueuedTurnEdit
      ? queuedTurnEditAttachments.retry
      : draftAttachments.retry,
    onLoadAttachmentContent: loadAttachmentContent,
    onLoadProcess: controller.conversation.supported && selected ? (id, direction) => controller.conversation.loadProcess(selected.id, id, direction) : undefined,
    onReleaseProcess: controller.conversation.supported ? id => controller.conversation.releaseProcess(id) : undefined,
    onLoadFinalText: controller.conversation.supported && selected ? id => loadAgentFinalText(gateway, selected.id, id) : undefined,
    conversationError: selected ? controller.conversation.window(selected.id)?.error : undefined,
    onRetryConversation: selected ? () => controller.conversation.load(selected.id) : undefined,
    onLoadMessageText: gateway.timelineSupported && selected ? async id => {
      const message = controller.getSnapshot().messages[selected.id]?.find(message => message.id === id)
        ?? controller.conversation.window(selected.id)?.items.find(item => item.message.id === id)?.message
      if (!message) throw new Error('AGENT_MESSAGE_NOT_FOUND')
      return loadAgentMessageText(gateway, message)
    } : undefined,
    onLoadToolImage: loadToolImage,
    onLoadFileReview: loadFileReview,
    onLoadOlder: (controller.conversation.supported || gateway.timelineSupported) && selected && controller.canLoadOlder(selected.id) ? async () => {
      try { await controller.loadHistory(selected.id) } catch (error) { notifyError(notificationRef.current, tRef.current, error, 'generic', remote) }
    } : undefined,
    onLoadNewer: (controller.conversation.supported || gateway.timelineSupported) && selected && controller.viewingHistory(selected.id) ? async () => {
      try { await controller.loadHistory(selected.id, 'after') } catch (error) { notifyError(notificationRef.current, tRef.current, error, 'generic', remote) }
    } : undefined,
    onLoadLatest: (controller.conversation.supported || gateway.timelineSupported) && selected ? async () => {
      try { await controller.loadLatest(selected.id) } catch (error) { notifyError(notificationRef.current, tRef.current, error, 'generic', remote) }
    } : undefined,
    onExecuteSlashCommand: executeSlashCommand,
    onCancelProfileConnection: async () => selected
      ? profileConnection.coordinator.cancel(selected.id)
      : false,
    onRetryProfileConnection: async () => {
      const latest = controller.getSnapshot().sessions.find(({ id }) => id === selected?.id)
      if (!latest) return false
      setDismissedProfileConnectionKey(undefined)
      return profileConnection.coordinator.retry(latest)
    },
    onDismissProfileConnection: () => {
      if (profileConnectionPresentationKey) {
        setDismissedProfileConnectionKey(profileConnectionPresentationKey)
      }
    },
    ...submissionActions,
    onStop: async () => { await perform(() => controller.stopActiveRun(), 'generic', 'stop') },
    onContextCompressionPendingChange: (enabled) => {
      if (!selected || !workspaceInfrastructureReady) return
      try {
        controller.setContextCompressionPending(selected.id, enabled)
      } catch {
        notifyError(notificationRef.current, tRef.current, undefined, 'generic', remote)
      }
    },
    onRetryContext: () => {
      if (selected) void controller.reloadContext(selected.id)
    },
    ...queueActions,
    onRetryUsage: () => {
      if (selected) void controller.reloadUsage(selected.id)
    },
    onApprovalModeChange: changeApprovalMode,
    ...resourceActions,
    onRemoveResourceBinding: async (kind) => {
      if (!selected) return false
      return performResourceMutation(
        selected.id,
        () => controller.removeResourceBinding(selected.id, selected.revision, kind),
      )
    },
  }
  const archive: AgentSurfaceModel['archive'] = {
    onLoadProcess: archives.conversation.supported && archives.selectedSessionId ? (id, direction) => archives.conversation.loadProcess(archives.selectedSessionId!, id, direction) : undefined,
    onReleaseProcess: archives.conversation.supported ? id => archives.conversation.releaseProcess(id) : undefined,
    onLoadFinalText: archives.conversation.supported && archives.selectedSessionId ? id => loadAgentFinalText(gateway, archives.selectedSessionId!, id) : undefined,
    ...archiveNavigation,
    open: archivesOpen && enabled && active,
    groups: state.session_groups,
    pendingIds: management.pendingIds,
    sessions: archives.sessions,
    query: archives.query,
    listLoading: archives.listLoading,
    listError: archives.listError,
    selectedSession: archives.selectedSession,
    messages: archiveMessages,
    previewLoading: archives.previewLoading,
    previewError: archives.previewError,
    showTurnTokenUsage: readiness.settings.show_turn_token_usage,
    onClose: () => setArchivesOpen(false),
    onQueryChange: archives.setQuery,
    onSelect: archives.selectSession,
    onReload: archives.reload,
    onReloadPreview: archives.reloadPreview,
    onLoadMessageText: gateway.timelineSupported ? async id => {
      const message = archives.messages.find(message => message.id === id)
      if (!message) throw new Error('AGENT_MESSAGE_NOT_FOUND')
      return loadAgentMessageText(gateway, message)
    } : undefined,
    onLoadOlder: archives.loadOlder,
    onLoadNewer: archives.loadNewer,
    onLoadAttachmentContent: loadAttachmentContent,
    onLoadToolImage: loadToolImage,
    onLoadFileReview: loadArchiveFileReview,
    onRestore: async (session) => {
      const selection = controller.getSnapshot()
      try {
        await management.metadata(session.id, { archived: false }, session)
        archives.removeSession(session.id)
        const current = controller.getSnapshot()
        if (current.selection_intent_revision === selection.selection_intent_revision
          && current.selected_session_id !== selection.selected_session_id) {
          controller.selectSession(selection.selected_session_id)
        }
      } catch (error) { archives.reload(); throw error }
    },
    onDelete: async (session) => {
      try {
        await management.perform([session.id], () => controller.deleteSession(session.id, session.revision))
        onSessionDeleted?.(session.id)
        archives.removeSession(session.id)
      } catch (error) { archives.reload(); throw error }
    },
  }
  return renderSurface({
    reference, workspace, archive,
    warning: activeSetupFailed && syncWarningVisible ? 'setup' : state.error_code && syncWarningVisible ? state.phase === 'reconnecting' ? 'reconnecting' : 'degraded' : undefined,
    onRetry: () => { if (activeSetupFailed) void hydrateActiveSetup(activeSetupEpochRef.current); else void perform(() => controller.reload()) },
    onRefreshSetup: () => void hydrateActiveSetup(activeSetupEpochRef.current),
  })
}
