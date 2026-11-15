import type {
  AgentMessage,
  AgentQueuedTurn,
  AgentQueuedTurnMovePlacement,
  AgentQueuedTurnOrderChange,
  AgentRun,
  AgentRunEvent,
  AgentSession,
  AgentSessionInput,
  AgentSessionMetadataInput,
  AgentSessionMoveInput,
  AgentSessionUpdateInput,
  AgentResourceBindingUpdateInput,
  AgentResourceKind,
} from '#entities/agent'
import { isAgentRunTerminal } from '#entities/agent'
import type { AgentRuntimeStatus } from '#common/contracts'
import { subscribeLocalWorkspace, type AgentWorkspaceSubscription, type AgentWorkspaceObserver } from '../api/agentSubscription.ts'
import type { AgentWorkspaceGateway } from '../api/agentRuntimeGateway.ts'
import { loadAgentMessages } from './loadAgentMessages.ts'
import { applyAgentMessageRead } from '../model/agentMessageRead.ts'
import { AgentContentWindow, mergeTimelineMessages, timelineBoundary } from '../model/agentContentWindow.ts'
import { AgentConversationReader } from './AgentConversationReader.ts'
import {
  activeAgentRun,
  applyAgentWorkspaceEvent,
  createAgentWorkspaceState,
  mergeAgentRunEvents,
  replaceAgentMessages,
  replaceAgentQueueState,
  replaceAgentQueuedTurn,
  replaceAgentQueuedTurns,
  replaceAgentRun,
  replaceAgentSessions,
  mergeAgentSessionGroups,
  selectAgentSession,
  setAgentDraft,
  setAgentQueuedTurnEdit,
  type AgentWorkspaceState,
} from '../model/agentWorkspaceState.ts'
import {
  acceptAgentSessionContext,
  agentContextCompressionStatus,
  beginAgentSessionContextLoad,
  failAgentSessionContextLoad,
  setAgentContextCompressionPending,
} from '../model/agentWorkspaceContext.ts'
import {
  acceptAgentSessionUsage,
  beginAgentSessionUsageLoad,
  failAgentSessionUsageLoad,
} from '../model/agentWorkspaceUsage.ts'
import {
  decodeAgentWorkspaceEvent,
  type AgentWorkspaceEvent,
} from '../model/agentRuntimeProtocol.ts'

const reconnectInitialDelay = 500
const reconnectMaximumDelay = 5_000
const usageRefreshDelay = 750
const streamRenderDelay = 64
const maximumPageCount = 100

type AgentMutationLane = 'workspace' | `queue:${string}` | `control:${string}` | `session:${string}` | `session-create:${number}` | `group:${string}` | 'group-create' | 'group-order' | 'pin-order' | 'session-order'

interface AgentStreamNotification {
  run_id: string
  generation: number
  sequence: number
}

export interface AgentWorkspaceControllerOptions {
  gateway: AgentWorkspaceGateway
  socketFactory?: (url: string) => WebSocket
  newClientRequestID?: () => string
  setTimer?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void
}

export class AgentWorkspaceControllerError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = 'AgentWorkspaceControllerError'
    this.code = code
  }
}

export class AgentWorkspaceController {
  readonly conversation: AgentConversationReader
  private readonly contentWindow = new AgentContentWindow()
  private state = createAgentWorkspaceState()
  private readonly listeners = new Set<() => void>()
  private readonly gateway: AgentWorkspaceGateway
  private readonly socketFactory: (url: string) => WebSocket
  private readonly newClientRequestID: () => string
  private readonly setTimer: NonNullable<AgentWorkspaceControllerOptions['setTimer']>
  private readonly clearTimer: NonNullable<AgentWorkspaceControllerOptions['clearTimer']>
  private socket: AgentWorkspaceSubscription | null = null
  private snapshotSocket: AgentWorkspaceSubscription | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined
  private streamNotificationTimer: ReturnType<typeof setTimeout> | undefined
  private readonly pendingStreamNotifications = new Map<string, AgentStreamNotification>()
  private reconnectDelay = reconnectInitialDelay
  private disposed = true
  private authorityVersion = 0
  private hydrateController: AbortController | null = null
  private readonly runHydrations = new Map<string, {
    controller: AbortController
    dirty: boolean
    promise: Promise<void>
  }>()
  private readonly messageHydrations = new Map<string, AbortController>()
  private navigationHydration?: AbortController
  private readonly contextHydrations = new Map<string, {
    controller: AbortController
    dirty: boolean
    promise: Promise<void>
    checkpointRun?: AgentStreamNotification
  }>()
  private readonly usageHydrations = new Map<string, {
    controller: AbortController
    dirty: boolean
    promise: Promise<void>
  }>()
  private readonly usageRefreshTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly queuedTurnRequests = new Map<string, { fingerprint: string; clientRequestID: string }>()
  private readonly queueAuthorityVersions = new Map<string, number>()
  private readonly queueReads = new Map<string, number>()
  private errorVersion = 0
  private readonly runAuthorityVersions = new Map<string, number>()
  private readonly mutations = new Map<AgentMutationLane, Promise<unknown>>()
  private readonly removedSessionIDs = new Set<string>()
  private readonly removedGroupIDs = new Set<string>()
  private groupAuthorityVersion = 0
  private groupReadRequest = 0
  private sessionAuthorityVersion = 0
  private unsubscribeRuntime?: () => void

  constructor(options: AgentWorkspaceControllerOptions) {
    this.gateway = options.gateway
    this.conversation = new AgentConversationReader(options.gateway)
    this.conversation.subscribe(() => {
      if (this.disposed) return
      const messages = this.conversation.retainRuntime(this.state.messages, this.state.runs, this.state.selected_session_id)
      if (messages !== this.state.messages) this.state = this.contentWindow.apply({ ...this.state, messages })
      this.notifyListeners()
    })
    this.socketFactory = options.socketFactory ?? ((url) => new WebSocket(url))
    this.newClientRequestID = options.newClientRequestID ?? defaultClientRequestID
    this.setTimer = options.setTimer ?? ((callback, delay) => setTimeout(callback, delay))
    this.clearTimer = options.clearTimer ?? ((timer) => clearTimeout(timer))
  }

  getSnapshot = () => this.state

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  start() {
    if (!this.disposed) return
    this.disposed = false
    this.commit({ ...this.state, phase: 'loading', snapshot_complete: false, error_code: undefined })
    this.observeRuntime()
    void this.reload().catch((error) => this.captureError(error))
    this.connect()
  }

  close() {
    if (this.disposed) return
    this.disposed = true
    this.conversation.abort()
    this.authorityVersion += 1
    this.groupAuthorityVersion += 1
    this.hydrateController?.abort()
    this.hydrateController = null
    for (const hydration of this.runHydrations.values()) hydration.controller.abort()
    this.runHydrations.clear()
    for (const controller of this.messageHydrations.values()) controller.abort()
    this.messageHydrations.clear()
    for (const hydration of this.contextHydrations.values()) hydration.controller.abort()
    this.contextHydrations.clear()
    this.cancelUsageHydrations()
    if (this.reconnectTimer !== undefined) {
      this.clearTimer(this.reconnectTimer)
      this.reconnectTimer = undefined
    }
    this.cancelStreamNotification()
    const socket = this.socket
    this.socket = null
    this.snapshotSocket = null
    socket?.close()
    this.unsubscribeRuntime?.()
    this.unsubscribeRuntime = undefined
    this.commit({ ...this.state, phase: 'idle', snapshot_complete: false })
  }

  selectSession(sessionId?: string) {
    const previousSessionId = this.state.selected_session_id
    if (previousSessionId !== sessionId) this.cancelNavigation()
    const next = selectAgentSession(this.state, sessionId)
    if (next === this.state && previousSessionId !== sessionId) return
    this.commit(next)
    for (const [id, hydration] of this.contextHydrations) {
      if (id === sessionId) continue
      hydration.controller.abort()
      this.contextHydrations.delete(id)
    }
    if (previousSessionId !== sessionId) this.cancelUsageHydrations(sessionId)
    if (sessionId) {
      void this.hydrateMessages(sessionId, true).catch((error) => this.captureError(error))
      void this.hydrateContext(sessionId)
      void this.hydrateUsage(sessionId)
      void this.hydrateQueuedTurns(sessionId).catch((error) => this.captureError(error))
    }
  }

  updateDraft(sessionId: string, text: string) {
    this.commit(setAgentDraft(this.state, sessionId, text))
  }

