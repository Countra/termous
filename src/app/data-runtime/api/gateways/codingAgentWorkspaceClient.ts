import { TermousApiTransport } from '#shared/api'
import type { CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import { codingAgentEngineId } from '#common/coding-agent'
import type { CodingAgentWorkspaceScope } from '#common/coding-workspace'
import { decodeCodingAgentCreateResult, decodeCodingAgentDirectory, decodeCodingAgentOrganization, decodeCodingAgentProjectSummary, decodeCodingAgentWorkspace, decodeCodingAgentWorkspaceEvent, type CodingAgentCreateCommand, type CodingAgentDirectoryQuery, type CodingAgentOrganizationMutation, type CodingAgentProjectMutation, type CodingAgentProjectPlacement } from '#common/coding-workspace'

const root = '/api/v1/coding-agent/workspace'
const part = encodeURIComponent
export class CodingAgentWorkspaceClient extends TermousApiTransport implements CodingAgentWorkspaceGateway {
  state(signal?: AbortSignal) { return this.request(root, { signal }).then(decodeCodingAgentWorkspace) }
  saveProject(id: string, value: CodingAgentProjectMutation) { return this.request(id ? `${root}/projects/${part(id)}` : `${root}/projects`, { method: id ? 'PUT' : 'POST', body: value }).then(decodeCodingAgentWorkspace) }
  deleteProject(id: string, value: CodingAgentProjectMutation) { return this.request(`${root}/projects/${part(id)}`, { method: 'DELETE', body: value }).then(decodeCodingAgentWorkspace) }
  placeProject(id: string, value: CodingAgentProjectPlacement) { return this.request(`${root}/projects/${part(id)}/placement`, { method: 'PUT', body: value }).then(decodeCodingAgentWorkspace) }
  projectSummary(scope: CodingAgentWorkspaceScope, id: string, archived: boolean, signal?: AbortSignal) { const query = new URLSearchParams({ engine_id: codingAgentEngineId(scope), source_id: scope.source_id, archived: String(archived) }); return this.request(`${root}/projects/${part(id)}/summary?${query}`, { signal }).then(decodeCodingAgentProjectSummary) }
  directory(scope: CodingAgentWorkspaceScope, query: CodingAgentDirectoryQuery, signal?: AbortSignal) { const p = new URLSearchParams({ engine_id: codingAgentEngineId(scope), source_id: scope.source_id, generation: scope.generation }); for (const [k, v] of Object.entries(query)) if (v !== undefined) p.set(k, String(v)); return this.request(`${root}/directory?${p}`, { signal, timeoutMs: 40_000 }).then(value => decodeCodingAgentDirectory(value, scope)) }
  organize(scope: CodingAgentWorkspaceScope, id: string, value: CodingAgentOrganizationMutation) { const engine_id = codingAgentEngineId(scope); return this.request(`${root}/sessions/${part(id)}/organization?engine_id=${part(engine_id)}&source_id=${part(scope.source_id)}`, { method: 'PUT', body: value }).then(result => decodeCodingAgentOrganization(result, { engine_id, source_id: scope.source_id, session_id: id })) }
  create(action: 'start' | 'fork', id: string, value: CodingAgentCreateCommand) { return this.request(action === 'start' ? `${root}/sessions` : `${root}/sessions/${part(id)}/fork`, { method: 'POST', body: value, timeoutMs: 135_000 }).then(decodeCodingAgentCreateResult) }
  subscribe(event: Parameters<CodingAgentWorkspaceGateway['subscribe']>[0], error: (error: Error) => void) {
    let stopped = false, socket: WebSocket | undefined, timer: ReturnType<typeof setTimeout> | undefined, attempt = 0
    const connect = () => {
      if (stopped) return
      const current = new WebSocket(this.websocketUrl(`${root}/events`)); socket = current
      current.onmessage = message => { if (stopped || socket !== current) return; try { event(decodeCodingAgentWorkspaceEvent(JSON.parse(String(message.data)))); attempt = 0 } catch (e) { error(e instanceof Error ? e : new Error('CODING_WORKSPACE_CONTRACT_INVALID')); current.close() } }
      current.onclose = () => { if (!stopped && socket === current) timer = setTimeout(connect, Math.min(15_000, 500 * 2 ** attempt++)) }
      current.onerror = () => { if (!stopped && socket === current) error(new Error('Coding Agent workspace connection interrupted')) }
    }
    connect(); return () => { stopped = true; clearTimeout(timer); socket?.close() }
  }
}
