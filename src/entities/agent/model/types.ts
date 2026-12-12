import type { AgentProgressActivity, AgentProgressData, HostDesktopTarget } from '#common/contracts'
export const agentApiModes = ['responses', 'chat_completions'] as const
export type AgentApiMode = (typeof agentApiModes)[number]

export const agentReasoningLevels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type AgentReasoningLevel = (typeof agentReasoningLevels)[number]

export const agentReadinessStates = ['ready', 'needs_setup', 'needs_repair', 'blocked'] as const
export type AgentReadinessState = (typeof agentReadinessStates)[number]

export const agentReadinessComponentStates = ['ready', 'missing', 'outdated', 'unavailable'] as const
export type AgentReadinessComponentState = (typeof agentReadinessComponentStates)[number]

export interface AgentSettings {
  execution_budget?: import('#common/contracts').ExecutionBudget
  default_model_id?: string
  default_reasoning_level: AgentReasoningLevel
  global_context_window_tokens: number
  global_max_output_tokens: number
  context_compaction_threshold_percent: number
  max_concurrent_runs: number
  connect_ssh_profile_on_bind: boolean
  show_turn_token_usage: boolean
  revision: number
}

export interface AgentReadinessComponent {
  status: AgentReadinessComponentState
  message: string
}

export interface AgentMcpPolicy {
  host_desktop?: { read: boolean; capture: boolean; control: boolean; elements?: boolean; secure_capture?: boolean; secure_control?: boolean }
  mounts?: { read: boolean; manage: boolean }
  environments?: { use: boolean; read: boolean; manage: boolean }
  client_id: string
  approval_bypass: boolean
  scope_count: number
  required_scope_count: number
  scope_sync_required: boolean
  revision: number
}

export interface AgentReadiness {
  status: AgentReadinessState
  mcp_runtime: AgentReadinessComponent
  mcp_client: AgentReadinessComponent
  skills_bundle: AgentReadinessComponent
  default_model: AgentReadinessComponent
  mcp_policy?: AgentMcpPolicy
  settings: AgentSettings
}

export const agentModelRefreshStatuses = ['never', 'ready', 'stale', 'failed'] as const
export type AgentModelRefreshStatus = (typeof agentModelRefreshStatuses)[number]
export const agentModelAvailabilities = ['available', 'missing'] as const
export type AgentModelAvailability = (typeof agentModelAvailabilities)[number]
export const agentModelSources = ['sync', 'manual'] as const
export type AgentModelSource = (typeof agentModelSources)[number]
export const agentModelParameterModes = ['inherit_global', 'custom'] as const
export type AgentModelParameterMode = (typeof agentModelParameterModes)[number]
export const agentModelReasoningControls = ['none', 'openai_effort'] as const
export type AgentModelReasoningControl = (typeof agentModelReasoningControls)[number]
export const agentModelListStates = ['active', 'removed', 'all'] as const
export type AgentModelListState = (typeof agentModelListStates)[number]

export interface AgentModelProvider {
  id: string
  name: string
  api_mode: AgentApiMode
  base_url: string
  enabled: boolean
  api_key_configured: boolean
  refresh_status: AgentModelRefreshStatus
  last_refresh_attempt_at?: string
  last_refresh_success_at?: string
  last_refresh_error_code?: string
  revision: number
  created_at: string
  updated_at: string
}

export interface AgentModelProviderPage {
  items: AgentModelProvider[]
  next_cursor?: string
}

export interface AgentModelProviderInput {
  name: string
  api_mode: AgentApiMode
  base_url: string
  enabled: boolean
  confirm_insecure_http: boolean
  api_key?: string
  remove_api_key?: boolean
}

export interface AgentModelProviderUpdateInput extends AgentModelProviderInput {
  expected_revision: number
}

export interface AgentModel {
  id: string
  provider_id: string
  remote_model_id: string
  display_name: string
  owned_by?: string
  availability: AgentModelAvailability
  source: AgentModelSource
  parameter_mode: AgentModelParameterMode
  context_window_tokens: number
  max_output_tokens: number
  default_reasoning_level: AgentReasoningLevel
  reasoning_control: AgentModelReasoningControl
  supported_reasoning_levels: AgentReasoningLevel[]
  supports_images: boolean
  supports_reasoning: boolean
  capabilities_confirmed: boolean
  removed_at?: string
  effective_context_window_tokens: number
  effective_max_output_tokens: number
  effective_default_reasoning_level: AgentReasoningLevel
  first_seen_at: string
  last_seen_at: string
  revision: number
  created_at: string
  updated_at: string
}