  async loadHistory(sessionId: string, direction: 'before' | 'after' = 'before') {
    if (this.conversation.supported) return this.conversation.history(sessionId, direction)
    if (!this.gateway.timelineSupported || this.disposed) return
    if (direction === 'before' && this.contentWindow.hasOlder.get(sessionId) === false) return
    const values = this.state.messages[sessionId] ?? []
    const boundary = direction === 'before' ? values[0] : values[values.length - 1]
    if (!boundary) return
    this.messageHydrations.get(sessionId)?.abort()
    const controller = new AbortController()
    this.messageHydrations.set(sessionId, controller)
    const authority = this.authorityVersion
    try {
      const page = await this.gateway.messages(sessionId, { view: 'timeline', limit: 100, direction,
        cursor: timelineBoundary(sessionId, boundary, direction === 'before' ? 'first' : 'last'), signal: controller.signal })
      if (controller.signal.aborted || this.disposed || this.state.selected_session_id !== sessionId
        || authority !== this.authorityVersion || this.messageHydrations.get(sessionId) !== controller) return
      if (page.items.some(message => message.session_id !== sessionId)) throw new AgentWorkspaceControllerError('AGENT_MESSAGE_OWNER_INVALID')
      if (direction === 'before') this.contentWindow.hasOlder.set(sessionId, Boolean(page.has_older))
      if (!page.items.length) {
        // 历史窗口可能仍包含最新片段；空后续页同样表示已追平，应恢复实时跟随。
        if (direction === 'after' && !page.has_newer) {
          this.contentWindow.historical.delete(sessionId)
          this.contentWindow.retainOldest.delete(sessionId)
        }
        this.commit({ ...this.state })
        return
      }
      if (direction === 'before' || page.has_newer) this.contentWindow.historical.add(sessionId)
      else this.contentWindow.historical.delete(sessionId)
      if (direction === 'before') this.contentWindow.retainOldest.add(sessionId)
      else this.contentWindow.retainOldest.delete(sessionId)
      const messages = mergeTimelineMessages(this.state.messages[sessionId] ?? [], page.items)
      this.commit({ ...this.state, messages: { ...this.state.messages, [sessionId]: messages } })
    } finally {
      if (this.messageHydrations.get(sessionId) === controller) this.messageHydrations.delete(sessionId)
    }
  }

  async loadLatest(sessionId: string) {
    if (this.conversation.supported) return this.conversation.load(sessionId)
    this.contentWindow.historical.delete(sessionId)
    this.contentWindow.retainOldest.delete(sessionId)
    await this.hydrateMessages(sessionId, true)
  }

  async navigateMessage(sessionId: string, messageId: string, requestId: string) {
    if (this.conversation.supported) {
      await this.conversation.load(sessionId, { anchorMessageId: messageId })
      if (this.disposed || this.state.selected_session_id !== sessionId) return
      if (!this.conversation.window(sessionId)?.items.some(item => item.message.id === messageId && item.message.role === 'user')) throw new AgentWorkspaceControllerError('AGENT_NAVIGATION_INVALID')
      this.commit({ ...this.state, navigation_target: { session_id: sessionId, message_id: messageId, request_id: requestId } })
      return
    }
    if (!this.gateway.navigationSupported || this.disposed || this.state.selected_session_id !== sessionId) throw new AgentWorkspaceControllerError('AGENT_NAVIGATION_UNAVAILABLE')
    this.messageHydrations.get(sessionId)?.abort()
    const controller = new AbortController()
    this.navigationHydration = controller
    this.messageHydrations.set(sessionId, controller)
    const authority = this.authorityVersion
    try {
      const page = await this.gateway.messages(sessionId, { view: 'timeline', anchorMessageId: messageId, limit: 100, signal: controller.signal })
      if (controller.signal.aborted || this.disposed || this.state.selected_session_id !== sessionId
        || authority !== this.authorityVersion || this.messageHydrations.get(sessionId) !== controller) throw new DOMException('已取消导航', 'AbortError')
      if (page.items.some(message => message.session_id !== sessionId) || !page.items.some(message => message.id === messageId && message.role === 'user')) throw new AgentWorkspaceControllerError('AGENT_NAVIGATION_INVALID')
      this.contentWindow.historical.add(sessionId)
      this.contentWindow.retainOldest.add(sessionId)
      this.contentWindow.hasOlder.set(sessionId, Boolean(page.has_older))
      this.commit({ ...this.state, messages: { ...this.state.messages, [sessionId]: page.items },
        navigation_target: { session_id: sessionId, message_id: messageId, request_id: requestId } })
    } finally {
      if (this.navigationHydration === controller) this.navigationHydration = undefined
      if (this.messageHydrations.get(sessionId) === controller) this.messageHydrations.delete(sessionId)
    }
  }

  cancelNavigation() { this.navigationHydration?.abort(); this.conversation.cancelNavigation() }

  viewingHistory(sessionId: string) { return this.conversation.supported ? Boolean(this.conversation.window(sessionId)?.historical) : this.contentWindow.historical.has(sessionId) }
  canLoadOlder(sessionId: string) { return this.conversation.supported ? Boolean(this.conversation.window(sessionId)?.pages[0]?.has_older) : this.contentWindow.hasOlder.get(sessionId) === true }

  setContextCompressionPending(sessionId: string, pending: boolean) {
    if (activeAgentRun(this.state, sessionId)) throw new AgentWorkspaceControllerError('AGENT_RUN_ACTIVE')
    if (!this.state.sessions.some(({ id, archived_at }) => id === sessionId && !archived_at)) {
      throw new AgentWorkspaceControllerError('AGENT_SESSION_NOT_FOUND')
    }
    const context = this.state.session_contexts[sessionId]
    if (pending && agentContextCompressionStatus(context?.value) === 'unavailable') {
      throw new AgentWorkspaceControllerError('AGENT_CONTEXT_COMPRESSION_UNAVAILABLE')
    }
    this.commit(setAgentContextCompressionPending(this.state, sessionId, pending))
  }

  reloadContext(sessionId: string) {
    // 显式刷新可能来自模型配置变更；重发查询时保留尚待补齐的压缩元信息。
    return this.hydrateContext(sessionId, 'restart', this.contextHydrations.get(sessionId)?.checkpointRun)
  }

  reloadUsage(sessionId: string) {
    const timer = this.usageRefreshTimers.get(sessionId)
    if (timer !== undefined) {
      this.clearTimer(timer)
      this.usageRefreshTimers.delete(sessionId)
    }
    return this.hydrateUsage(sessionId, 'restart')
  }

  async reloadSession(sessionId: string) {
    const authority = this.authorityVersion
    const session = await this.gateway.session(sessionId)
    if (this.disposed || authority !== this.authorityVersion) return undefined
    this.acceptSession(session)
    return session
  }

  async createSession(
    input: AgentSessionInput,
    selectionIntent = this.state.selection_intent_revision,
    select = true,
  ) {
    // 同一草稿代次保持防重，不同代次可独立完成且仍沿用各自的选择守卫。
    return await this.runMutation(async () => {
      const session = await this.gateway.createSession(input)
      // 创建期间侧栏仍可操作，迟到回执只能合并实体，不能抢回用户的新选择。
      this.acceptSession(session, select && selectionIntent === this.state.selection_intent_revision)
      return session
    }, `session-create:${selectionIntent}`)
  }

  async updateSession(id: string, input: AgentSessionUpdateInput) {
    return await this.runMutation(async () => {
      const session = await this.gateway.updateSession(id, input)
      this.acceptSession(session)
      return session
    }, `session:${id}`)
  }

  async deleteSession(id: string, expectedRevision: number) {
    await this.runMutation(async () => {
      await this.gateway.deleteSession(id, expectedRevision)
      this.conversation.remove(id)
      this.removedSessionIDs.add(id)
      this.sessionAuthorityVersion += 1
      this.queuedTurnRequests.delete(id)
      // 写入已提交，补读失败只影响同步状态，不能诱发调用方重复写入。
      await this.hydrateSessions().catch((error) => this.captureError(error))
    }, `session:${id}`)
  }

  async updateSessionMetadata(id: string, input: AgentSessionMetadataInput) {
    return this.runMutation(async () => {
      const sessionAuthority = this.sessionAuthorityVersion
      const session = await this.gateway.updateSessionMetadata(id, input)
      await this.acceptSessionMutation([session], sessionAuthority)
      return session
    }, `session:${id}`)
  }

  async createSessionGroup(name: string) {
    return this.runMutation(async () => {
      const authority = this.groupAuthorityVersion
      const group = await this.gateway.createSessionGroup(name)
      const needsRefresh = authority !== this.groupAuthorityVersion && !this.state.session_groups.some(({ id }) => id === group.id)
      this.groupAuthorityVersion += 1
      if (!this.disposed && !this.removedGroupIDs.has(group.id)) {
        if (needsRefresh) await this.reloadSessionGroups().catch((error) => this.captureError(error))
        else this.commit(mergeAgentSessionGroups(this.state, [group]))
      }
      return group
    }, 'group-create')
  }

  async updateSessionGroup(id: string, name: string, expectedRevision: number) {
    return this.runMutation(async () => {
      const group = await this.gateway.updateSessionGroup(id, { name, expected_revision: expectedRevision })
      this.groupAuthorityVersion += 1
      if (!this.disposed && !this.removedGroupIDs.has(id)) this.commit(mergeAgentSessionGroups(this.state, [group]))
      return group
    }, `group:${id}`)
  }

  async deleteSessionGroup(id: string, expectedRevision: number) {
    return this.runMutation(async () => {
      await this.gateway.deleteSessionGroup(id, expectedRevision)
      this.groupAuthorityVersion += 1
      this.sessionAuthorityVersion += 1
      this.removedGroupIDs.add(id)
      // 成员的 revision 由事务统一更新，不能在客户端伪造版本或提前清除归属。
      await Promise.all([
        this.reloadSessionGroups().catch((error) => this.captureError(error)),
        this.hydrateSessions().catch((error) => this.captureError(error)),
      ])
    }, `group:${id}`)
  }

  async moveSessionGroup(id: string, input: AgentSessionMoveInput) {
    return this.runMutation(async () => {
      const { items } = await this.gateway.moveSessionGroup(id, input)
      this.groupAuthorityVersion += 1
      if (!this.disposed) this.commit(mergeAgentSessionGroups(this.state, items.filter((group) => !this.removedGroupIDs.has(group.id))))
    }, 'group-order')
  }

