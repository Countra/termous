import type { CodingAgentDiagnostic } from './diagnostic'

export interface CodingAgentScope { source_id: string; generation: string }
export interface CodingAgentInstallation { id: string; kind: string; path: string; version: string; available: boolean; error?: string; alias_ids?: string[] }
export interface CodingAgentConnection extends CodingAgentScope {
  engine_id?: string
  context_config?: CodingAgentContextConfig
  state: string; installation_id?: string; version?: string; error?: string
  diagnostic?: CodingAgentDiagnostic
  capabilities: Record<string, { implemented: boolean; available: boolean; reason?: string }>
}
export interface CodingAgentSession {
  subagent?: CodingAgentSubagent
  goal?: CodingAgentGoalState
  execution_settings?: CodingAgentExecutionSettings
  failure?: CodingAgentFailure
  usage?: CodingAgentUsage
  id: string; tree_id?: string; title: string; preview: string; directory: string
  archived?: boolean
  input_allowed?: boolean
  compacting?: boolean
  created_at: number; updated_at: number; status: string; loaded: boolean; model?: string; turn_id?: string
}
export interface CodingAgentQuestionDetail { text: string; state: string; answers?: string[] }
export interface CodingAgentFileDiff { path: string; diff: string; truncated: boolean }
export interface CodingAgentItem {
  delivery?: string
  async_questions?: { title: string; options?: string[] }[]
  subagent_activity?: CodingAgentSubagentActivity[]
  questions?: CodingAgentQuestionDetail[]
  started_at_ms?: number
  completed_at_ms?: number
  id: string; turn_id: string; kind: string; status?: string; phase?: string; text: string; title?: string; truncated?: boolean
  activity?: string; subject?: string
  attachments?: { kind: string; name: string; index?: number }[]
  images?: number[]
  files?: { path: string; kind: string; diff: string; diff_truncated?: boolean }[]
  files_omitted?: boolean
}
export interface CodingAgentQuestion { id: string; title: string; description?: string; kind: string; required: boolean; is_secret: boolean; choices?: { value?: string; label: string; description?: string }[] }
export interface CodingAgentInteraction { id: string; session_id: string; turn_id?: string; kind: string; title: string; blocking: boolean; state: string; questions: CodingAgentQuestion[]; decisions: string[]; url?: string; supported: boolean }
export interface CodingAgentUsage { last?: CodingAgentTokenBreakdown; reasoning_output_tokens?: number; cache_write_input_tokens?: number; turn_id?: string; received_at?: number; input_tokens: number | null; output_tokens: number | null; cached_input_tokens: number | null; total_tokens: number | null; context_window: number | null }
export interface CodingAgentFailure { turn_id: string; message: string; code?: string; http_status?: number; details?: string; will_retry: boolean }
export interface CodingAgentSnapshot { connection: CodingAgentConnection; sequence: number; sessions: CodingAgentSession[]; interactions: CodingAgentInteraction[]; closing: boolean }
export interface CodingAgentEvent extends CodingAgentScope {
  child?: boolean
  subagent_updates?: CodingAgentSubagent[]
  turn?: CodingAgentTurnSummary
  engine_id?: string
  reason?: string
  goal?: CodingAgentGoalState
  execution_settings?: CodingAgentExecutionSettings
  failure?: CodingAgentFailure
  sequence: number; type: string; session_id?: string; turn_id?: string; item?: CodingAgentItem; delta?: string; item_id?: string; status?: string
  session?: CodingAgentSession; interaction?: CodingAgentInteraction; interaction_id?: string; usage?: CodingAgentUsage; snapshot?: CodingAgentSnapshot; message?: string
}
export interface CodingAgentModel { id: string; name: string; efforts: string[]; default_effort: string; default: boolean; supports_persistent?: boolean }
export interface CodingAgentCatalogEntry { id: string; name: string; description: string; enabled: boolean; status?: string; path?: string }
export interface CodingAgentOptions { model?: string; effort?: string; mode?: string; sandbox?: string; approval?: string; permissions?: string; reviewer?: string }
// 原生设置仅用于展示；权限类别不包含完整原生策略，不能整体作为命令回传。
export interface CodingAgentExecutionSettings { access?: CodingAgentAccessSettings; model?: string; effort?: string; previous_effort?: string; settings_digest?: string; mode?: string; sandbox?: string; approval?: string }
export interface CodingAgentAttachedText { content: string; truncated: boolean }
export interface CodingAgentFileReference { path: string; kind: 'file' | 'directory'; text?: CodingAgentAttachedText }
export interface CodingAgentInput { text: string; resource_ids?: string[]; skill_ids?: string[]; file_refs?: CodingAgentFileReference[] }
export interface CodingAgentDocument { session_id: string; turn_id: string; item_id: string; kind: 'plan'; text: string; digest: string }
export interface CodingAgentPlanDecision { turn_id: string; item_id: string; digest: string; action: 'implement' | 'refine' }
export interface CodingAgentCommand extends CodingAgentScope { expected_settings_digest?: string; review?: CodingAgentPlanDecision; operation_id: string; directory?: string; title?: string; turn_id?: string; input?: CodingAgentInput; options?: CodingAgentOptions; goal?: CodingAgentGoalUpdate; queue_id?: string; queue_ids?: string[]; confirmed?: boolean }
export type CodingAgentAction = 'start' | 'resume' | 'fork' | 'rename' | 'archive' | 'unarchive' | 'delete' | 'send' | 'steer' | 'interrupt' | 'settings' | 'compact' | 'goal-set' | 'goal-clear' | 'queue-add' | 'queue-update' | 'queue-delete' | 'queue-reorder' | 'queue-start'
export interface CodingAgentOperation extends CodingAgentScope { id: string; action: string; session_id?: string; turn_id?: string; state: string; created_at: string; error?: string }
export interface CodingAgentResult { operation: CodingAgentOperation; session?: CodingAgentSession; goal?: CodingAgentGoalState }
export interface CodingAgentSessionPage { items: CodingAgentSession[]; next_cursor?: string }
export interface CodingAgentTurnSummary { id: string; status: string; duration_ms?: number; started_at?: number; completed_at?: number }
export interface CodingAgentHistoryPage { turns?: CodingAgentTurnSummary[]; items: CodingAgentItem[]; next_cursor?: string; mode: string; truncated: boolean; live_items?: CodingAgentItem[]; live_only?: boolean; sequence?: number }
export interface CodingAgentSubagentActivity { id: string; state: string }
export interface CodingAgentSubagent extends CodingAgentSubagentActivity {
  parent_id: string
  name?: string
  role?: string
  directory?: string
  model?: string
  effort?: string
  activity?: string
  turn_id?: string
  started_at?: number
  finished_at?: number
  ephemeral?: boolean
}
export interface CodingAgentSubagentPage {
  items: CodingAgentSubagent[]
  coverage: 'scoped' | 'observed'
  sequence: number
  next_cursor?: string
}
export interface CodingAgentQueuePage {
  items: { id: string; text: string; status: string; editable: boolean; image_cursor?: string; image_count?: number; attachments?: { kind: string; name: string }[] }[]
  next_cursor?: string
}
export interface CodingAgentSettings { show_reasoning_summaries?: boolean; installation_id: string; executable: string; recent_directories: string[]; codex?: CodingAgentCodexSettings }
export interface CodingAgentResource { id: string; source_id: string; name: string; mime: string; size: number; state: string }