export interface AgentModelPage {
  items: AgentModel[]
  next_cursor?: string
}

export interface AgentModelListQuery {
  provider_id?: string
  state?: AgentModelListState
  source?: AgentModelSource
}

export interface AgentModelCreateInput {
  remote_model_id: string
  display_name: string
  parameter_mode: AgentModelParameterMode
  context_window_tokens: number
  max_output_tokens: number
  default_reasoning_level: AgentReasoningLevel
  supports_images: boolean
  reasoning_control: AgentModelReasoningControl
  supported_reasoning_levels: AgentReasoningLevel[]
  capabilities_confirmed: true
  expected_revision: number
}

export interface AgentModelCreateResult {
  model: AgentModel
  provider_revision: number
}

export interface AgentModelUpdateInput {
  display_name: string
  parameter_mode: AgentModelParameterMode
  context_window_tokens: number
  max_output_tokens: number
  default_reasoning_level: AgentReasoningLevel
  supports_images: boolean
  reasoning_control: AgentModelReasoningControl
  supported_reasoning_levels: AgentReasoningLevel[]
  capabilities_confirmed: true
  expected_revision: number
}

export interface AgentModelTestResult {
  status: 'ready' | 'failed'
  latency_ms: number
  model_id: string
  message: string
}

export interface AgentProviderTestResult {
  status: 'ready' | 'failed'
  latency_ms: number
  model_count: number
  message: string
}

export const agentRunStatuses = [
  'queued',
  'starting',
  'running',
  'waiting_approval',
  'stopping',
  'completed',
  'failed',
  'cancelled',
  'interrupted',
] as const
export type AgentRunStatus = (typeof agentRunStatuses)[number]

export const agentMessageRoles = ['user', 'assistant'] as const
export type AgentMessageRole = (typeof agentMessageRoles)[number]

export const agentMessageStatuses = ['pending', 'streaming', 'completed', 'failed', 'interrupted'] as const
export type AgentMessageStatus = (typeof agentMessageStatuses)[number]

export const agentMessagePartKinds = ['text', 'reasoning', 'tool_call', 'tool_result', 'task_result'] as const
export type AgentMessagePartKind = (typeof agentMessagePartKinds)[number]

export const agentAttachmentStates = ['ready', 'reserved', 'bound'] as const
export type AgentAttachmentState = (typeof agentAttachmentStates)[number]

export type AgentTerminalReferenceOrigin = import('#common/contracts').AgentTerminalReferenceOrigin

export interface AgentAttachment {
  id: string
  session_id: string
  original_name: string
  mime_type: string
  kind: 'text' | 'image'
  origin?: AgentTerminalReferenceOrigin
  size_bytes: number
  state: AgentAttachmentState
  expires_at?: string
  revision: number
  created_at: string
  updated_at: string
}

export const agentSourceContextKinds = ['workbench', 'files', 'host_profile', 'forward_failure'] as const
export type AgentSourceContextKind = (typeof agentSourceContextKinds)[number]

export interface AgentSourceContext {
  kind: AgentSourceContextKind
  entity_id: string
  title: string
  summary: string
}

export const agentResourceKinds = ['ssh_session', 'ssh_profile', 'file_profile', 'desktop_session', 'desktop_profile', 'desktop_workflow', 'host_desktop'] as const
export type AgentResourceKind = (typeof agentResourceKinds)[number]
export type AgentResourceSlot = 'ssh' | 'file' | 'desktop' | 'workflow'

interface SSHEnvironmentPreset {
  environment_preset_id?: string
  environment_preset_revision?: number
}

export type AgentResourceReference =
  | { kind: 'host_desktop'; desktop_target: HostDesktopTarget }
  | (SSHEnvironmentPreset & { kind: 'ssh_session'; session_id: string; clear_environment_preset?: boolean })
  | (SSHEnvironmentPreset & { kind: 'ssh_profile'; ssh_profile_id: string; clear_environment_preset?: boolean })
  | { kind: 'file_profile'; file_access_profile_id: string }
  | { kind: 'desktop_session'; session_id: string; connection_generation: number }
  | { kind: 'desktop_profile'; desktop_profile_id: string }
  | { kind: 'desktop_workflow'; workflow_id: string; workflow_version: number }