  async moveSessionPin(id: string, input: AgentSessionMoveInput) {
    return this.runMutation(async () => {
      const sessionAuthority = this.sessionAuthorityVersion
      const { items } = await this.gateway.moveSessionPin(id, input)
      await this.acceptSessionMutation(items, sessionAuthority)
    }, 'pin-order')
  }

  async moveSession(id: string, input: AgentSessionMoveInput) {
    return this.runMutation(async () => {
      const sessionAuthority = this.sessionAuthorityVersion
      const { items } = await this.gateway.moveSession(id, input)
      await this.acceptSessionMutation(items, sessionAuthority)
    }, 'session-order')
  }

  async reloadSessionGroups() {
    const authority = this.groupAuthorityVersion
    const request = ++this.groupReadRequest
    const { items } = await this.gateway.sessionGroups()
    if (!this.disposed && authority === this.groupAuthorityVersion && request === this.groupReadRequest) {
      for (const group of items) this.removedGroupIDs.delete(group.id)
      this.commit(mergeAgentSessionGroups({ ...this.state, session_groups: [] }, items))
    }
  }

  async startRun(
    sessionId: string,
    prompt: string,
    attachmentIds: string[] = [],
  ) {
    return await this.runMutation(async () => {
      if (activeAgentRun(this.state, sessionId)) throw new AgentWorkspaceControllerError('AGENT_RUN_ACTIVE')
      if (!this.state.sessions.some(({ id }) => id === sessionId)) {
        throw new AgentWorkspaceControllerError('AGENT_SESSION_NOT_FOUND')
      }
      if (!prompt.trim()) throw new AgentWorkspaceControllerError('AGENT_PROMPT_EMPTY')
      const submittedDraft = this.state.drafts[sessionId]
      const forceContextCompression = this.state.session_contexts[sessionId]?.compression_pending === true
      const run = await this.gateway.createRun(sessionId, {
        client_request_id: this.newClientRequestID(),
        prompt,
        attachment_ids: attachmentIds,
        force_context_compression: forceContextCompression,
      })
      this.commit(replaceAgentRun(this.state, run))
      if (this.state.drafts[sessionId] === submittedDraft) {
        this.commit(setAgentDraft(this.state, sessionId, ''))
      }
      const messages = this.state.messages[sessionId] ?? []
      if (!messages.some(({ id }) => id === run.user_message_id)
        || !messages.some(({ id }) => id === run.assistant_message_id)) {
        // HTTP 回执可能先于订阅消息到达，仅在缺少本轮消息时补读，不能依赖后续 token 才恢复占位。
        void this.hydrateMessages(sessionId, true).catch((error) => this.captureError(error))
      }
      // 唤醒失败不能撤销已受理的 Run；Core 队列与后续唤醒继续负责执行。
      if (!this.gateway.runtimeOwnedByHost) {
        void this.gateway.startRuntime(run).then((result) => {
          if (!result.accepted) this.recoverRuntimeWake(run)
        }, () => this.recoverRuntimeWake(run))
      }
      if (forceContextCompression) {
        this.commit(setAgentContextCompressionPending(this.state, sessionId, false))
      }
      return run
    }, `session:${sessionId}`)
  }

  async stopActiveRun(sessionId = this.state.selected_session_id) {
    return await this.runMutation(async () => {
      const run = activeAgentRun(this.state, sessionId)
      if (!run) return undefined
      const stopping = await this.gateway.stopRun(run.id, run.revision, run.generation)
      const runtimeStopping = (this.gateway.runtimeOwnedByHost ? Promise.resolve({ accepted: true, error_code: undefined }) : this.gateway.stopRuntime(run)).then(
        (result) => ({ ok: true as const, result }),
        (error: unknown) => ({ ok: false as const, error }),
      )
      this.commit(replaceAgentRun(this.state, stopping))
      if (runUsageRequiresRefresh(run, stopping)) this.scheduleUsageRefresh(stopping.session_id)
      const runtimeOutcome = await runtimeStopping
      if (isAgentRunTerminal(stopping.status)) return stopping
      if (!runtimeOutcome.ok) throw runtimeOutcome.error
      const result = runtimeOutcome.result
      if (!result.accepted) {
        void this.hydrateRun(run.id).catch((error) => this.captureError(error))
        if (runtimeStopAlreadyReconciled(result.error_code)) return stopping
        throw new AgentWorkspaceControllerError(result.error_code ?? 'AGENT_RUNTIME_STOP_REJECTED')
      }
      return stopping
    }, `control:${sessionId}`)
  }

  async steerActiveRun(message: string, sessionId = this.state.selected_session_id) {
    return await this.runMutation(async () => {
      const run = activeAgentRun(this.state, sessionId)
      if (!run) throw new AgentWorkspaceControllerError('AGENT_RUN_NOT_ACTIVE')
      if (!message.trim()) throw new AgentWorkspaceControllerError('AGENT_STEER_EMPTY')
      const result = await this.gateway.steerRuntime(run, message)
      if (!result.accepted) {
        throw new AgentWorkspaceControllerError(result.error_code ?? 'AGENT_RUNTIME_STEER_REJECTED')
      }
      return result
    }, `control:${sessionId}`)
  }

  async reload() {
    const recoveryErrors = this.errorVersion
    const recoverySocket = this.socket
    const recoveryAuthority = this.state.revision
    await this.hydrateSessions()
    const run = activeAgentRun(this.state)
    const activeRunIDs = Object.values(this.state.active_run_ids)
    if (activeRunIDs.length) await Promise.all(activeRunIDs.map((id) => this.hydrateRun(id)))
    const selected = this.state.selected_session_id
    await Promise.all([
      this.reloadSessionGroups(),
      selected && (this.conversation.supported || selected !== run?.session_id)
        ? this.hydrateMessages(selected, true)
        : Promise.resolve(),
      selected ? this.hydrateContext(selected) : Promise.resolve(),
      selected ? this.hydrateUsage(selected) : Promise.resolve(),
      selected ? this.hydrateQueuedTurns(selected) : Promise.resolve(),
    ])
    if (!this.disposed
      && recoverySocket
      && this.socket === recoverySocket
      && this.snapshotSocket === recoverySocket
      && recoveryErrors === this.errorVersion
      && this.state.revision === recoveryAuthority) {
      this.commit({ ...this.state, phase: 'ready', error_code: undefined })
    }
  }

