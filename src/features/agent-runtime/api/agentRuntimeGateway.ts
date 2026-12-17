import type {
  AgentAttachment,
  AgentToolImageSource,
  AgentMcpPolicy,
  AgentMessagePage,
  AgentQueueState,
  AgentQueuedTurn,
  AgentQueuedTurnMovePlacement,
  AgentQueuedTurnMoveResult,
  AgentQueuedTurnPage,
  AgentReasoningLevel,
  AgentRun,
  AgentRunEventPage,
  AgentResourceBindingUpdateInput,
  AgentResourceConnectionInput,
  AgentResourceConnectionView,
  AgentResourceKind,
  AgentResourceRecoveryInput,
  AgentResourceRecoveryView,
  AgentSession,
  AgentSessionGroup,
  AgentSessionMetadataInput,
  AgentSessionMoveInput,
  AgentSessionContext,
  AgentSessionInput,
  AgentSessionPage,
  AgentSessionUsage,
  AgentSessionUpdateInput,
} from '#entities/agent'
import type { AgentRuntimeCommandResult, AgentRuntimeStatus } from '#common/contracts'
import type { AgentWorkspaceObserver, AgentWorkspaceSubscription } from './agentSubscription.ts'

export interface AgentSessionListOptions {
  archived?: boolean
  query?: string
  cursor?: string
  limit?: number
  signal?: AbortSignal
}

export interface AgentMessageListOptions {
  anchorMessageId?: string
  view?: 'timeline'
  cursor?: string
  direction?: 'before' | 'after'
  afterSequence?: number
  limit?: number
  signal?: AbortSignal
}

export interface AgentRunEventListOptions {
  generation: number
  afterSequence?: number
  limit?: number
  signal?: AbortSignal
}

export interface AgentCreateRunInput {
  client_request_id: string
  prompt: string
  attachment_ids: string[]
  force_context_compression: boolean
}

