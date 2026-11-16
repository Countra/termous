export interface CodingAgentScope { source_id: string; generation: string }
export interface CodingAgentInstallation { id: string; kind: string; path: string; version: string; available: boolean; error?: string }
export interface CodingAgentConnection extends CodingAgentScope {
  state: string; installation_id?: string; version?: string; error?: string
  capabilities: Record<string, { implemented: boolean; available: boolean; reason?: string }>
}
export interface CodingAgentSession {
  execution_settings?: CodingAgentExecutionSettings
  failure?: CodingAgentFailure
  usage?: CodingAgentUsage
  id: string; tree_id?: string; title: string; preview: string; directory: string
  input_allowed?: boolean
  created_at: number; updated_at: number; status: string; loaded: boolean; model?: string; turn_id?: string
}
export interface CodingAgentItem {
  id: string; turn_id: string; kind: string; status?: string; phase?: string; text: string; title?: string; truncated?: boolean
  images?: number[]
  files?: { path: string; kind: string; diff: string }[]
}
export interface CodingAgentQuestion { id: string; title: string; description?: string; kind: string; required: boolean; is_secret: boolean; choices?: { value?: string; label: string; description?: string }[] }
export interface CodingAgentInteraction { id: string; session_id: string; turn_id?: string; kind: string; title: string; blocking: boolean; state: string; questions: CodingAgentQuestion[]; decisions: string[]; url?: string; supported: boolean }
export interface CodingAgentUsage { input_tokens: number | null; output_tokens: number | null; cached_input_tokens: number | null; total_tokens: number | null; context_window: number | null }
export interface CodingAgentFailure { turn_id: string; message: string; code?: string; http_status?: number; details?: string; will_retry: boolean }
export interface CodingAgentSnapshot { connection: CodingAgentConnection; sequence: number; sessions: CodingAgentSession[]; interactions: CodingAgentInteraction[]; closing: boolean }
export interface CodingAgentEvent extends CodingAgentScope {
  execution_settings?: CodingAgentExecutionSettings
  failure?: CodingAgentFailure
  sequence: number; type: string; session_id?: string; turn_id?: string; item?: CodingAgentItem; delta?: string; item_id?: string; status?: string
  session?: CodingAgentSession; interaction?: CodingAgentInteraction; interaction_id?: string; usage?: CodingAgentUsage; snapshot?: CodingAgentSnapshot; message?: string
}
export interface CodingAgentModel { id: string; name: string; efforts: string[]; default_effort: string; default: boolean }
export interface CodingAgentCatalogEntry { id: string; name: string; description: string; enabled: boolean; status?: string }
export interface CodingAgentOptions { model?: string; effort?: string; mode?: string; sandbox?: string; approval?: string }
// 原生设置仅用于展示；权限类别不包含完整原生策略，不能整体作为命令回传。
export interface CodingAgentExecutionSettings { model?: string; effort?: string; mode?: string; sandbox?: string; approval?: string }
export interface CodingAgentInput { text: string; resource_ids?: string[]; skill_ids?: string[] }
export interface CodingAgentCommand extends CodingAgentScope { operation_id: string; directory?: string; title?: string; turn_id?: string; input?: CodingAgentInput; options?: CodingAgentOptions; queue_id?: string; queue_ids?: string[]; confirmed?: boolean }
export type CodingAgentAction = 'start' | 'resume' | 'fork' | 'rename' | 'archive' | 'unarchive' | 'delete' | 'send' | 'steer' | 'interrupt' | 'settings' | 'queue-add' | 'queue-update' | 'queue-delete' | 'queue-reorder' | 'queue-start'
export interface CodingAgentOperation extends CodingAgentScope { id: string; action: string; session_id?: string; turn_id?: string; state: string; created_at: string; error?: string }
export interface CodingAgentResult { operation: CodingAgentOperation; session?: CodingAgentSession }
export interface CodingAgentSessionPage { items: CodingAgentSession[]; next_cursor?: string }
export interface CodingAgentHistoryPage { items: CodingAgentItem[]; next_cursor?: string; mode: string; truncated: boolean }
export interface CodingAgentQueuePage { items: { id: string; text: string; status: string; editable: boolean }[]; next_cursor?: string }
export interface CodingAgentSettings { installation_id: string; executable: string; recent_directories: string[] }
export interface CodingAgentResource { id: string; source_id: string; name: string; mime: string; size: number; state: string }