  private connect() {
    if (this.disposed || this.socket) return
    let stop: ((immediate?: boolean) => void) | undefined
    let closing = false
    let immediateClose = false
    const socket: AgentWorkspaceSubscription = { close: immediate => {
      closing = true
      immediateClose ||= immediate === true
      stop?.(immediateClose)
    } }
    this.socket = socket
    this.snapshotSocket = null
    const observer: AgentWorkspaceObserver = {
      resync: async () => { if (!this.disposed && this.socket === socket) await this.reload() },
      open: () => {
        if (closing || this.disposed || this.socket !== socket) return
        this.reconnectDelay = reconnectInitialDelay
        void this.reload().catch((error) => this.captureError(error))
      },
      event: (value) => {
      if (closing || this.disposed || this.socket !== socket) return
      try {
        const event = decodeAgentWorkspaceEvent(value)
        if (event.type !== 'snapshot' && this.snapshotSocket !== socket) {
          throw new AgentWorkspaceControllerError('AGENT_WORKSPACE_SNAPSHOT_REQUIRED')
        }
        if (event.type !== 'snapshot' && event.revision <= this.state.revision) return
        const revisionGap = event.type !== 'snapshot'
          && event.revision > this.state.revision + 1
        if (revisionGap) {
          this.invalidateHydrations()
          this.captureError(
            new AgentWorkspaceControllerError('AGENT_WORKSPACE_REVISION_GAP'),
            'reconnecting',
          )
          socket.close(true)
          return
        }
        if (event.type === 'snapshot') {
          this.authorityVersion += 1
          for (const hydration of this.runHydrations.values()) hydration.dirty = true
          for (const id of new Set([...this.queueAuthorityVersions.keys(), ...event.sessions.map(({ id }) => id)])) this.bumpQueueAuthority(id)
        } else {
          const runId = event.type === 'upsert' ? event.run?.id ?? event.run_event?.run_id : undefined
          if (runId) {
            this.runAuthorityVersions.set(runId, (this.runAuthorityVersions.get(runId) ?? 0) + 1)
            const hydration = this.runHydrations.get(runId)
            if (hydration) hydration.dirty = true
          }
          if (eventChangesQueueAuthority(event)) {
            const id = event.type === 'upsert' ? event.queued_turn?.session_id ?? event.queue_state?.session_id
              : event.entity === 'session' ? event.id : event.session_id
            if (id) this.bumpQueueAuthority(id)
          }
        }
        const previousState = this.state
        if (event.type === 'removed' && (event.entity === 'run' || event.entity === 'session')) {
          for (const [runId, hydration] of this.runHydrations) {
            if (event.entity === 'run' ? runId === event.id : previousState.runs[runId]?.session_id === event.id) {
              hydration.controller.abort()
              this.runHydrations.delete(runId)
            }
          }
        }
        if (event.type === 'snapshot' || event.type === 'upsert' && event.session_group
          || event.type === 'removed' && event.entity === 'session_group') this.groupAuthorityVersion += 1
        if (event.type === 'removed' && event.entity === 'session') this.removedSessionIDs.add(event.id)
        if (event.type === 'removed' && event.entity === 'session_group') this.removedGroupIDs.add(event.id)
        if (event.type === 'upsert' && event.session_group) this.removedGroupIDs.delete(event.session_group.id)
        if (event.type === 'snapshot') {
          this.sessionAuthorityVersion += 1
          const groupIDs = new Set((event.session_groups ?? []).map(({ id }) => id))
          for (const id of groupIDs) this.removedGroupIDs.delete(id)
          for (const group of previousState.session_groups) if (!groupIDs.has(group.id)) this.removedGroupIDs.add(group.id)
        }
        const previousActiveRuns = Object.values(previousState.active_run_ids).map((id) => previousState.runs[id]!)
        const result = applyAgentWorkspaceEvent(previousState, event)
        if (this.gateway.timelineSupported) {
          // 历史阅读窗口独立于实时水位；新事件仍更新任务和审批，不挤走当前片段。
          for (const id of this.contentWindow.historical) {
            if (previousState.messages[id] && result.state.messages[id]) {
              result.state.messages = { ...result.state.messages, [id]: previousState.messages[id]! }
            }
          }
        }
        const streamNotification = this.streamNotificationForEvent(previousState, event)
        const changedContextModels = changedContextModelSessions(previousState, result.state)
        if (event.type === 'snapshot') this.snapshotSocket = socket
        this.commit(
          event.type === 'snapshot'
            ? { ...result.state, phase: 'ready', snapshot_complete: true, error_code: undefined }
            : result.state,
          streamNotification,
        )
        if (event.type === 'removed' && event.entity === 'session') this.conversation.remove(event.id)
        if (previousState.selected_session_id !== result.state.selected_session_id) {
          this.cancelUsageHydrations(result.state.selected_session_id)
          if (result.state.selected_session_id) void this.hydrateUsage(result.state.selected_session_id)
        }
        for (const sessionId of changedContextModels) {
          void this.hydrateContext(sessionId, 'restart')
        }
        for (const previousRun of previousActiveRuns) {
          if (result.state.active_run_ids[previousRun.session_id] === previousRun.id) continue
          void this.hydrateContext(previousRun.session_id, 'refresh')
          this.scheduleUsageRefresh(previousRun.session_id)
        }
        const usageSessionId = usageRefreshSession(previousState, result.state, event)
        if (usageSessionId) this.scheduleUsageRefresh(usageSessionId)
        if (event.type === 'upsert' && event.run_event?.kind === 'context_usage'
          && result.state.run_event_sequences[event.run_event.run_id] === event.run_event.sequence
          && result.state.runs[event.run_event.run_id]?.generation === event.run_event.generation) {
          const contextRun = result.state.runs[event.run_event.run_id]!
          const contextSessionId = contextRun.session_id
          const currentModel = contextRun.model_id === result.state.sessions.find(({ id }) => id === contextSessionId)?.model_id
          if (currentModel
            && result.state.session_contexts[contextSessionId]?.value?.assessment !== 'pending'
            && previousState.session_contexts[contextSessionId]?.value
            !== result.state.session_contexts[contextSessionId]?.value) {
            const hydration = this.contextHydrations.get(contextSessionId)
            // 完成后的回查仍需补齐 checkpoint；占用数字由较新的实时事件保持权威。
            if (hydration?.checkpointRun?.run_id !== event.run_event.run_id
              || hydration.checkpointRun.generation !== event.run_event.generation) {
              hydration?.controller.abort()
              this.contextHydrations.delete(contextSessionId)
            }
          }
          if (currentModel && isAgentRunTerminal(contextRun.status)
            && (previousState.run_event_sequences[contextRun.id] ?? 0) < event.run_event.sequence
            && !Object.values(result.state.runs).some((run) => run.session_id === contextSessionId && run.generation > contextRun.generation)) {
            // Run 可能已先进入终态，迟到的最后一条用量仍需回查；不能依赖 active 到 terminal 的转换。
            void this.hydrateContext(contextSessionId, 'refresh')
          }
        }
        if (event.type === 'upsert' && event.run_event?.kind === 'compaction'
          && event.run_event.payload.compaction.status === 'completed'
          && result.state.run_event_sequences[event.run_event.run_id] === event.run_event.sequence
          && result.state.runs[event.run_event.run_id]?.generation === event.run_event.generation) {
          const contextSessionId = result.state.runs[event.run_event.run_id]?.session_id
          if (contextSessionId
            && result.state.runs[event.run_event.run_id]?.model_id === result.state.sessions.find(({ id }) => id === contextSessionId)?.model_id
            && !(result.state.session_contexts[contextSessionId]?.value?.assessment === 'pending'
              && isAgentRunTerminal(result.state.runs[event.run_event.run_id]!.status))) void this.hydrateContext(contextSessionId, 'refresh', {
            run_id: event.run_event.run_id,
            generation: event.run_event.generation,
            sequence: event.run_event.sequence,
          })
        }
        for (const run of result.reconcile_runs ?? []) void this.hydrateRun(run.id).catch((error) => this.captureError(error))
        if (result.reconcile_run) {
          void this.hydrateRun(result.reconcile_run.id).catch((error) => this.captureError(error))
        }
      } catch (error) {
        this.invalidateHydrations()
        this.captureError(error, 'reconnecting')
        socket.close(true)
      }
      },
      close: () => {
      if (this.socket !== socket) return
      this.socket = null
      if (this.snapshotSocket === socket) this.snapshotSocket = null
      if (!this.disposed) {
        this.commit({ ...this.state, phase: 'reconnecting', snapshot_complete: false })
        this.scheduleReconnect()
      }
      },
    }
    try {
      const subscription = this.gateway.subscribeWorkspace
        ? this.gateway.subscribeWorkspace(observer)
        : subscribeLocalWorkspace(this.gateway.eventsUrl(), observer, this.socketFactory)
      stop = immediate => subscription.close(immediate)
      // 订阅可能同步交付事件；校验失败时延后释放刚返回的句柄，不能丢失关闭请求。
      if (closing) stop(immediateClose)
    } catch (error) {
      this.socket = null
      this.captureError(error, 'reconnecting')
      this.scheduleReconnect()
    }
  }