export interface AgentWorkspaceGateway {
  readonly conversationSupported?: boolean
  conversation?(sessionId: string, options?: import('#entities/agent').AgentConversationOptions): Promise<import('#entities/agent').AgentConversationPage>
  messageProcess?(sessionId: string, messageId: string, options?: import('#entities/agent').AgentConversationOptions): Promise<import('#entities/agent').AgentConversationPage>
  readonly navigationSupported?: boolean
  navigation?(sessionId: string, options?: import('#entities/agent').AgentNavigationOptions): Promise<import('#entities/agent').AgentNavigationPage>
  navigationPreview?(sessionId: string, messageId: string, signal?: AbortSignal): Promise<import('#entities/agent').AgentNavigationPreview>
  fileReview?(sessionId: string, reviewId: string, digest: string, cursor?: string, signal?: AbortSignal): Promise<import('#shared/file-review').FileReviewPage>
  localDirectory?(sessionId: string, signal?: AbortSignal): Promise<import('#entities/agent').AgentLocalDirectory>
  subscribeEnvironmentChanges?(listener: () => void): () => void
  listEnvironmentPresets?(sshProfileId: string, options?: { signal?: AbortSignal }): Promise<{ items: import('#entities/command-dispatch').CommandEnvironmentPreset[] }>
  setLocalDirectory?(sessionId: string, path: string, expectedRevision: number, signal?: AbortSignal): Promise<import('#entities/agent').AgentLocalDirectory>
  desktopTasks?(runId: string, generation: number, cursor: string, waitMS: number, signal?: AbortSignal): Promise<import('#common/desktop-batch').DesktopTaskSnapshot>
  cancelDesktopTask?(runId: string, generation: number, clientRequestID: string, signal?: AbortSignal): Promise<void>
  hostDesktopSources?(signal?: AbortSignal): Promise<import('#common/contracts').HostDesktopTarget[]>
  readonly timelineSupported?: boolean
  readonly runtimeOwnedByHost?: boolean
  subscribeWorkspace?(observer: AgentWorkspaceObserver): AgentWorkspaceSubscription
  sessionGroups(signal?: AbortSignal): Promise<{ items: AgentSessionGroup[] }>
  createSessionGroup(name: string, signal?: AbortSignal): Promise<AgentSessionGroup>
  updateSessionGroup(id: string, input: { name: string; expected_revision: number }, signal?: AbortSignal): Promise<AgentSessionGroup>
  deleteSessionGroup(id: string, expectedRevision: number, signal?: AbortSignal): Promise<void>
  moveSessionGroup(id: string, input: AgentSessionMoveInput, signal?: AbortSignal): Promise<{ items: AgentSessionGroup[] }>
  moveSessionPin(id: string, input: AgentSessionMoveInput, signal?: AbortSignal): Promise<{ items: AgentSession[] }>
  moveSession(id: string, input: AgentSessionMoveInput, signal?: AbortSignal): Promise<{ items: AgentSession[] }>
  updateSessionMetadata(id: string, input: AgentSessionMetadataInput, signal?: AbortSignal): Promise<AgentSession>
  sessions(options?: AgentSessionListOptions): Promise<AgentSessionPage>
  session(id: string, signal?: AbortSignal): Promise<AgentSession>
  createSession(input: AgentSessionInput, signal?: AbortSignal): Promise<AgentSession>
  updateSession(id: string, input: AgentSessionUpdateInput, signal?: AbortSignal): Promise<AgentSession>
  replaceResourceBinding(id: string, input: AgentResourceBindingUpdateInput, signal?: AbortSignal): Promise<AgentSession>
  removeResourceBinding(id: string, expectedRevision: number, kind?: AgentResourceKind, signal?: AbortSignal): Promise<AgentSession>
  recoverResourceBinding(id: string, input: AgentResourceRecoveryInput, signal?: AbortSignal): Promise<AgentResourceRecoveryView>
  resourceBindingRecovery(id: string, signal?: AbortSignal): Promise<AgentResourceRecoveryView>
  cancelResourceBindingRecovery(id: string, operationId: string, signal?: AbortSignal): Promise<AgentResourceRecoveryView>
  connectResourceBinding(id: string, input: AgentResourceConnectionInput, signal?: AbortSignal): Promise<AgentResourceConnectionView>
  resourceBindingConnection(id: string, clientRequestId?: string, signal?: AbortSignal): Promise<AgentResourceConnectionView>
  cancelResourceBindingConnection(id: string, operationId: string, signal?: AbortSignal): Promise<AgentResourceConnectionView>
  deleteSession(id: string, expectedRevision: number, signal?: AbortSignal): Promise<void>
  uploadAttachment(sessionId: string, file: File, signal?: AbortSignal, origin?: AgentAttachment['origin']): Promise<AgentAttachment>
  attachment(id: string, signal?: AbortSignal): Promise<AgentAttachment>
  attachmentContent(id: string, signal?: AbortSignal, variant?: 'thumbnail'): Promise<Blob>
  toolImageContent(source: AgentToolImageSource, signal?: AbortSignal, variant?: 'thumbnail'): Promise<Blob>
  deleteAttachment(id: string, expectedRevision: number, signal?: AbortSignal): Promise<void>
  messages(sessionId: string, options?: AgentMessageListOptions): Promise<AgentMessagePage>
  queuedTurns(sessionId: string, options?: { cursor?: string; limit?: number; signal?: AbortSignal }): Promise<AgentQueuedTurnPage>
  enqueueTurn(sessionId: string, input: {
    client_request_id: string
    prompt: string
    attachment_ids: string[]
    force_context_compression: boolean
  }, signal?: AbortSignal): Promise<AgentQueuedTurn>
  beginQueuedTurnEdit(id: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentQueuedTurn>
  updateQueuedTurn(id: string, input: {
    prompt: string
    attachment_ids: string[]
    expected_revision: number
  }, signal?: AbortSignal): Promise<AgentQueuedTurn>
  cancelQueuedTurnEdit(id: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentQueuedTurn>
  deleteQueuedTurn(id: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentQueuedTurn>
  moveQueuedTurn(id: string, input: {
    expected_revision: number
    target_turn_id: string
    target_expected_revision: number
    placement: AgentQueuedTurnMovePlacement
  }, signal?: AbortSignal): Promise<AgentQueuedTurnMoveResult>
  steerQueuedTurn(input: {
    turn_id: string
    turn_revision: number
    run_id: string
    run_generation: number
    run_revision: number
  }): Promise<AgentRuntimeCommandResult>
  resumeQueue(sessionId: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentQueueState>
  wakeQueue(): Promise<AgentRuntimeCommandResult>
  context(sessionId: string, signal?: AbortSignal): Promise<AgentSessionContext>
  usage(sessionId: string, signal?: AbortSignal): Promise<AgentSessionUsage>
  createRun(sessionId: string, input: AgentCreateRunInput, signal?: AbortSignal): Promise<AgentRun>
  run(id: string, signal?: AbortSignal): Promise<AgentRun>
  stopRun(
    id: string,
    expectedRevision: number,
    expectedGeneration: number,
    signal?: AbortSignal,
  ): Promise<AgentRun>
  runEvents(id: string, options: AgentRunEventListOptions): Promise<AgentRunEventPage>
  eventsUrl(): string
  runtimeStatus(): Promise<AgentRuntimeStatus>
  startRuntime(run: Pick<AgentRun, 'id' | 'generation'>): Promise<AgentRuntimeCommandResult>
  stopRuntime(run: Pick<AgentRun, 'id' | 'generation'>): Promise<AgentRuntimeCommandResult>
  steerRuntime(run: Pick<AgentRun, 'id' | 'generation'>, message: string): Promise<AgentRuntimeCommandResult>
  onRuntimeStatus(callback: (status: AgentRuntimeStatus) => void): () => void
  updateMcpPolicy(input: {
    host_desktop?: { read: boolean; capture: boolean; control: boolean; elements?: boolean; secure_capture?: boolean; secure_control?: boolean }
    mounts?: AgentMcpPolicy['mounts']
    environments?: AgentMcpPolicy['environments']
    approval_bypass: boolean
    sync_scopes: boolean
    expected_revision: number
  }, signal?: AbortSignal): Promise<AgentMcpPolicy>
}

export interface AgentWorkspaceSessionDefaults {
  modelId: string
  reasoningLevel: AgentReasoningLevel
}
