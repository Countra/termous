import type { CodingAgentCommand, CodingAgentResult, CodingAgentScope, CodingAgentSession } from '#common/coding-agent'

export interface CodingAgentWorkspaceScope extends CodingAgentScope { engine_id?: string }

export interface CodingAgentProjectDirectory { id: string; path: string }
export interface CodingAgentProject { id: string; name: string; directories: CodingAgentProjectDirectory[]; pinned_at?: number; position?: number; revision: number; created_at: number; updated_at: number }
export interface CodingAgentProjectPlacement { operation_id: string; expected_revision: number; pinned?: boolean; before_project_id?: string }
export interface CodingAgentProjectSummary { sessions: number; active_sessions?: number }
export interface CodingAgentOrganization {
  engine_id: string; source_id: string; session_id: string; project_id?: string; pinned_at?: number
  origin?: 'termous'; origin_operation_id?: string; revision: number; archived?: boolean; deleted?: boolean; summary: CodingAgentSession
}
export interface CodingAgentDirectoryEntry { session: CodingAgentSession; organization?: CodingAgentOrganization; availability: 'available' | 'offline' | 'unavailable'; error?: string }
export interface CodingAgentDirectoryPage { items: CodingAgentDirectoryEntry[]; next_cursor?: string; revision: number }
export interface CodingAgentDirectoryQuery { view: 'pinned' | 'project' | 'other' | 'search' | 'local'; project_id?: string; search?: string; archived?: boolean; cursor?: string; limit?: number }
export interface CodingAgentWorkspaceState { revision: number; projects: CodingAgentProject[] }
export interface CodingAgentWorkspaceEvent { type: string; revision: number; engine_id?: string; source_id?: string; session_id?: string; project_id?: string }
export interface CodingAgentOrganizationMutation { operation_id: string; expected_revision: number; project_id?: string; pinned?: boolean }
export interface CodingAgentProjectMutation { operation_id: string; expected_revision: number; name: string; directories: CodingAgentProjectDirectory[] }
export interface CodingAgentCreateCommand extends CodingAgentCommand { engine_id?: string; project_id?: string }
export interface CodingAgentCreateResult extends CodingAgentResult { organization_pending?: boolean }