  private scheduleReconnect() {
    if (this.disposed || this.reconnectTimer !== undefined) return
    this.reconnectTimer = this.setTimer(() => {
      this.reconnectTimer = undefined
      this.connect()
    }, this.reconnectDelay)
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, reconnectMaximumDelay)
  }

  private async hydrateSessions() {
    this.hydrateController?.abort()
    const controller = new AbortController()
    this.hydrateController = controller
    const authority = this.authorityVersion
    const sessionAuthority = this.sessionAuthorityVersion
    try {
      const sessions: AgentSession[] = []
      const cursors = new Set<string>()
      let cursor: string | undefined
      for (let page = 0; page < maximumPageCount; page += 1) {
        const result = await this.gateway.sessions({
          archived: false,
          cursor,
          limit: 200,
          signal: controller.signal,
        })
        sessions.push(...result.items)
        if (!result.next_cursor) break
        if (cursors.has(result.next_cursor)) throw new AgentWorkspaceControllerError('AGENT_SESSION_CURSOR_INVALID')
        cursors.add(result.next_cursor)
        cursor = result.next_cursor
        if (page === maximumPageCount - 1) throw new AgentWorkspaceControllerError('AGENT_SESSION_PAGE_LIMIT')
      }
      if (!this.disposed && authority === this.authorityVersion && sessionAuthority === this.sessionAuthorityVersion
        && this.hydrateController === controller && !controller.signal.aborted) {
        const previousSessionId = this.state.selected_session_id
        const next = replaceAgentSessions(this.state, sessions)
        const changedContextModels = changedContextModelSessions(this.state, next)
        this.sessionAuthorityVersion += 1
        this.commit(next)
        for (const sessionId of changedContextModels) void this.hydrateContext(sessionId, 'restart')
        this.cancelUsageHydrations(next.selected_session_id)
        if (previousSessionId !== next.selected_session_id) {
          if (next.selected_session_id) void this.hydrateUsage(next.selected_session_id)
        }
      }
    } finally {
      if (this.hydrateController === controller) this.hydrateController = null
    }
  }

  private hydrateRun(runId: string) {
    const current = this.runHydrations.get(runId)
    if (current) {
      current.dirty = true
      return current.promise
    }
    const entry = {
      controller: new AbortController(),
      dirty: false,
      promise: Promise.resolve(),
    }
    entry.promise = (async () => {
      do {
        entry.dirty = false
        const authority = this.authorityVersion
        const runAuthority = this.runAuthorityVersions.get(runId) ?? 0
        try {
          await this.performRunHydration(runId, entry.controller.signal)
        } catch (error) {
          // 实时更新已使旧读取失效时，沿用 dirty 补读最新状态，不传播旧请求的错误。
          if (!this.disposed && !entry.controller.signal.aborted
            && authority === this.authorityVersion
            && runAuthority === (this.runAuthorityVersions.get(runId) ?? 0)) throw error
        }
      } while (!this.disposed && !entry.controller.signal.aborted && entry.dirty)
    })().finally(() => {
      if (this.runHydrations.get(runId) === entry) this.runHydrations.delete(runId)
    })
    this.runHydrations.set(runId, entry)
    return entry.promise
  }

  private async performRunHydration(runId: string, signal: AbortSignal) {
    const authority = this.authorityVersion
    const runAuthority = this.runAuthorityVersions.get(runId) ?? 0
    const run = await this.gateway.run(runId, signal)
    if (this.disposed || signal.aborted || this.removedSessionIDs.has(run.session_id)
      || authority !== this.authorityVersion || runAuthority !== (this.runAuthorityVersions.get(runId) ?? 0)) return
    const currentRun = this.state.runs[run.id]
    const afterSequence = currentRun?.generation === run.generation
      ? this.state.run_event_sequences[run.id] ?? 0
      : 0
    const messageBaseline = this.state.messages[run.session_id] ?? []
    const historical = this.contentWindow.historical.has(run.session_id)
    const page = historical || this.conversation.supported ? undefined : await this.loadMessages(run.session_id, 0, signal)
    if (this.disposed || signal.aborted || this.removedSessionIDs.has(run.session_id)
      || authority !== this.authorityVersion || runAuthority !== (this.runAuthorityVersions.get(runId) ?? 0)) return
    let merged = replaceAgentRun(this.state, run)
    if (page && !this.contentWindow.historical.has(run.session_id)) {
      this.contentWindow.hasOlder.set(run.session_id, Boolean(page.has_older))
      merged = applyAgentMessageRead(merged, run.session_id, page.items, messageBaseline)
    }
    this.commit(merged)
    let completedCompaction = [...(this.state.run_events[run.id] ?? [])].reverse().find(event => (
      event.kind === 'compaction' && event.payload.compaction.status === 'completed'
    ))
    await this.loadRunEvents(run, afterSequence, signal, events => {
      if (this.disposed || signal.aborted || authority !== this.authorityVersion
        || runAuthority !== (this.runAuthorityVersions.get(runId) ?? 0)) return
      const result = mergeAgentRunEvents(this.state, run, events)
      if (result.reconcile_run) throw new AgentWorkspaceControllerError('AGENT_RUN_EVENT_GAP')
      // 展示缓存可能回收运行事件；补拉的收口通知必须独立于正文是否仍在窗口中。
      completedCompaction = [...events].reverse().find(event => (
        event.kind === 'compaction' && event.payload.compaction.status === 'completed'
      )) ?? completedCompaction
      if (this.contentWindow.historical.has(run.session_id)) result.state.messages = this.state.messages
      this.commit(result.state)
    })
    if (this.disposed || signal.aborted || authority !== this.authorityVersion) return
    if (runUsageRequiresRefresh(currentRun, run)) this.scheduleUsageRefresh(run.session_id)
    if (this.state.runs[run.id]?.generation !== run.generation
      || run.model_id !== this.state.sessions.find(({ id }) => id === run.session_id)?.model_id
      || Object.values(this.state.runs).some((candidate) => (
        candidate.session_id === run.session_id && candidate.generation > run.generation
      ))) return
    if (completedCompaction) {
      // 断线补拉同样保留摘要回查身份，避免后续实时占用取消 Inspector 的摘要元信息更新。
      void this.hydrateContext(run.session_id, 'refresh', {
        run_id: run.id, generation: run.generation, sequence: completedCompaction.sequence,
      })
    } else if (isAgentRunTerminal(run.status)) {
      void this.hydrateContext(run.session_id, 'refresh')
    }
  }

  async enqueueTurn(sessionId: string, prompt: string, attachmentIds: string[] = []) {
    return await this.runMutation(async () => {
      if (!prompt.trim()) throw new AgentWorkspaceControllerError('AGENT_QUEUED_TURN_EMPTY')
      const request = {
        prompt,
        attachment_ids: attachmentIds,
        force_context_compression: this.state.session_contexts[sessionId]?.compression_pending === true,
      }
      const pending = this.queuedTurnRequest(sessionId, request)
      const authority = this.queueAuthority(sessionId)
      let turn: AgentQueuedTurn
      try {
        turn = await this.enqueueTurnWithRecovery(sessionId, request, pending.clientRequestID)
      } catch (error) {
        const existing = this.state.queued_turns[sessionId]?.find(({ client_request_id }) => (
          client_request_id === pending.clientRequestID
        ))
        if (!existing) throw error
        this.clearQueuedTurnRequest(sessionId, pending.clientRequestID)
        if (request.force_context_compression) {
          this.commit(setAgentContextCompressionPending(this.state, sessionId, false))
        }
        void this.gateway.wakeQueue().catch(() => undefined)
        return existing
      }
      this.clearQueuedTurnRequest(sessionId, pending.clientRequestID)
      this.acceptQueuedTurnMutation(sessionId, turn, authority)
      if (request.force_context_compression) {
        this.commit(setAgentContextCompressionPending(this.state, sessionId, false))
      }
      void this.gateway.wakeQueue().catch(() => undefined)
      return turn
    }, `queue:${sessionId}`)
  }

  private async enqueueTurnWithRecovery(
    sessionId: string,
    request: {
      prompt: string
      attachment_ids: string[]
      force_context_compression: boolean
    },
    clientRequestID: string,
  ) {
    const input = { ...request, client_request_id: clientRequestID }
    try {
      return await this.gateway.enqueueTurn(sessionId, input)
    } catch (error) {
      if (!isRecoverableQueuedTurnMutationError(error)) throw error
      const existing = this.state.queued_turns[sessionId]?.find(({ client_request_id }) => (
        client_request_id === clientRequestID
      ))
      if (existing) return existing
      // Core 可能已提交首次请求但回执丢失；相同幂等键可安全确认或补建同一条消息。
      return await this.gateway.enqueueTurn(sessionId, input)
    }
  }

  async beginQueuedTurnEdit(sessionId: string, turnId: string) {
    return await this.runMutation(async () => {
      const turn = this.queuedTurn(sessionId, turnId)
      const authority = this.queueAuthority(sessionId)
      const updated = await this.gateway.beginQueuedTurnEdit(turn.id, turn.revision)
      if (!this.acceptQueuedTurnMutation(sessionId, updated, authority)) return updated
      let state = replaceAgentQueuedTurn(this.state, updated)
      state = setAgentQueuedTurnEdit(state, sessionId, {
        turn_id: updated.id,
        text: updated.prompt,
        retained_attachment_ids: updated.attachments.map(({ id }) => id),
      })
      this.commit(state)
      return updated
    }, `queue:${sessionId}`)
  }

  updateQueuedTurnEditDraft(sessionId: string, text: string) {
    const edit = this.state.queued_turn_edits[sessionId]
    if (edit) this.commit(setAgentQueuedTurnEdit(this.state, sessionId, { ...edit, text }))
  }

  removeQueuedTurnEditAttachment(sessionId: string, attachmentId: string) {
    const edit = this.state.queued_turn_edits[sessionId]
    if (!edit) return
    this.commit(setAgentQueuedTurnEdit(this.state, sessionId, {
      ...edit,
      retained_attachment_ids: edit.retained_attachment_ids.filter((id) => id !== attachmentId),
    }))
  }

  async saveQueuedTurnEdit(sessionId: string, attachmentIds: string[]) {
    return await this.runMutation(async () => {
      const edit = this.state.queued_turn_edits[sessionId]
      if (!edit || !edit.text.trim()) throw new AgentWorkspaceControllerError('AGENT_QUEUED_TURN_EMPTY')
      const turn = this.queuedTurn(sessionId, edit.turn_id)
      const authority = this.queueAuthority(sessionId)
      const updated = await this.gateway.updateQueuedTurn(turn.id, {
        prompt: edit.text,
        attachment_ids: attachmentIds,
        expected_revision: turn.revision,
      })
      if (!this.acceptQueuedTurnMutation(sessionId, updated, authority)) {
        void this.gateway.wakeQueue().catch(() => undefined)
        return updated
      }
      this.commit(setAgentQueuedTurnEdit(replaceAgentQueuedTurn(this.state, updated), sessionId))
      void this.gateway.wakeQueue().catch(() => undefined)
      return updated
    }, `queue:${sessionId}`)
  }

  async cancelQueuedTurnEdit(sessionId: string) {
    return await this.runMutation(async () => {
      const edit = this.state.queued_turn_edits[sessionId]
      if (!edit) return undefined
      const turn = this.queuedTurn(sessionId, edit.turn_id)
      const authority = this.queueAuthority(sessionId)
      const updated = await this.gateway.cancelQueuedTurnEdit(turn.id, turn.revision)
      if (!this.acceptQueuedTurnMutation(sessionId, updated, authority)) {
        void this.gateway.wakeQueue().catch(() => undefined)
        return updated
      }
      this.commit(setAgentQueuedTurnEdit(replaceAgentQueuedTurn(this.state, updated), sessionId))
      void this.gateway.wakeQueue().catch(() => undefined)
      return updated
    }, `queue:${sessionId}`)
  }

  async deleteQueuedTurn(sessionId: string, turnId: string) {
    return await this.runMutation(async () => {
      const turn = this.queuedTurn(sessionId, turnId)
      await this.gateway.deleteQueuedTurn(turn.id, turn.revision)
      const queueState = this.state.queue_states[sessionId]
      this.commit(replaceAgentQueuedTurns(
        this.state,
        sessionId,
        (this.state.queued_turns[sessionId] ?? []).filter(({ id }) => id !== turn.id),
        queueState,
      ))
      this.bumpQueueAuthority(sessionId)
      void this.gateway.wakeQueue().catch(() => undefined)
    }, `queue:${sessionId}`)
  }

  async moveQueuedTurn(
    sessionId: string,
    turnId: string,
    targetTurnId: string,
    placement: AgentQueuedTurnMovePlacement,
  ) {
    return await this.runMutation(async () => {
      const turn = this.queuedTurn(sessionId, turnId)
      const target = this.queuedTurn(sessionId, targetTurnId)
      if (turn.id === target.id) return true
      const authority = this.queueAuthority(sessionId)
      let result
      try {
        result = await this.gateway.moveQueuedTurn(turn.id, {
          expected_revision: turn.revision,
          target_turn_id: target.id,
          target_expected_revision: target.revision,
          placement,
        })
      } catch (error) {
        try {
          await this.hydrateQueuedTurns(sessionId)
        } catch {
          // 保留移动请求的原始错误，后续工作区事件仍可恢复权威顺序。
        }
        throw error
      }
      if (authority !== this.queueAuthority(sessionId)) {
        await this.hydrateQueuedTurns(sessionId)
        void this.gateway.wakeQueue().catch(() => undefined)
        return true
      }
      const current = this.state.queued_turns[sessionId] ?? []
      const merged = mergeQueuedTurnOrderChanges(current, result.items)
      if (!merged) {
        await this.hydrateQueuedTurns(sessionId)
      } else if (merged !== current) {
        this.commit(replaceAgentQueuedTurns(
          this.state,
          sessionId,
          merged,
          this.state.queue_states[sessionId],
        ))
        this.bumpQueueAuthority(sessionId)
      }
      void this.gateway.wakeQueue().catch(() => undefined)
      return true
    }, `queue:${sessionId}`)
  }

  async steerQueuedTurn(sessionId: string, turnId: string) {
    return await this.runMutation(async () => {
      const turn = this.queuedTurn(sessionId, turnId)
      const run = activeAgentRun(this.state, sessionId)
      if (!run || run.session_id !== sessionId) throw new AgentWorkspaceControllerError('AGENT_RUN_NOT_ACTIVE')
      const result = await this.gateway.steerQueuedTurn({
        turn_id: turn.id,
        turn_revision: turn.revision,
        run_id: run.id,
        run_generation: run.generation,
        run_revision: run.revision,
      })
      if (!result.accepted) throw new AgentWorkspaceControllerError(result.error_code ?? 'AGENT_RUNTIME_STEER_REJECTED')
      return result
    }, `queue:${sessionId}`)
  }

  async resumeQueue(sessionId: string) {
    return await this.runMutation(async () => {
      const queueState = this.state.queue_states[sessionId]
      if (!queueState) throw new AgentWorkspaceControllerError('AGENT_QUEUE_STATE_UNAVAILABLE')
      const updated = await this.gateway.resumeQueue(sessionId, queueState.revision)
      this.commit(replaceAgentQueueState(this.state, updated))
      this.bumpQueueAuthority(sessionId)
      void this.gateway.wakeQueue().catch(() => undefined)
      return updated
    }, `queue:${sessionId}`)
  }

  async replaceResourceBinding(id: string, input: AgentResourceBindingUpdateInput) {
    return await this.runMutation(async () => {
      const session = await this.gateway.replaceResourceBinding(id, input)
      this.acceptSession(session)
      return session
    }, `session:${id}`)
  }

  acceptRecoveredResourceSession(session: AgentSession) {
    // 重连快照可能已移除会话而没有 removed 事件；迟到恢复只能更新仍在工作区中的会话。
    if (this.disposed || this.removedSessionIDs.has(session.id)
      || !this.state.sessions.some((current) => current.id === session.id && !current.archived_at)) return
    this.acceptSession(session)
    void this.hydrateQueuedTurns(session.id).catch((error) => this.captureError(error))
  }

  acceptResourceConnectionSession(session: AgentSession) {
    // Profile 建连与恢复共用相同的迟到会话保护，但保持公开入口表达各自用途。
    this.acceptRecoveredResourceSession(session)
  }

  async removeResourceBinding(id: string, expectedRevision: number, kind: AgentResourceKind = 'ssh_session') {
    return await this.runMutation(async () => {
      const session = await this.gateway.removeResourceBinding(id, expectedRevision, kind)
      this.acceptSession(session)
      return session
    }, `session:${id}`)
  }

  private async hydrateMessages(sessionId: string, authoritative: boolean) {
    if (this.conversation.supported) {
      if (!this.disposed && !this.removedSessionIDs.has(sessionId) && !this.conversation.window(sessionId)?.historical) await this.conversation.load(sessionId)
      return
    }
    if (this.disposed || this.removedSessionIDs.has(sessionId)) return
    if (this.gateway.timelineSupported && this.contentWindow.historical.has(sessionId)) return
    this.messageHydrations.get(sessionId)?.abort()
    const controller = new AbortController()
    this.messageHydrations.set(sessionId, controller)
    const authority = this.authorityVersion
    const baseline = this.state.messages[sessionId] ?? []
    const after = authoritative ? 0 : lastMessageSequence(this.state.messages[sessionId] ?? [])
    const isCurrent = () => !this.disposed && !controller.signal.aborted && !this.removedSessionIDs.has(sessionId)
      && this.messageHydrations.get(sessionId) === controller && authority === this.authorityVersion
    try {
      const page = await this.loadMessages(sessionId, after, controller.signal)
      if (!isCurrent()) return
      // 分页边界与正文同时接纳，避免其他在途状态提交提前回收边界或迟到页污染当前窗口。
      this.contentWindow.hasOlder.set(sessionId, Boolean(page.has_older))
      this.commit(authoritative
        ? applyAgentMessageRead(this.state, sessionId, page.items, baseline)
        : replaceAgentMessages(this.state, sessionId, [
            ...(this.state.messages[sessionId] ?? []),
            ...page.items,
          ]))
    } catch (error) {
      // 旧读取的失败与成功回执遵守相同的代次边界，不能污染已经恢复的新状态。
      if (isCurrent()) throw error
    } finally {
      if (this.messageHydrations.get(sessionId) === controller) {
        this.messageHydrations.delete(sessionId)
      }
    }
  }

  private hydrateContext(
    sessionId: string,
    mode: 'coalesce' | 'refresh' | 'restart' = 'coalesce',
    checkpointRun?: AgentStreamNotification,
  ) {
    if (this.disposed) return
    const current = this.contextHydrations.get(sessionId)
    if (current && mode !== 'restart') {
      if (mode === 'refresh') {
        current.dirty = true
        current.checkpointRun = checkpointRun
      }
      return current.promise
    }
    current?.controller.abort()
    const controller = new AbortController()
    const entry = { controller, dirty: false, promise: Promise.resolve(), checkpointRun }
    entry.promise = (async () => {
      this.commit(beginAgentSessionContextLoad(this.state, sessionId))
      do {
        entry.dirty = false
        const modelAtRequest = this.state.sessions.find(({ id }) => id === sessionId)?.model_id
        const snapshotAtRequest = this.state.session_contexts[sessionId]?.value
        const checkpointAtRequest = entry.checkpointRun
        const assessmentUnchanged = () => {
          const latest = this.state.session_contexts[sessionId]?.value
          // 旧模型只补充参考时，当前模型的评估请求仍负责成功与失败收口。
          return latest === snapshotAtRequest || latest?.assessment === 'pending'
            && snapshotAtRequest?.assessment === 'pending' && latest.model_id === snapshotAtRequest.model_id
        }
        try {
          const response = await this.gateway.context(sessionId, controller.signal)
          if (this.disposed || this.contextHydrations.get(sessionId) !== entry) return
          if (this.state.sessions.find(({ id }) => id === sessionId)?.model_id !== modelAtRequest
            || response.model_id !== undefined && response.model_id !== modelAtRequest) return
          const context = { ...response, model_id: response.model_id ?? modelAtRequest }
          const checkpointCurrent = !checkpointAtRequest || (
            this.state.runs[checkpointAtRequest.run_id]?.generation === checkpointAtRequest.generation
            && (this.state.run_event_sequences[checkpointAtRequest.run_id] ?? 0) >= checkpointAtRequest.sequence
            && !Object.values(this.state.runs).some((run) => run.session_id === sessionId && run.generation > checkpointAtRequest.generation)
          )
          if (!entry.dirty && checkpointCurrent) {
            const latest = this.state.session_contexts[sessionId]?.value
            if (assessmentUnchanged()) {
              this.commit(acceptAgentSessionContext(this.state, context))
            } else if (checkpointAtRequest && latest && context.checkpoint) {
              this.commit(acceptAgentSessionContext(this.state, { ...latest, checkpoint: context.checkpoint }))
            }
          }
        } catch (error) {
          if (
            !this.disposed
            && this.contextHydrations.get(sessionId) === entry
            && !isAbortError(error)
            && !entry.dirty
            && assessmentUnchanged()
          ) {
            this.commit(failAgentSessionContextLoad(this.state, sessionId, errorCode(error)))
          }
        }
      } while (!this.disposed && !controller.signal.aborted && entry.dirty)
    })().finally(() => {
      if (this.contextHydrations.get(sessionId) === entry) {
        this.contextHydrations.delete(sessionId)
      }
    })
    this.contextHydrations.set(sessionId, entry)
    return entry.promise
  }

  private queueAuthority(sessionId: string) { return this.queueAuthorityVersions.get(sessionId) ?? 0 }

  private bumpQueueAuthority(sessionId: string) { this.queueAuthorityVersions.set(sessionId, this.queueAuthority(sessionId) + 1) }

  private async hydrateQueuedTurns(sessionId: string) {
    const request = (this.queueReads.get(sessionId) ?? 0) + 1
    this.queueReads.set(sessionId, request)
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const authority = this.queueAuthority(sessionId)
      const turns = []
      const turnIDs = new Set<string>()
      const turnSequences = new Set<number>()
      const cursors = new Set<string>()
      let cursor: string | undefined
      let queueState
      try {
        for (let page = 0; page < maximumPageCount; page += 1) {
          const result = await this.gateway.queuedTurns(sessionId, { cursor, limit: 200 })
          if (this.disposed || request !== this.queueReads.get(sessionId) || authority !== this.queueAuthority(sessionId)) return
          if (result.items.some((turn) => turn.session_id !== sessionId) || (result.queue_state && result.queue_state.session_id !== sessionId)) {
            throw new AgentWorkspaceControllerError('AGENT_QUEUE_OWNER_INVALID')
          }
          for (const turn of result.items) {
            if (turnIDs.has(turn.id) || turnSequences.has(turn.queue_sequence)) {
              throw new AgentWorkspaceControllerError('AGENT_QUEUE_PAGE_INVALID')
            }
            turnIDs.add(turn.id)
            turnSequences.add(turn.queue_sequence)
          }
          turns.push(...result.items)
          if (result.queue_state) queueState = result.queue_state
          if (!result.next_cursor) break
          if (cursors.has(result.next_cursor)) throw new AgentWorkspaceControllerError('AGENT_QUEUE_CURSOR_INVALID')
          cursors.add(result.next_cursor)
          cursor = result.next_cursor
          if (page === maximumPageCount - 1) throw new AgentWorkspaceControllerError('AGENT_QUEUE_PAGE_LIMIT')
        }
        this.commit(replaceAgentQueuedTurns(this.state, sessionId, turns, queueState))
        return
      } catch (error) {
        if (this.disposed || request !== this.queueReads.get(sessionId) || authority !== this.queueAuthority(sessionId)) return
        if (errorCode(error) !== 'AGENT_REVISION_CONFLICT' || attempt === 2) throw error
      }
    }
  }

  private queuedTurnRequest(
    sessionId: string,
    input: {
      prompt: string
      attachment_ids: string[]
      force_context_compression: boolean
    },
  ) {
    const fingerprint = JSON.stringify([
      input.prompt,
      input.attachment_ids,
      input.force_context_compression,
    ])
    const current = this.queuedTurnRequests.get(sessionId)
    if (current?.fingerprint === fingerprint) return current
    const next = { fingerprint, clientRequestID: this.newClientRequestID() }
    this.queuedTurnRequests.set(sessionId, next)
    return next
  }

  private clearQueuedTurnRequest(sessionId: string, clientRequestID: string) {
    if (this.queuedTurnRequests.get(sessionId)?.clientRequestID === clientRequestID) {
      this.queuedTurnRequests.delete(sessionId)
    }
  }

  private acceptQueuedTurnMutation(sessionId: string, turn: AgentQueuedTurn, authority: number) {
    if (authority === this.queueAuthority(sessionId)) {
      this.commit(replaceAgentQueuedTurn(this.state, turn))
      this.bumpQueueAuthority(sessionId)
      return true
    }
    const current = this.state.queued_turns[sessionId]?.find(({ id }) => id === turn.id)
    if (turn.state === 'queued' && (!current || current.revision < turn.revision)) {
      void this.hydrateQueuedTurns(sessionId).catch((error) => this.captureError(error))
    }
    return false
  }

  private queuedTurn(sessionId: string, turnId: string) {
    const turn = this.state.queued_turns[sessionId]?.find(({ id }) => id === turnId)
    if (!turn || turn.state !== 'queued') throw new AgentWorkspaceControllerError('AGENT_QUEUED_TURN_UNAVAILABLE')
    return turn
  }

  private hydrateUsage(
    sessionId: string,
    mode: 'coalesce' | 'refresh' | 'restart' = 'coalesce',
  ) {
    if (this.disposed || !this.state.sessions.some(({ id }) => id === sessionId)) return
    const current = this.usageHydrations.get(sessionId)
    if (current && mode !== 'restart') {
      if (mode === 'refresh') current.dirty = true
      return current.promise
    }
    current?.controller.abort()
    const controller = new AbortController()
    const entry = { controller, dirty: false, promise: Promise.resolve() }
    entry.promise = (async () => {
      this.commit(beginAgentSessionUsageLoad(this.state, sessionId))
      do {
        entry.dirty = false
        try {
          const usage = await this.gateway.usage(sessionId, controller.signal)
          if (this.disposed || this.usageHydrations.get(sessionId) !== entry) return
          if (!entry.dirty) this.commit(acceptAgentSessionUsage(this.state, usage))
        } catch (error) {
          if (
            !this.disposed
            && this.usageHydrations.get(sessionId) === entry
            && !isAbortError(error)
            && !entry.dirty
          ) {
            this.commit(failAgentSessionUsageLoad(this.state, sessionId, errorCode(error)))
          }
        }
      } while (!this.disposed && !controller.signal.aborted && entry.dirty)
    })().finally(() => {
      if (this.usageHydrations.get(sessionId) === entry) {
        this.usageHydrations.delete(sessionId)
      }
    })
    this.usageHydrations.set(sessionId, entry)
    return entry.promise
  }

  private scheduleUsageRefresh(sessionId: string) {
    if (this.disposed || this.usageRefreshTimers.has(sessionId)) return
    if (!this.state.sessions.some(({ id }) => id === sessionId)) return
    const timer = this.setTimer(() => {
      this.usageRefreshTimers.delete(sessionId)
      if (!this.state.sessions.some(({ id }) => id === sessionId)) return
      void this.hydrateUsage(sessionId, 'refresh')
    }, usageRefreshDelay)
    this.usageRefreshTimers.set(sessionId, timer)
  }

  private cancelUsageHydrations(exceptSessionId?: string) {
    for (const [sessionId, hydration] of this.usageHydrations) {
      if (sessionId === exceptSessionId) continue
      hydration.controller.abort()
      this.usageHydrations.delete(sessionId)
    }
    for (const [sessionId, timer] of this.usageRefreshTimers) {
      if (sessionId === exceptSessionId) continue
      this.clearTimer(timer)
      this.usageRefreshTimers.delete(sessionId)
    }
  }

  private async loadMessages(sessionId: string, afterSequence: number, signal?: AbortSignal) {
    if (this.gateway.timelineSupported) {
      const page = await this.gateway.messages(sessionId, { view: 'timeline', limit: 100, signal })
      signal?.throwIfAborted()
      if (page.items.some(message => message.session_id !== sessionId)) throw new AgentWorkspaceControllerError('AGENT_MESSAGE_OWNER_INVALID')
      return page
    }
    return { items: await loadAgentMessages(this.gateway, sessionId, afterSequence, signal, (code) => new AgentWorkspaceControllerError(code)), has_older: false }
  }

  private async loadRunEvents(run: AgentRun, afterSequence: number, signal: AbortSignal, consume: (events: AgentRunEvent[]) => void) {
    let cursor = afterSequence
    for (;;) {
      signal.throwIfAborted()
      const result = await this.gateway.runEvents(run.id, {
        generation: run.generation,
        afterSequence: cursor,
        limit: 200,
        signal,
      })
      if (result.items.some((event) => (
        event.run_id !== run.id || event.generation !== run.generation
      ))) {
        throw new AgentWorkspaceControllerError('AGENT_RUN_EVENT_OWNER_INVALID')
      }
      if (result.items[0] && result.items[0].sequence !== cursor + 1) {
        throw new AgentWorkspaceControllerError('AGENT_RUN_EVENT_GAP')
      }
      signal.throwIfAborted()
      consume(result.items)
      if (!result.next_after_sequence) break
      if (result.next_after_sequence <= cursor) throw new AgentWorkspaceControllerError('AGENT_RUN_EVENT_CURSOR_INVALID')
      if (result.items[result.items.length - 1]?.sequence !== result.next_after_sequence) {
        throw new AgentWorkspaceControllerError('AGENT_RUN_EVENT_CURSOR_INVALID')
      }
      cursor = result.next_after_sequence
    }
  }

  private observeRuntime() {
    void Promise.resolve()
      .then(() => this.gateway.runtimeStatus())
      .then((status) => this.acceptRuntimeStatus(status))
      .catch(() => undefined)
    try {
      this.unsubscribeRuntime = this.gateway.onRuntimeStatus((status) => this.acceptRuntimeStatus(status))
    } catch {
      this.unsubscribeRuntime = undefined
    }
  }

  private acceptRuntimeStatus(status: AgentRuntimeStatus) {
    if (!this.disposed) this.commit({ ...this.state, runtime_status: status })
  }

  private async acceptSessionMutation(sessions: AgentSession[], sessionAuthority: number) {
    if (this.disposed) return
    // 请求期间完整列表已更新且成员缺失时，补读区分真正恢复与已归档、已删除的旧回执。
    if (sessionAuthority !== this.sessionAuthorityVersion
      && sessions.some((session) => !this.removedSessionIDs.has(session.id) && !this.state.sessions.some(({ id }) => id === session.id))) {
      await this.hydrateSessions().catch((error) => this.captureError(error))
      return
    }
    for (const session of sessions) {
      this.acceptSession(session)
    }
  }

  private acceptSession(session: AgentSession, select = false) {
    if (this.removedSessionIDs.has(session.id)) return
    this.sessionAuthorityVersion += 1
    const state = replaceAgentSessions(this.state, [
      session,
      ...this.state.sessions,
    ])
    const changedContextModels = changedContextModelSessions(this.state, state)
    this.commit(select ? selectAgentSession(state, session.id) : state)
    for (const sessionId of changedContextModels) void this.hydrateContext(sessionId, 'restart')
    if (select) {
      this.cancelUsageHydrations(session.id)
      void this.hydrateUsage(session.id)
    }
  }

  private recoverRuntimeWake(run: AgentRun) {
    void this.hydrateRun(run.id).catch((error) => this.captureError(error))
    void this.gateway.wakeQueue().catch((error) => this.captureError(error))
  }

  private runMutation<Result>(
    operation: () => Promise<Result>,
    lane: AgentMutationLane = 'workspace',
  ) {
    if (this.mutations.has(lane)) {
      return Promise.reject(new AgentWorkspaceControllerError('AGENT_MUTATION_IN_PROGRESS'))
    }
    if (lane.startsWith('queue:')) this.bumpQueueAuthority(lane.slice(6))
    const promise = operation()
    this.mutations.set(lane, promise)
    void promise.then(
      () => { if (this.mutations.get(lane) === promise) this.mutations.delete(lane) },
      () => { if (this.mutations.get(lane) === promise) this.mutations.delete(lane) },
    )
    return promise
  }

  private captureError(error: unknown, phase: AgentWorkspaceState['phase'] = 'degraded') {
    if (this.disposed || isAbortError(error)) return
    this.errorVersion += 1
    this.commit({ ...this.state, phase, error_code: errorCode(error) })
  }

  private invalidateHydrations() {
    this.authorityVersion += 1
    this.groupAuthorityVersion += 1
    for (const id of this.queueAuthorityVersions.keys()) this.bumpQueueAuthority(id)
    this.hydrateController?.abort()
    for (const hydration of this.runHydrations.values()) hydration.controller.abort()
    this.runHydrations.clear()
    for (const controller of this.messageHydrations.values()) controller.abort()
    this.messageHydrations.clear()
    for (const hydration of this.contextHydrations.values()) hydration.controller.abort()
    this.contextHydrations.clear()
    this.cancelUsageHydrations()
  }

  private commit(next: AgentWorkspaceState, streamNotification?: AgentStreamNotification) {
    if (next === this.state) return
    const previous = this.state
    if (previous.selected_session_id !== next.selected_session_id) this.conversation.select(next.selected_session_id)
    if (this.conversation.supported) next = { ...next, messages: this.conversation.retainRuntime(next.messages, next.runs, next.selected_session_id) }
    this.state = this.gateway.timelineSupported ? this.contentWindow.apply(next) : next
    if (this.conversation.supported && !this.disposed) {
      for (const run of Object.values(this.state.runs)) if (run.session_id === this.state.selected_session_id && run.status === 'completed'
        && previous.runs[run.id]?.revision !== run.revision) void this.conversation.refresh(run)
    }
    if (streamNotification) {
      this.scheduleStreamNotification(streamNotification)
      return
    }
    this.cancelStreamNotification()
    this.notifyListeners()
  }

  private streamNotificationForEvent(
    previousState: AgentWorkspaceState,
    event: AgentWorkspaceEvent,
  ): AgentStreamNotification | undefined {
    if (event.type !== 'upsert') return undefined
    if (event.run_event?.kind === 'message_delta') {
      return {
        run_id: event.run_event.run_id,
        generation: event.run_event.generation,
        sequence: event.run_event.sequence,
      }
    }
    const run = event.run
    const pending = run ? this.pendingStreamNotifications.get(run.id) : undefined
    const previousRun = run ? previousState.runs[run.id] : undefined
    if (!pending || !run || !previousRun) return undefined
    if (
      run.id !== pending.run_id
      || run.generation !== pending.generation
      || run.event_sequence !== pending.sequence
      || run.status !== previousRun.status
      || isAgentRunTerminal(run.status)
    ) {
      return undefined
    }
    return pending
  }

  private scheduleStreamNotification(streamNotification: AgentStreamNotification) {
    this.pendingStreamNotifications.set(streamNotification.run_id, streamNotification)
    if (this.streamNotificationTimer !== undefined) return
    this.streamNotificationTimer = this.setTimer(() => {
      this.streamNotificationTimer = undefined
      this.pendingStreamNotifications.clear()
      this.notifyListeners()
    }, streamRenderDelay)
  }

  private cancelStreamNotification() {
    if (this.streamNotificationTimer === undefined) return
    this.clearTimer(this.streamNotificationTimer)
    this.streamNotificationTimer = undefined
    this.pendingStreamNotifications.clear()
  }

  private notifyListeners() {
    for (const listener of this.listeners) listener()
  }
}