interface AgentResourceBindingBase {
  bound_at: string
}

export interface AgentMessageResource {
  desktop_target?: HostDesktopTarget
  version?: number
  kind: AgentResourceKind
  id: string
  name: string
  host_name?: string
}

export type AgentResourceBinding = AgentResourceBindingBase & (
  | { kind: 'host_desktop'; desktop_target: HostDesktopTarget; host_id?: never; host_name?: never }
  | { kind: 'desktop_session'; session_id: string; connection_generation: number; desktop_profile_id: string; desktop_profile_name: string; host_id: string; host_name: string; protocol: 'rdp' | 'vnc' }
  | { kind: 'desktop_profile'; desktop_profile_id: string; desktop_profile_name: string; host_id: string; host_name: string; protocol: 'rdp' | 'vnc' }
  | { kind: 'desktop_workflow'; workflow_id: string; workflow_name: string; workflow_version: number; host_id?: never; host_name?: never }
  | (SSHEnvironmentPreset & { kind: 'ssh_session'; session_id: string; host_id: string; ssh_profile_id: string; host_name: string; platform: 'linux' | 'windows' })
  | (SSHEnvironmentPreset & { kind: 'ssh_profile'; host_id: string; ssh_profile_id: string; host_name: string; ssh_profile_name: string; platform: 'linux' | 'windows' })
  | {
      kind: 'file_profile'
      file_access_profile_id: string
      file_access_profile_name: string
      engine: string
      host_id?: string
      host_name?: string
      ssh_profile_id?: string
    }
)

export type AgentSSHResourceBinding = Extract<AgentResourceBinding, { kind: 'ssh_session' }>
export type AgentSSHProfileResourceBinding = Extract<AgentResourceBinding, { kind: 'ssh_profile' }>
export type AgentFileResourceBinding = Extract<AgentResourceBinding, { kind: 'file_profile' }>
export type AgentSSHSlotResourceBinding = AgentSSHResourceBinding | AgentSSHProfileResourceBinding

export interface AgentFileResourceState {
  file_access_profile_id: string
  file_access_profile_name: string
  host_id?: string
  host_name?: string
  ssh_profile_id?: string
  engine: string
  status: 'ready' | 'unavailable'
}

export type AgentDesktopResourceBinding = Extract<AgentResourceBinding, { kind: 'desktop_session' | 'desktop_profile' | 'desktop_workflow' | 'host_desktop' }>
export type AgentDesktopResourceState = Omit<Extract<AgentDesktopResourceBinding, { kind: 'desktop_session' }>, 'bound_at'> & { status: 'ready' | 'unavailable' }
  | Omit<Extract<AgentDesktopResourceBinding, { kind: 'desktop_profile' }>, 'bound_at'> & { status: 'ready' | 'unavailable' }
  | Omit<Extract<AgentDesktopResourceBinding, { kind: 'desktop_workflow' }>, 'bound_at'> & { status: 'ready' | 'unavailable' }
  | Omit<Extract<AgentDesktopResourceBinding, { kind: 'host_desktop' }>, 'bound_at'> & { status: 'ready' | 'unavailable' }
export type AgentResourceState = AgentSSHResourceState | AgentSSHProfileResourceState | AgentFileResourceState | AgentDesktopResourceState

export interface AgentSSHResourceState {
  session_id: string
  host_id: string
  ssh_profile_id: string
  host_name: string
  ssh_profile_name: string
  status: 'ready' | 'unavailable'
  started_at: string
}

export interface AgentSSHProfileResourceState {
  host_id: string
  ssh_profile_id: string
  host_name: string
  ssh_profile_name: string
  platform: 'linux' | 'windows'
  status: 'ready' | 'unavailable'
}

