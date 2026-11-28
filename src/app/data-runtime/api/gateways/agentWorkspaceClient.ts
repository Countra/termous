import type {
  AgentRuntimeCommandResult,
  AgentRuntimeStatus,
  AppConfig,
  TermousBridge,
} from '#common/contracts'
import type {
  AgentCreateRunInput,
  AgentMessageListOptions,
  AgentRunEventListOptions,
  AgentSessionListOptions,
  AgentWorkspaceGateway,
} from '#features/agent-runtime'
import {
  decodeAgentConversationPage,
  decodeAgentNavigationPage, decodeAgentNavigationPreview,
  decodeAgentMessagePage,
  decodeAgentQueueState,
  decodeAgentQueuedTurn,
  decodeAgentQueuedTurnMoveResult,
  decodeAgentQueuedTurnPage,
  decodeAgentAttachment,
  decodeAgentRun,
  decodeAgentRunEventPage,
  decodeAgentSession,
  decodeAgentSessionGroup,
  decodeAgentSessionGroups,
  decodeAgentSessionPins,
  decodeAgentSessionMoveResult,
  decodeAgentSessionContext,
  decodeAgentSessionPage,
  decodeAgentSessionUsage,
  decodeAgentResourceRecoveryView,
  decodeAgentResourceConnectionView,
} from '#features/agent-runtime'
import type {
  AgentRun,
  AgentToolImageSource,
  AgentQueuedTurnMovePlacement,
  AgentResourceBindingUpdateInput,
  AgentResourceConnectionInput,
  AgentResourceKind,
  AgentResourceRecoveryInput,
  AgentSessionInput,
  AgentSessionMetadataInput,
  AgentSessionMoveInput,
  AgentSessionUpdateInput,
} from '#entities/agent'
import { getTermousBridge } from '#shared/bridge'
import { decodeAgentLocalDirectory } from '#entities/agent'
import { AgentSetupClient } from './agentSetupClient.ts'
import { isHostDesktopTarget } from '#common/contracts'
import { isDesktopTaskSnapshot } from '#common/desktop-batch'
import { decodeFileReviewPage } from '#shared/file-review'

const agentPath = '/api/v1/agent'
type AgentRuntimeBridge = NonNullable<TermousBridge['agentRuntime']>