function lastMessageSequence(messages: AgentMessage[]) {
  return messages.reduce((maximum, message) => Math.max(maximum, message.sequence), 0)
}

function defaultClientRequestID() {
  return `agent-renderer-${crypto.randomUUID()}`
}

function errorCode(error: unknown) {
  if (error && typeof error === 'object') {
    const code = Reflect.get(error, 'code')
    if (typeof code === 'string' && code) return code
  }
  return error instanceof AgentWorkspaceControllerError ? error.code : 'AGENT_WORKSPACE_UNAVAILABLE'
}

function isAbortError(error: unknown) {
  if (error instanceof DOMException && error.name === 'AbortError') return true
  return errorCode(error) === 'REQUEST_ABORTED'
}

function changedContextModelSessions(
  previous: AgentWorkspaceState,
  next: AgentWorkspaceState,
) {
  const previousModels = new Map(previous.sessions.map((session) => [
    session.id,
    session.model_id,
  ]))
  return next.sessions
    .filter((session) => (
      !session.archived_at
      && previousModels.has(session.id)
      && previousModels.get(session.id) !== session.model_id
      && (next.selected_session_id === session.id || next.session_contexts[session.id] !== undefined)
    ))
    .map(({ id }) => id)
}

function isRecoverableQueuedTurnMutationError(error: unknown) {
  const code = errorCode(error)
  return code === 'NETWORK_ERROR' || code === 'REQUEST_TIMEOUT'
}