export type AgentLaunchIntent = { key: number } & (
  | {
      source: 'terminal_selection'
      target: { kind: 'new' } | { kind: 'session'; session_id: string }
      text: string
      origin: import('#common/contracts').AgentTerminalReferenceOrigin
      resource_reference: Extract<AgentResourceReference, { kind: 'ssh_session' }>
      source_resource: AgentSSHResourceState
    }
  | {
      source: 'connection_reference'
      target: { kind: 'new' } | { kind: 'session'; session_id: string }
      resource_reference: Extract<AgentResourceReference, { kind: 'ssh_session' | 'file_profile' | 'desktop_session' }>
      source_resource: AgentSSHResourceState | AgentFileResourceState | Extract<AgentDesktopResourceState, { kind: 'desktop_session' }>
    }
)

export type AgentLaunchRequest = AgentLaunchIntent extends infer Intent
  ? Intent extends { key: number }
    ? Omit<Intent, 'key'>
    : never
  : never

export type AgentJsonValue =
  | null
  | boolean
  | number
  | string
  | AgentJsonValue[]
  | { [key: string]: AgentJsonValue }

export interface AgentSession {
  independent_ssh?: boolean
  origin?: 'remote'
  creator_device_id?: string
  id: string
  title: string
  group_id?: string
  pinned?: boolean
  pin_order?: number
  sort_order?: number
  last_activity_at?: string
  model_id: string
  reasoning_level: AgentReasoningLevel
  archived_at?: string
  revision: number
  created_at: string
  updated_at: string
  resource_bindings?: AgentResourceBinding[]
}

export interface AgentSessionPage {
  items: AgentSession[]
  next_cursor?: string
}

export interface AgentSessionInput {
  title: string
  group_id?: string
  auto_title_allowed?: boolean
  model_id: string
  reasoning_level: AgentReasoningLevel
  resource_reference?: AgentResourceReference
}

export interface AgentSessionUpdateInput {
  title: string
  model_id: string
  reasoning_level: AgentReasoningLevel
  archived: boolean
  expected_revision: number
}

export interface AgentSessionMetadataInput {
  title?: string
  group_id?: string
  pinned?: boolean
  archived?: boolean
  expected_revision: number
}

export interface AgentSessionGroup {
  id: string
  name: string
  sort_order: number
  revision: number
  created_at: string
  updated_at: string
}

export interface AgentSessionMoveInput {
  expected_revision: number
  target_id: string
  target_expected_revision: number
  placement: 'before' | 'after'
}

export type AgentResourceBindingUpdateInput = AgentResourceReference & {
  expected_revision: number
}

export interface AgentToolCallPart {
  tool_call_id: string
  tool_name: string
  arguments: AgentJsonValue
}

export interface AgentToolResultPart {
  tool_call_id: string
  tool_name: string
  content: AgentJsonValue
  is_error: boolean
  images?: AgentToolImageMetadata[]
}

export interface AgentToolImageMetadata {
  content_index: number
  mime_type: string
  size_bytes: number
}

export interface AgentToolImageSource {
  session_id: string
  message_id: string
  part_id: string
  content_index: number
  revision: number
}

export interface AgentResponseFailure {
  attempt_id: string
  error_message: string
}

export type AgentMessagePart = {
  id: string
  message_id: string
  sequence: number
  revision: number
  created_at: string
  updated_at: string
} & (
  | { kind: 'text'; text: string; source_context?: AgentSourceContext; resources?: AgentMessageResource[]; response_failure?: AgentResponseFailure }
  | { kind: 'reasoning'; text: string; response_failure?: AgentResponseFailure }
  | { kind: 'tool_call'; tool_call: AgentToolCallPart; response_failure?: AgentResponseFailure }
  | { kind: 'tool_result'; tool_result: AgentToolResultPart; response_failure?: never }
  | { kind: 'task_result'; task_result: import('#common/desktop-batch').DesktopTaskReceipt; response_failure?: never }
)

export interface AgentRequestUsage {
  effective_tools?: string[]
  context_fingerprint?: string
  execution_summary_tokens?: number
  error_code?: string
  request_index: number
  purpose: 'response' | 'compaction'
  tool_count: number
  schema_bytes: number
  schema_tokens_estimate: number
  images: { width: number; height: number }[]
  usage: AgentUsage
  duration_ms: number
  outcome: 'completed' | 'failed' | 'cancelled'
}

