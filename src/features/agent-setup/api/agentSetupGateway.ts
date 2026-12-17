import type {
  AgentMcpPolicy,
  AgentModel,
  AgentModelCreateInput,
  AgentModelCreateResult,
  AgentModelListQuery,
  AgentModelPage,
  AgentModelProvider,
  AgentModelProviderInput,
  AgentModelProviderPage,
  AgentModelProviderUpdateInput,
  AgentModelTestResult,
  AgentModelUpdateInput,
  AgentProviderTestResult,
  AgentReadiness,
  AgentReasoningLevel,
  AgentSettings,
} from '#entities/agent'

export interface AgentSetupGateway {
  // 配置或模型目录失效时通知订阅方回读；解除订阅后不再交付通知。
  subscribeChanges(listener: () => void): () => void
  settings(signal?: AbortSignal): Promise<AgentSettings>
  updateSettings(input: {
    execution_budget?: import('#common/contracts').ExecutionBudget
    default_model_id: string
    default_reasoning_level: AgentReasoningLevel
    global_context_window_tokens: number
    global_max_output_tokens: number
    context_compaction_threshold_percent: number
    max_concurrent_runs: number
    connect_ssh_profile_on_bind: boolean
    show_turn_token_usage: boolean
    expected_revision: number
  }, signal?: AbortSignal): Promise<AgentSettings>
  readiness(signal?: AbortSignal): Promise<AgentReadiness>
  setup(signal?: AbortSignal): Promise<AgentReadiness>
  updateMcpPolicy(input: {
    host_desktop?: { read: boolean; capture: boolean; control: boolean; elements?: boolean; secure_capture?: boolean; secure_control?: boolean }
    mounts?: AgentMcpPolicy['mounts']
    environments?: AgentMcpPolicy['environments']
    approval_bypass: boolean
    sync_scopes: boolean
    expected_revision: number
  }, signal?: AbortSignal): Promise<AgentMcpPolicy>
  modelProviders(cursor?: string, signal?: AbortSignal): Promise<AgentModelProviderPage>
  createModelProvider(input: AgentModelProviderInput, signal?: AbortSignal): Promise<AgentModelProvider>
  updateModelProvider(id: string, input: AgentModelProviderUpdateInput, signal?: AbortSignal): Promise<AgentModelProvider>
  deleteModelProvider(id: string, expectedRevision: number, signal?: AbortSignal): Promise<void>
  testModelProvider(id: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentProviderTestResult>
  refreshProviderModels(id: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentModelProvider>
  models(query?: AgentModelListQuery, cursor?: string, signal?: AbortSignal): Promise<AgentModelPage>
  model(id: string, signal?: AbortSignal): Promise<AgentModel>
  createModel(providerId: string, input: AgentModelCreateInput, signal?: AbortSignal): Promise<AgentModelCreateResult>
  updateModel(id: string, input: AgentModelUpdateInput, signal?: AbortSignal): Promise<AgentModel>
  removeModel(id: string, expectedRevision: number, signal?: AbortSignal): Promise<void>
  restoreModel(id: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentModel>
  testModel(id: string, expectedRevision: number, signal?: AbortSignal): Promise<AgentModelTestResult>
}
