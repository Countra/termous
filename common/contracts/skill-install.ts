export type SkillInstallClient = 'codex' | 'claude-code' | 'custom'
export type SkillInstallPolicy = 'skip' | 'replace' | 'safe'
export type SkillInstallError =
  | 'invalid_request' | 'invalid_directory' | 'unsafe_path' | 'bundle_unavailable'
  | 'permission_denied' | 'disk_full' | 'target_changed' | 'plan_expired'
  | 'busy' | 'io_error' | 'cleanup_failed' | 'recovery_failed'
  | 'unsupported_engine' | 'non_local_core'

export type InstalledSkillState = 'missing' | 'current' | 'update' | 'modified' | 'conflict' | 'newer' | 'retired' | 'retired_modified' | 'retained' | 'unavailable'

export interface InstalledSkill {
  name: string
  state: InstalledSkillState
  version?: string
}

export interface SkillInstallation {
  id: string
  client: SkillInstallClient
  base_directory: string
  target_directory: string
  available_version?: string
  installed_version?: string
  recorded_at?: string
  items: InstalledSkill[]
  error?: SkillInstallError
  recovery_path?: string
  removal_pending?: boolean
}

export interface SkillSessionTarget {
  session_id: string
  engine_id: string
  source_id: string
  generation: string
}

export type SkillInstallSelection = { session: SkillSessionTarget } | { installation_id: string }

export interface SkillInstallPlan {
  id: string
  client: SkillInstallClient
  base_directory: string
  target_directory: string
  skills: Array<{ name: string; exists: boolean }>
  installation?: SkillInstallation
}

export interface SkillInstallResult {
  target_directory: string
  items: Array<{
    name: string
    status: 'installed' | 'removed' | 'skipped' | 'failed'
    error?: SkillInstallError
    recovery_path?: string
  }>
}

export interface SkillInstallRemovalRequest {
  installation_id: string
  recorded_at: string
  mode: 'keep_files' | 'remove_files'
}

export interface SkillInstallRemovalResult extends SkillInstallResult {
  record_removed: boolean
}

export type SkillInstallResponse<T> = { ok: true; value: T } | { ok: false; error: SkillInstallError }

export interface SkillInstallBridge {
  selectDirectory: (client: SkillInstallClient) => Promise<SkillInstallResponse<SkillInstallPlan | null>>
  install: (request: { plan_id: string; policy: SkillInstallPolicy }) => Promise<SkillInstallResponse<SkillInstallResult>>
  management?: {
    inspectSession: (session: SkillSessionTarget) => Promise<SkillInstallResponse<SkillInstallation>>
    history: () => Promise<SkillInstallResponse<SkillInstallation[]>>
    prepare: (selection: SkillInstallSelection) => Promise<SkillInstallResponse<SkillInstallPlan>>
    remember: (planId: string) => Promise<SkillInstallResponse<SkillInstallation>>
    relocate: (id: string) => Promise<SkillInstallResponse<SkillInstallation | null>>
    remove?: (request: SkillInstallRemovalRequest) => Promise<SkillInstallResponse<SkillInstallRemovalResult>>
  }
}

export const skillInstallIPCChannels = {
  selectDirectory: 'skills-install:select-directory',
  install: 'skills-install:install',
  inspectSession: 'skills-install:inspect-session',
  history: 'skills-install:history',
  prepare: 'skills-install:prepare',
  remember: 'skills-install:remember',
  relocate: 'skills-install:relocate',
  remove: 'skills-install:remove',
} as const
