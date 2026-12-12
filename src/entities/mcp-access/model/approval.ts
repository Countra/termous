export type McpApprovalState =
  | 'pending'
  | 'dispatching'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'dispatch_conflict'

export type McpApprovalDecision = 'approve' | 'reject'
export type McpApprovalKind = 'command' | 'files' | 'remoteops' | 'forwarding' | 'mount' | 'snippet' | 'desktop' | 'desktop_workflow' | 'screen_analysis' | 'external_tool' | 'local_tool' | 'environment'

export interface McpApprovalRenameMapping {
  source_name: string
  target_name: string
}

export interface McpApprovalOperation {
  environment?: {
    id?: string
    kind: 'preset' | 'template'
    name: string
    source: 'user' | 'external' | 'builtin_agent'
    revision: number
    ssh_profile_ids: string[]
    profile_names: Record<string, string>
    add: string[]
    remove: string[]
    fields: string[]
    env_set: string[]
    env_unset: string[]
    names: string[]
    include_path_entries: boolean
  }
  workflow_windows?: { scope_id: string; scope_name?: string; title: string; application_id?: string; title_match?: string; mode: 'window_observe' | 'window_read' | 'window_write' | 'window_control' }[]
  local?: { session_id: string; tool: string; directory: string; shell?: string; executable?: string; command?: string;
    path?: string; create: boolean; before: string; after: string; before_bytes: number; after_bytes: number; remember_allowed: boolean;
    review?: import('#shared/file-review').FileReview; skill?: import('#common/contracts').SkillExecutionContext }
  external?: { source_id: string; source_name: string; tool: string; arguments: string }
  script_id?: string
  script_version?: number
  run_id?: string
  action: string
  domain?: string
  resource_id?: string
  resource_name?: string
  resource_kind?: 'images' | 'volumes' | 'networks' | 'rdp' | 'vnc' | 'host_desktop'
  host_source?: { kind: 'window' | 'screen' }
  target_resource_id?: string
  target_resource_name?: string
  image_tag?: string
  internal?: boolean
  signal?: string
  timeout_seconds?: number
  schedule?: string
  command?: string
  enabled?: boolean
  file_session_id?: string
  target_file_session_id?: string
  host_name?: string
  target_host_name?: string
  remote_paths: string[]
  remote_target?: string
  local_paths: string[]
  local_target?: string
  overwrite_policy?: 'rename' | 'skip' | 'overwrite'
  mode?: string
  lifecycle?: string
  bind_address?: string
  target_address?: string
  group_name?: string
  shell?: string
  description?: string
  tags?: string[]
  item_count?: number
  recursive?: boolean
  top_level_count?: number
  file_count?: number
  directory_count?: number
  symlink_count?: number
  total_bytes?: number
  rule_count?: number
  rename_mappings: McpApprovalRenameMapping[]
  non_atomic?: boolean
}

export interface McpApprovalTarget {
  execution_mode?: import('#common/contracts').CommandExecutionMode
  environment?: import('#common/contracts').CommandEnvironmentSummary
  id: string
  host_id: string
  host_name?: string
  endpoint?: string
  status: string
  phase?: string
  started_at: string
  connected_at?: string
  ended_at?: string
  host_key_confirmation_required: boolean
  owned_by_client: boolean
}

interface McpApprovalBase {
  id: string
  revision: number
  client_id: string
  client_name: string
  client_request_id: string
  session_ids: string[]
  targets: McpApprovalTarget[]
  state: McpApprovalState
  task_id?: string
  error_code?: string
  error_message?: string
  created_at: string
  updated_at: string
  expires_at: string
}

export interface McpCommandApproval extends McpApprovalBase {
  kind: 'command'
  command: string
  operation?: never
}

export interface McpFilesApproval extends McpApprovalBase {
  kind: 'files'
  command: string
  operation: McpApprovalOperation
}

export interface McpRemoteOpsApproval extends McpApprovalBase {
  kind: 'remoteops'
  command: string
  operation: McpApprovalOperation
}

export interface McpForwardingApproval extends McpApprovalBase {
  kind: 'forwarding'
  command: string
  operation: McpApprovalOperation
}

export interface McpSnippetApproval extends McpApprovalBase {
  kind: 'snippet'
  command: string
  operation: McpApprovalOperation
}

export type McpApproval =
  | (McpApprovalBase & { kind: 'environment'; agent_session_id?: string; command: string; operation: McpApprovalOperation })
  | (McpApprovalBase & { kind: 'local_tool'; command: string; operation: McpApprovalOperation })
  | (McpApprovalBase & { kind: 'external_tool'; command: string; operation: McpApprovalOperation })
  | (McpApprovalBase & { kind: 'screen_analysis'; command: string; operation: McpApprovalOperation })
  | (McpApprovalBase & { kind: 'desktop_workflow'; command: string; operation: McpApprovalOperation })
  | (McpApprovalBase & { kind: 'desktop'; command: string; operation: McpApprovalOperation })
  | McpCommandApproval
  | McpFilesApproval
  | McpRemoteOpsApproval
  | McpForwardingApproval
  | (McpApprovalBase & { kind: 'mount'; command: string; operation: McpApprovalOperation })
  | McpSnippetApproval

export interface McpApprovalSnapshot {
  instance_id: string
  revision: number
  items: McpApproval[]
}

export interface McpApprovalDecisionResult {
  approval: McpApproval
}

export interface McpApprovalEvent {
  type: 'mcp_approval_snapshot' | 'mcp_approval_update'
  snapshot: McpApprovalSnapshot
}