function usageRefreshSession(
  previous: AgentWorkspaceState,
  next: AgentWorkspaceState,
  event: AgentWorkspaceEvent,
) {
  if (event.type !== 'upsert') return undefined
  if (event.run_event?.kind === 'usage') {
    return next.runs[event.run_event.run_id]?.session_id
      ?? previous.runs[event.run_event.run_id]?.session_id
  }
  if (!event.run || !runUsageRequiresRefresh(previous.runs[event.run.id], event.run)) return undefined
  return event.run.session_id
}

function eventChangesQueueAuthority(event: AgentWorkspaceEvent) {
  if (event.type === 'snapshot') return true
  if (event.type === 'upsert') return Boolean(event.queued_turn || event.queue_state)
  return event.entity === 'queued_turn' || event.entity === 'session'
}

function runUsageRequiresRefresh(previous: AgentRun | undefined, next: AgentRun) {
  if (!previous || previous.generation !== next.generation) return isAgentRunTerminal(next.status)
  return previous.usage.input_tokens !== next.usage.input_tokens
    || previous.usage.cache_read_tokens !== next.usage.cache_read_tokens
    || previous.usage.cache_write_tokens !== next.usage.cache_write_tokens
    || previous.usage.output_tokens !== next.usage.output_tokens
    || previous.usage.reasoning_tokens !== next.usage.reasoning_tokens
    || previous.usage.total_tokens !== next.usage.total_tokens
    || previous.usage.estimated !== next.usage.estimated
    || (!isAgentRunTerminal(previous.status) && isAgentRunTerminal(next.status))
}