export interface AgentMessage {
  image_sources?: Array<AgentToolImageSource & { reference: string; mime_type: string; size_bytes: number }>
  progress?: AgentProgressActivity[]
  request_usage?: AgentRequestUsage[]
  id: string
  session_id: string
  role: AgentMessageRole
  status: AgentMessageStatus
  sequence: number
  revision: number
  created_at: string
  updated_at: string
  parts: AgentMessagePart[]
  attachments: AgentAttachment[]
  turn_usage?: AgentMessageTurnUsage
  compactions?: AgentCompactionActivity[]
  retries?: AgentRetryActivity[]
}

export interface AgentRetryData {
  retry_id: string
  assistant_message_id: string
  purpose: 'response' | 'compaction'
  after_part_sequence: number
  status: 'waiting' | 'requesting' | 'completed' | 'failed' | 'cancelled'
  attempt: number
  max_retries: 3
  delay_ms: number
  error_message: string
  duration_ms?: number
}

export interface AgentRetryActivity extends AgentRetryData {
  created_at: string
}

export interface AgentCompactionData {
  compaction_id: string
  status: 'started' | 'completed' | 'failed' | 'cancelled'
  reason: 'threshold' | 'manual'
  assistant_message_id: string
  after_part_sequence: number
  tokens_before: number
  tokens_after?: number
  context_window_tokens?: number
  duration_ms?: number
  error_code?: string
}

export interface AgentCompactionActivity extends AgentCompactionData {
  created_at: string
}

export type AgentContextUsageBasis = 'pi_estimate' | 'provider_usage'
export type AgentContextCompressionStatus = 'unknown' | 'available' | 'unavailable'

export interface AgentContextUsageData {
  compression_trigger_tokens?: number
  estimated_tokens: number
  context_window_tokens: number
  estimated: boolean
  warning: boolean
  compression_available: boolean
  basis?: AgentContextUsageBasis
  compression_status?: AgentContextCompressionStatus
}

export interface AgentContextLastSnapshot {
  model_id: string
  model_name: string
  estimated_tokens: number
  context_window_tokens: number
  basis?: AgentContextUsageBasis
}

export interface AgentMessageTurnUsage {
  run_id: string
  usage: AgentUsage
  error_code?: string
  error_message?: string
  started_at?: string
  completed_at?: string
}

export interface AgentMessagePage {
  before_cursor?: string
  after_cursor?: string
  has_older?: boolean
  has_newer?: boolean
  items: AgentMessage[]
  next_after_sequence?: number
}

export interface AgentContextCheckpoint {
  boundary_message_sequence: number
  estimated_tokens: number
  created_at: string
}

export interface AgentSessionContext extends AgentContextUsageData {
  session_id: string
  assessment?: 'ready' | 'pending'
  model_id?: string
  last_snapshot?: AgentContextLastSnapshot
  checkpoint?: AgentContextCheckpoint
}

export interface AgentUsage {
  input_tokens: number
  cache_read_tokens: number
  cache_write_tokens: number
  output_tokens: number
  reasoning_tokens: number
  total_tokens: number
  estimated: boolean
}

export const agentQueuedTurnStates = ['queued', 'dispatched', 'cancelled'] as const
export type AgentQueuedTurnState = (typeof agentQueuedTurnStates)[number]

export interface AgentQueuedTurn {
  id: string
  session_id: string
  client_request_id: string
  queue_sequence: number
  prompt: string
  source_context?: AgentSourceContext
  model_id: string
  reasoning_level: AgentReasoningLevel
  force_context_compression: boolean
  state: AgentQueuedTurnState
  editing: boolean
  interrupt_target_run_id?: string
  dispatched_run_id?: string
  error_code?: string
  error_message?: string
  revision: number
  created_at: string
  updated_at: string
  attachments: AgentAttachment[]
}

export interface AgentQueuedTurnPage {
  items: AgentQueuedTurn[]
  queue_state?: AgentQueueState
  next_cursor?: string
}

export type AgentQueuedTurnMovePlacement = 'before' | 'after'

export interface AgentQueuedTurnOrderChange {
  id: string
  queue_sequence: number
  revision: number
  updated_at: string
}

export interface AgentQueuedTurnMoveResult {
  items: AgentQueuedTurnOrderChange[]
}