// 目标事实由原生引擎保存；未知状态保留展示，不能推断为已完成或自动恢复。
export interface CodingAgentGoal { objective: string; status: string; token_budget: number | null; tokens_used: number; time_used_seconds: number; created_at: number; updated_at: number }
export interface CodingAgentGoalState { available: boolean; value: CodingAgentGoal | null; error?: string }
export interface CodingAgentGoalUpdate { objective?: string; status?: 'active' | 'paused'; token_budget?: number }

export interface CodingAgentContextConfig { window?: number; compact_limit?: number }
// 模式入口偏好与原生执行权限独立；缺省保留旧版可选择完全访问的行为。
export interface CodingAgentModeAvailability { full_access?: boolean }
export interface CodingAgentGoalSettings { token_budget?: number }
export interface CodingAgentCodexSettings { context: CodingAgentContextConfig; defaults: CodingAgentOptions; inherit_permissions?: boolean; mode_availability?: CodingAgentModeAvailability; goal?: CodingAgentGoalSettings }
export interface CodingAgentSettingsPatch { show_reasoning_summaries?: boolean; installation_id?: string; executable?: string; recent_directories?: string[]; codex?: Partial<CodingAgentCodexSettings> }
export interface CodingAgentAccessSettings { profile: string; sandbox: string; approval: string; reviewer: string; preset: string }
export interface CodingAgentTokenBreakdown { input_tokens: number | null; output_tokens: number | null; cached_input_tokens: number | null; total_tokens: number | null; reasoning_output_tokens: number | null; cache_write_input_tokens: number | null }
export interface CodingAgentApprovalPreset { id: string; available: boolean; reason?: string; options: CodingAgentOptions }
// 原生配置的只读投影，缺失表示未提供，不作为设置覆盖提交。
export interface CodingAgentNativePermissionDefaults { sandbox?: string; approval?: string; reviewer?: string }
export interface CodingAgentSettingsContext { native_permissions?: CodingAgentNativePermissionDefaults; approval_policies: string[]; reviewers: string[]; permissions: { id: string; description: string; allowed: boolean; options: CodingAgentOptions }[]; presets: CodingAgentApprovalPreset[]; context: CodingAgentContextConfig; compact_scope: string; warnings: string[] }
