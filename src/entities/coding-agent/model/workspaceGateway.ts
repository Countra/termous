import type { CodingAgentWorkspaceScope } from '#common/coding-workspace'
import type { CodingAgentCreateCommand, CodingAgentCreateResult, CodingAgentDirectoryPage, CodingAgentDirectoryQuery, CodingAgentOrganization, CodingAgentOrganizationMutation, CodingAgentProjectMutation, CodingAgentProjectPlacement, CodingAgentProjectSummary, CodingAgentWorkspaceEvent, CodingAgentWorkspaceState } from '#common/coding-workspace'

export interface CodingAgentWorkspaceGateway {
  state(signal?: AbortSignal): Promise<CodingAgentWorkspaceState>
  saveProject(id: string, value: CodingAgentProjectMutation): Promise<CodingAgentWorkspaceState>
  deleteProject(id: string, value: CodingAgentProjectMutation): Promise<CodingAgentWorkspaceState>
  placeProject(id: string, value: CodingAgentProjectPlacement): Promise<CodingAgentWorkspaceState>
  projectSummary(scope: CodingAgentWorkspaceScope, id: string, archived: boolean, signal?: AbortSignal): Promise<CodingAgentProjectSummary>
  directory(scope: CodingAgentWorkspaceScope, query: CodingAgentDirectoryQuery, signal?: AbortSignal): Promise<CodingAgentDirectoryPage>
  organize(scope: CodingAgentWorkspaceScope, id: string, value: CodingAgentOrganizationMutation): Promise<CodingAgentOrganization>
  create(action: 'start' | 'fork', id: string, value: CodingAgentCreateCommand): Promise<CodingAgentCreateResult>
  subscribe(event: (event: CodingAgentWorkspaceEvent) => void, error: (error: Error) => void): () => void
}