export class AgentWorkspaceClient extends AgentSetupClient implements AgentWorkspaceGateway {
  readonly conversationSupported = true
  conversation(sessionId: string, options: import('#entities/agent').AgentConversationOptions = {}) {
    const query = new URLSearchParams({ limit: String(options.limit ?? 100) })
    if (options.cursor) query.set('cursor', options.cursor)
    if (options.direction) query.set('direction', options.direction)
    if (options.messageId) query.set('message_id', options.messageId)
    if (options.anchorMessageId) query.set('anchor_message_id', options.anchorMessageId)
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/conversation?${query}`, { signal: options.signal })
      .then(value => decodeAgentConversationPage(value, sessionId, options.messageId))
  }
  messageProcess(sessionId: string, messageId: string, options: import('#entities/agent').AgentConversationOptions = {}) {
    const query = new URLSearchParams({ limit: String(options.limit ?? 100) })
    if (options.cursor) query.set('cursor', options.cursor)
    if (options.direction) query.set('direction', options.direction)
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/process?${query}`, { signal: options.signal })
      .then(value => decodeAgentConversationPage(value, sessionId, messageId, true))
  }
  fileReview(sessionId: string, reviewId: string, digest: string, cursor?: string, signal?: AbortSignal) {
    const params = new URLSearchParams({ digest })
    if (cursor) params.set('cursor', cursor)
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/file-reviews/${encodeURIComponent(reviewId)}?${params}`, { signal }).then(decodeFileReviewPage)
  }
  localDirectory(sessionId: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/local-directory`, { signal }).then(decodeAgentLocalDirectory)
  }
  setLocalDirectory(sessionId: string, path: string, expectedRevision: number, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/local-directory`, {
      method: 'PUT', body: { path, expected_revision: expectedRevision }, signal,
    }).then(decodeAgentLocalDirectory)
  }
  // 浏览器没有 Electron IPC；Core 停止接口负责通过控制通道通知实际 Worker。
  get runtimeOwnedByHost() { return !this.runtimeBridge }

  async desktopTasks(runId: string, generation: number, cursor: string, waitMS: number, signal?: AbortSignal) {
    const value = await this.request<unknown>(`${agentPath}/runs/${encodeURIComponent(runId)}/desktop-tasks/query`, {
      method: 'POST', body: { generation, after_cursor: cursor, wait_ms: waitMS }, signal,
    })
    if (!isDesktopTaskSnapshot(value, generation)) throw new Error('agent_desktop_task_invalid')
    return value
  }
  async cancelDesktopTask(runId: string, generation: number, clientRequestID: string, signal?: AbortSignal) {
    await this.request(`${agentPath}/runs/${encodeURIComponent(runId)}/desktop-tasks/cancel`, {
      method: 'POST', body: { generation, client_request_id: clientRequestID }, signal,
    })
  }
  async hostDesktopSources(signal?: AbortSignal) {
    const value = await this.request<unknown>(`${agentPath}/host-desktop-sources`, { signal })
    if (!Array.isArray(value)) throw new Error('agent_resource_invalid')
    return value.map((source: unknown) => {
      const target = source && typeof source === 'object' && 'target' in source ? source.target : undefined
      if (!isHostDesktopTarget(target) || target.host.kind !== 'screen') throw new Error('agent_resource_invalid')
      return target
    })
  }
  readonly timelineSupported = true
  readonly navigationSupported = true

  navigation(sessionId: string, options: import('#entities/agent').AgentNavigationOptions = {}) {
    const query = new URLSearchParams({ limit: String(options.limit ?? 100) })
    if (options.cursor) query.set('cursor', options.cursor)
    if (options.direction) query.set('direction', options.direction)
    if (options.anchorMessageId) query.set('anchor_message_id', options.anchorMessageId)
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/navigation?${query}`, { signal: options.signal })
      .then(value => decodeAgentNavigationPage(value, sessionId))
  }

  navigationPreview(sessionId: string, messageId: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/navigation/${encodeURIComponent(messageId)}/preview`, { signal })
      .then(value => decodeAgentNavigationPreview(value, sessionId, messageId))
  }
  private readonly runtimeBridge?: AgentRuntimeBridge

  constructor(config: Partial<AppConfig> = {}, runtimeBridge = getTermousBridge()?.agentRuntime) {
    super(config)
    this.runtimeBridge = runtimeBridge
  }

  sessions(options: AgentSessionListOptions = {}) {
    const query = new URLSearchParams({ limit: String(options.limit ?? 100) })
    if (options.archived !== undefined) query.set('archived', String(options.archived))
    if (options.query) query.set('query', options.query)
    if (options.cursor) query.set('cursor', options.cursor)
    return this.request<unknown>(`${agentPath}/sessions?${query.toString()}`, { signal: options.signal })
      .then(decodeAgentSessionPage)
  }

  sessionGroups(signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/session-groups`, { signal }).then(decodeAgentSessionGroups)
  }

  createSessionGroup(name: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/session-groups`, { method: 'POST', body: { name }, signal }).then(decodeAgentSessionGroup)
  }

  updateSessionGroup(id: string, input: { name: string; expected_revision: number }, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/session-groups/${encodeURIComponent(id)}`, { method: 'PATCH', body: input, signal }).then(decodeAgentSessionGroup)
  }

  deleteSessionGroup(id: string, expectedRevision: number, signal?: AbortSignal) {
    const query = new URLSearchParams({ expected_revision: String(expectedRevision) })
    return this.request<void>(`${agentPath}/session-groups/${encodeURIComponent(id)}?${query}`, { method: 'DELETE', signal })
  }

  moveSessionGroup(id: string, input: AgentSessionMoveInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/session-groups/${encodeURIComponent(id)}/move`, { method: 'POST', body: input, signal }).then(decodeAgentSessionGroups)
  }

  moveSessionPin(id: string, input: AgentSessionMoveInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/pin-move`, { method: 'POST', body: input, signal }).then(decodeAgentSessionPins)
  }

  moveSession(id: string, input: AgentSessionMoveInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/move`, { method: 'POST', body: input, signal }).then(decodeAgentSessionMoveResult)
  }

  updateSessionMetadata(id: string, input: AgentSessionMetadataInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/metadata`, { method: 'PATCH', body: input, signal }).then(decodeAgentSession)
  }

  session(id: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}`, { signal })
      .then(decodeAgentSession)
  }

  createSession(input: AgentSessionInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions`, { method: 'POST', body: input, signal })
      .then(decodeAgentSession)
  }

  updateSession(id: string, input: AgentSessionUpdateInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: input, signal,
    }).then(decodeAgentSession)
  }

  replaceResourceBinding(id: string, input: AgentResourceBindingUpdateInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding`, {
      method: 'PUT', body: input, signal,
    }).then(decodeAgentSession)
  }

  removeResourceBinding(id: string, expectedRevision: number, kind: AgentResourceKind = 'ssh_session', signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding`, {
      method: 'DELETE', body: { kind, expected_revision: expectedRevision }, signal,
    }).then(decodeAgentSession)
  }

  deleteSession(id: string, expectedRevision: number, signal?: AbortSignal) {
    return this.request<void>(`${agentPath}/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE', body: { expected_revision: expectedRevision }, signal,
    })
  }

  recoverResourceBinding(id: string, input: AgentResourceRecoveryInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding/recover`, {
      method: 'POST', body: input, signal,
    }).then((value) => decodeAgentResourceRecoveryView(value, id))
  }

  resourceBindingRecovery(id: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding/recovery?kind=ssh_session`, { signal })
      .then((value) => decodeAgentResourceRecoveryView(value, id))
  }

  cancelResourceBindingRecovery(id: string, operationId: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding/recovery/${encodeURIComponent(operationId)}/cancel`, {
      method: 'POST', signal,
    }).then((value) => decodeAgentResourceRecoveryView(value, id))
  }

  connectResourceBinding(id: string, input: AgentResourceConnectionInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding/connect`, {
      method: 'POST', body: input, signal,
    }).then((value) => decodeAgentResourceConnectionView(value, id))
  }

  resourceBindingConnection(id: string, clientRequestId?: string, signal?: AbortSignal) {
    const query = new URLSearchParams()
    if (clientRequestId) query.set('client_request_id', clientRequestId)
    const suffix = query.size ? `?${query.toString()}` : ''
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding/connection${suffix}`, { signal })
      .then((value) => decodeAgentResourceConnectionView(value, id))
  }

  cancelResourceBindingConnection(id: string, operationId: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(id)}/resource-binding/connection/${encodeURIComponent(operationId)}/cancel`, {
      method: 'POST', signal,
    }).then((value) => decodeAgentResourceConnectionView(value, id))
  }

  uploadAttachment(sessionId: string, file: File, signal?: AbortSignal, origin?: import('#entities/agent').AgentAttachment['origin']) {
    const body = new FormData()
    body.append('session_id', sessionId)
    body.append('file', file, file.name)
    if (origin) body.append('origin', JSON.stringify(origin))
    return this.request<unknown>(`${agentPath}/attachments`, {
      method: 'POST', body, signal, timeoutMs: 45_000,
    }).then(decodeAgentAttachment)
  }

  attachment(id: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/attachments/${encodeURIComponent(id)}`, { signal })
      .then(decodeAgentAttachment)
  }

  attachmentContent(id: string, signal?: AbortSignal, variant?: 'thumbnail') {
    return this.requestBlob(`${agentPath}/attachments/${encodeURIComponent(id)}/content${variant ? '?variant=thumbnail' : ''}`, {
      signal, timeoutMs: 45_000,
    })
  }

  toolImageContent(source: AgentToolImageSource, signal?: AbortSignal, variant?: 'thumbnail') {
    const { session_id, message_id, part_id, content_index, revision } = source
    return this.requestBlob(`${agentPath}/sessions/${encodeURIComponent(session_id)}/messages/${encodeURIComponent(message_id)}/parts/${encodeURIComponent(part_id)}/images/${content_index}?revision=${revision}${variant ? '&variant=thumbnail' : ''}`, {
      signal, timeoutMs: 45_000,
    })
  }

  deleteAttachment(id: string, expectedRevision: number, signal?: AbortSignal) {
    return this.request<void>(`${agentPath}/attachments/${encodeURIComponent(id)}`, {
      method: 'DELETE', body: { expected_revision: expectedRevision }, signal,
    })
  }

  messages(sessionId: string, options: AgentMessageListOptions = {}) {
    const query = new URLSearchParams({ limit: String(options.limit ?? 200) })
    if (options.afterSequence !== undefined) query.set('after_sequence', String(options.afterSequence))
    if (options.view) query.set('view', options.view)
    if (options.cursor) query.set('cursor', options.cursor)
    if (options.direction) query.set('direction', options.direction)
    if (options.anchorMessageId) query.set('anchor_message_id', options.anchorMessageId)
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/messages?${query.toString()}`, {
      signal: options.signal,
    }).then(decodeAgentMessagePage)
  }

  queuedTurns(sessionId: string, options: { cursor?: string; limit?: number; signal?: AbortSignal } = {}) {
    const query = new URLSearchParams({ limit: String(options.limit ?? 200) })
    if (options.cursor) query.set('cursor', options.cursor)
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/queued-turns?${query.toString()}`, {
      signal: options.signal,
    }).then(decodeAgentQueuedTurnPage)
  }

  enqueueTurn(sessionId: string, input: {
    client_request_id: string
    prompt: string
    attachment_ids: string[]
    force_context_compression: boolean
  }, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/queued-turns`, {
      method: 'POST', body: input, signal,
    }).then(decodeAgentQueuedTurn)
  }

  beginQueuedTurnEdit(id: string, expectedRevision: number, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/queued-turns/${encodeURIComponent(id)}/begin-edit`, {
      method: 'POST', body: { expected_revision: expectedRevision }, signal,
    }).then(decodeAgentQueuedTurn)
  }

  updateQueuedTurn(id: string, input: { prompt: string; attachment_ids: string[]; expected_revision: number }, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/queued-turns/${encodeURIComponent(id)}`, {
      method: 'PATCH', body: input, signal,
    }).then(decodeAgentQueuedTurn)
  }

  cancelQueuedTurnEdit(id: string, expectedRevision: number, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/queued-turns/${encodeURIComponent(id)}/cancel-edit`, {
      method: 'POST', body: { expected_revision: expectedRevision }, signal,
    }).then(decodeAgentQueuedTurn)
  }

  deleteQueuedTurn(id: string, expectedRevision: number, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/queued-turns/${encodeURIComponent(id)}`, {
      method: 'DELETE', body: { expected_revision: expectedRevision }, signal,
    }).then(decodeAgentQueuedTurn)
  }

  moveQueuedTurn(id: string, input: {
    expected_revision: number
    target_turn_id: string
    target_expected_revision: number
    placement: AgentQueuedTurnMovePlacement
  }, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/queued-turns/${encodeURIComponent(id)}/move`, {
      method: 'POST', body: input, signal,
    }).then(decodeAgentQueuedTurnMoveResult)
  }

  steerQueuedTurn(input: {
    turn_id: string
    turn_revision: number
    run_id: string
    run_generation: number
    run_revision: number
  }) {
    return this.requireRuntimeBridge().steerQueuedTurn({
      queued_turn_id: input.turn_id,
      expected_revision: input.turn_revision,
      run_id: input.run_id,
      generation: input.run_generation,
      expected_run_revision: input.run_revision,
    })
  }

  resumeQueue(sessionId: string, expectedRevision: number, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/queue/resume`, {
      method: 'POST', body: { expected_revision: expectedRevision }, signal,
    }).then(decodeAgentQueueState)
  }

  wakeQueue() {
    return this.requireRuntimeBridge().wake()
  }

  context(sessionId: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/context`, { signal })
      .then((value) => decodeAgentSessionContext(value, sessionId))
  }

  usage(sessionId: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/usage`, { signal })
      .then((value) => decodeAgentSessionUsage(value, sessionId))
  }

  createRun(sessionId: string, input: AgentCreateRunInput, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/sessions/${encodeURIComponent(sessionId)}/runs`, {
      method: 'POST', body: input, signal,
    }).then(decodeAgentRun)
  }

  run(id: string, signal?: AbortSignal) {
    return this.request<unknown>(`${agentPath}/runs/${encodeURIComponent(id)}`, { signal })
      .then(decodeAgentRun)
  }

  stopRun(
    id: string,
    expectedRevision: number,
    expectedGeneration: number,
    signal?: AbortSignal,
  ) {
    return this.request<unknown>(`${agentPath}/runs/${encodeURIComponent(id)}/stop`, {
      method: 'POST',
      body: {
        expected_revision: expectedRevision,
        expected_generation: expectedGeneration,
      },
      signal,
    }).then(decodeAgentRun)
  }

  runEvents(id: string, options: AgentRunEventListOptions) {
    const query = new URLSearchParams({
      generation: String(options.generation),
      after_sequence: String(options.afterSequence ?? 0),
      limit: String(options.limit ?? 200),
    })
    return this.request<unknown>(`${agentPath}/runs/${encodeURIComponent(id)}/events?${query.toString()}`, {
      signal: options.signal,
    }).then(decodeAgentRunEventPage)
  }

  eventsUrl() {
    return this.websocketUrl(`${agentPath}/events`)
  }

  runtimeStatus() {
    return this.requireRuntimeBridge().getStatus()
  }

  startRuntime(run: Pick<AgentRun, 'id' | 'generation'>): Promise<AgentRuntimeCommandResult> {
    return this.requireRuntimeBridge().start({ run_id: run.id, generation: run.generation })
  }

  stopRuntime(run: Pick<AgentRun, 'id' | 'generation'>): Promise<AgentRuntimeCommandResult> {
    return this.requireRuntimeBridge().stop({ run_id: run.id, generation: run.generation })
  }

  steerRuntime(run: Pick<AgentRun, 'id' | 'generation'>, message: string): Promise<AgentRuntimeCommandResult> {
    return this.requireRuntimeBridge().steer({ run_id: run.id, generation: run.generation, message })
  }

  onRuntimeStatus(callback: (status: AgentRuntimeStatus) => void) {
    return this.requireRuntimeBridge().onStatus(callback)
  }

  private requireRuntimeBridge() {
    if (!this.runtimeBridge) throw new Error('AGENT_RUNTIME_BRIDGE_UNAVAILABLE')
    return this.runtimeBridge
  }
}