function runtimeStopAlreadyReconciled(errorCode: string | undefined) {
  return errorCode === 'AGENT_RUNTIME_RUN_NOT_ACTIVE'
    || errorCode === 'AGENT_RUNTIME_RUN_CONFLICT'
}

function mergeQueuedTurnOrderChanges(
  current: AgentQueuedTurn[],
  changes: AgentQueuedTurnOrderChange[],
) {
  if (changes.length === 0) return current
  const byID = new Map(current.map((turn) => [turn.id, turn]))
  let changed = false
  for (const change of changes) {
    const turn = byID.get(change.id)
    if (!turn) return undefined
    if (turn.revision > change.revision) continue
    if (turn.revision === change.revision) {
      if (
        turn.queue_sequence !== change.queue_sequence
        || turn.updated_at !== change.updated_at
      ) return undefined
      continue
    }
    byID.set(turn.id, {
      ...turn,
      queue_sequence: change.queue_sequence,
      revision: change.revision,
      updated_at: change.updated_at,
    })
    changed = true
  }
  if (!changed) return current
  const merged = [...byID.values()]
  const sequences = new Set(merged.map(({ queue_sequence }) => queue_sequence))
  if (sequences.size !== merged.length) return undefined
  return merged.sort((left, right) => (
    left.queue_sequence - right.queue_sequence || left.id.localeCompare(right.id)
  ))
}