export interface AgentQueueState {
  session_id: string
  state: 'running' | 'paused'
  pause_reason?: string
  paused_by_run_id?: string
  revision: number
}

export interface AgentSessionUsage extends AgentUsage {
  session_id: string
  run_count: number
  updated_at?: string
}

export interface AgentRunModelSnapshot {
  api_mode: AgentApiMode
  base_url: string
  model_id: string
  provider_id: string
  provider_name: string
  model_display_name: string
  provider_revision: number
  model_revision: number
  context_window_tokens: number
  max_output_tokens: number
  context_compaction_threshold_percent: number
  supports_images: boolean
  reasoning_control: AgentModelReasoningControl
  supported_reasoning_levels: AgentReasoningLevel[]
  supports_reasoning: boolean
}

export interface AgentRun {
  id: string
  client_request_id: string
  session_id: string
  generation: number
  event_sequence: number
  status: AgentRunStatus
  user_message_id: string
  assistant_message_id: string
  provider_id: string
  model_id: string
  model_snapshot: AgentRunModelSnapshot
  reasoning_level: AgentReasoningLevel
  usage: AgentUsage
  error_code?: string
  error_message?: string
  revision: number
  queued_at: string
  started_at?: string
  completed_at?: string
  updated_at: string
}

export const agentRunEventKinds = [
  'assistant_response',
  'status',
  'message_delta',
  'message_part',
  'tool_started',
  'tool_prepared',
  'tool_progress',
  'tool_completed',
  'tool_failed',
  'approval_waiting',
  'approval_resolved',
  'steer',
  'steer_applied',
  'usage',
  'compaction',
  'retry',
  'progress',
  'context_usage',
  'request_usage',
  'error',
] as const
export type AgentRunEventKind = (typeof agentRunEventKinds)[number]

export interface AgentToolEventData {
  phase?: 'preparing' | 'waiting' | 'executing'
  tool_call_id: string
  tool_name: string
  arguments?: AgentJsonValue
  result?: AgentJsonValue
  duration_ms?: number
  error_code?: string
}

interface AgentRunEventBase<Kind extends AgentRunEventKind, Payload> {
  id: string
  run_id: string
  generation: number
  sequence: number
  kind: Kind
  payload: Payload
  created_at: string
}

export type AgentRunEvent =
  | AgentRunEventBase<'assistant_response', { assistant_response: import('./assistantResponse.ts').AgentAssistantResponse }>
  | AgentRunEventBase<'status', { status: { status: AgentRunStatus } }>
  | AgentRunEventBase<'message_delta', {
      message_delta: {
        message_id: string
        part_id: string
        kind: 'text' | 'reasoning'
        delta: string
      }
    }>
  | AgentRunEventBase<'message_part', { message_part: AgentMessagePart }>
  | AgentRunEventBase<'tool_started' | 'tool_prepared' | 'tool_progress' | 'tool_completed' | 'tool_failed', {
      tool: AgentToolEventData
    }>
  | AgentRunEventBase<'approval_waiting' | 'approval_resolved', {
      approval: { approval_id: string; decision?: string }
    }>
  | AgentRunEventBase<'steer', {
      steer: { client_request_id: string; message_id: string; part_id: string }
    }>
  | AgentRunEventBase<'steer_applied', {
      steer_applied: { message_id: string; part_id: string }
    }>
  | AgentRunEventBase<'request_usage', { request_usage: AgentRequestUsage }>
  | AgentRunEventBase<'usage', { usage: AgentUsage }>
  | AgentRunEventBase<'compaction', { compaction: AgentCompactionData }>
  | AgentRunEventBase<'retry', { retry: AgentRetryData }>
  | AgentRunEventBase<'progress', { progress: AgentProgressData }>
  | AgentRunEventBase<'context_usage', { context_usage: AgentContextUsageData }>
  | AgentRunEventBase<'error', { error: { code: string; message: string } }>

export interface AgentRunEventPage {
  items: AgentRunEvent[]
  next_after_sequence?: number
}

export function isAgentRunTerminal(status: AgentRunStatus) {
  return status === 'completed'
    || status === 'failed'
    || status === 'cancelled'
    || status === 'interrupted'
}

export function isAgentRunActive(status: AgentRunStatus) {
  return !isAgentRunTerminal(status)
}
