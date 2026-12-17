import { TermousApiError, TermousApiTransport } from '#shared/api'
import type { CodingAgentGateway, CodexMcpChange } from '#entities/coding-agent'
import { decodeCodingAgentFileDiff, decodeCodingAgentIntegration, decodeCodingAgentSubagents, decodeCodexMcpTargets, decodeCodexMcpConfiguration, decodeCodexMcpReceipt, type CodexMcpAction, type CodexMcpSelection } from '#common/coding-agent'
import { decodeCodingAgentPlanReview, decodeCodingAgentSettingsContext, decodeCodingAgentImage, decodeCodingAgentOperation, decodeCodingAgentQueue, decodeCodingAgentModels, decodeCodingAgentSettings, decodeCodingAgentResult, decodeCodingAgentCatalog, decodeCodingAgentInstallations, decodeCodingAgentResource, decodeCodingAgentEvent, decodeCodingAgentHistory, decodeCodingAgentSession, decodeCodingAgentSessions, decodeCodingAgentSnapshot, type CodingAgentAction, type CodingAgentCatalogEntry, type CodingAgentCommand, type CodingAgentInstallation, type CodingAgentModel, type CodingAgentOperation, type CodingAgentQueuePage, type CodingAgentResource, type CodingAgentResult, type CodingAgentScope, type CodingAgentSettings, type CodingAgentSettingsPatch } from '#common/coding-agent'

const root = '/api/v1/coding-agent'
const part = encodeURIComponent
// 调用方可持有完整连接或操作对象；请求只投影合同声明的归属字段。
function requestScope(scope: CodingAgentScope): CodingAgentScope { return { source_id: scope.source_id, generation: scope.generation } }
function params(scope: CodingAgentScope, extra: Record<string, unknown> = {}) { const p = new URLSearchParams({ ...requestScope(scope) }); for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') p.set(k, String(v)); return p.toString() }
export class CodingAgentClient extends TermousApiTransport implements CodingAgentGateway {
  private readonly mcpListeners = new Set<(change: CodexMcpChange) => void>()

  snapshot(signal?: AbortSignal) { return this.request(root, { signal }).then(decodeCodingAgentSnapshot) }
  discover(executable: string, signal?: AbortSignal) { return this.request<CodingAgentInstallation[]>(`${root}/discover`, { method: 'POST', body: { executable }, timeoutMs: 30_000, signal }).then(decodeCodingAgentInstallations) }
  connect(installationId: string, executable: string) { return this.request(`${root}/connect`, { method: 'POST', body: { installation_id: installationId, executable }, timeoutMs: 40_000 }).then(decodeCodingAgentSnapshot) }
  disconnect(scope: CodingAgentScope) { return this.request<void>(`${root}/disconnect`, { method: 'POST', body: { ...requestScope(scope), confirmed: true }, timeoutMs: 20_000 }) }
  sessions(scope: CodingAgentScope, query: { cursor?: string; search?: string; archived?: boolean; directory?: string }, signal?: AbortSignal) { return this.request(`${root}/sessions?${params(scope, query)}`, { signal, timeoutMs: 30_000 }).then(decodeCodingAgentSessions) }
  session(scope: CodingAgentScope, id: string, signal?: AbortSignal) { return this.request(`${root}/sessions/${part(id)}?${params(scope)}`, { signal }).then(decodeCodingAgentSession) }
  integration(scope: CodingAgentScope, id: string, kind: 'mcp' | 'skills', reload: boolean, signal?: AbortSignal) {
    return this.request(`${root}/sessions/${part(id)}/integrations/${kind}?${params(scope, { reload: reload || undefined })}`, { signal, timeoutMs: kind === 'mcp' ? 3000 : 6500 }).then(decodeCodingAgentIntegration)
  }
  mcpTargets(signal?: AbortSignal) {
    return this.request(`${root}/mcp/targets`, { signal, timeoutMs: 25_000 }).then(decodeCodexMcpTargets)
  }
  mcpConfiguration(target: CodexMcpSelection, signal?: AbortSignal, serverName?: string) {
    const query = new URLSearchParams({ engine_id: target.engine_id })
    if ('installation_id' in target) query.set('installation_id', target.installation_id)
    else {
      query.set('session_id', target.session_id)
      query.set('source_id', target.source_id)
      query.set('generation', target.generation)
      if (serverName) query.set('server_name', serverName)
    }
    return this.request(`${root}/mcp/configuration?${query}`, { signal, timeoutMs: 36_000 }).then(decodeCodexMcpConfiguration)
  }
  async mcpAction(action: CodexMcpAction) {
    const result = await this.request(`${root}/mcp/actions`, {
      method: 'POST', body: action, timeoutMs: 50_000,
    }).then(decodeCodexMcpReceipt)
    const sourceId = result.source_id ?? ('source_id' in action ? action.source_id : '')
    if (sourceId) {
      const change = { sourceId, name: action.name, clientId: action.action === 'update_permissions' ? action.client_id : undefined }
      this.mcpListeners.forEach(listener => listener(change))
    }
    return result
  }
  subscribeMcpChanges(listener: (change: CodexMcpChange) => void) {
    this.mcpListeners.add(listener)
    return () => { this.mcpListeners.delete(listener) }
  }
  subagents(scope: CodingAgentScope, id: string, cursor?: string, signal?: AbortSignal) {
    return this.request(`${root}/sessions/${part(id)}/subagents?${params(scope, { cursor })}`, { signal }).then(decodeCodingAgentSubagents)
  }
  history(scope: CodingAgentScope, id: string, cursor?: string, signal?: AbortSignal) { return this.request(`${root}/sessions/${part(id)}/history?${params(scope, { cursor })}`, { signal, timeoutMs: 40_000 }).then(decodeCodingAgentHistory) }
  image(scope: CodingAgentScope, session: string, turn: string, item: string, index: number, signal?: AbortSignal) { return this.request<{ mime: string; data: string }>(`${root}/sessions/${part(session)}/items/${part(item)}/images/${index}?${params(scope, { turn_id: turn })}`, { signal }).then(decodeCodingAgentImage) }
  fileDiff(scope: CodingAgentScope, session: string, turn: string, item: string, index: number, signal?: AbortSignal) {
    return this.request(`${root}/sessions/${part(session)}/items/${part(item)}/diffs/${index}?${params(scope, { turn_id: turn })}`, { signal }).then(decodeCodingAgentFileDiff)
  }
  latestPlan(scope: CodingAgentScope, id: string, signal?: AbortSignal) { return this.request(`${root}/sessions/${part(id)}/plan-review?${params(scope)}`, { signal }).then(decodeCodingAgentPlanReview) }
  models(scope: CodingAgentScope, signal?: AbortSignal, sessionId?: string) { return this.request<CodingAgentModel[]>(`${root}/models?${params(scope, { session_id: sessionId })}`, { signal }).then(decodeCodingAgentModels) }
  catalog(scope: CodingAgentScope, kind: 'skills' | 'mcp', value: string, signal?: AbortSignal) { return this.request<CodingAgentCatalogEntry[]>(`${root}/catalog/${kind}?${params(scope, { scope: value })}`, { signal, timeoutMs: 30_000 }).then(decodeCodingAgentCatalog) }
  queue(scope: CodingAgentScope, id: string, cursor?: string, signal?: AbortSignal) { return this.request<CodingAgentQueuePage>(`${root}/sessions/${part(id)}/queue?${params(scope, { cursor })}`, { signal }).then(decodeCodingAgentQueue) }
  queueImage(scope: CodingAgentScope, session: string, item: string, cursor: string, signal?: AbortSignal) {
    return this.request(`${root}/sessions/${part(session)}/queue/${part(item)}/image?${params(scope, { cursor })}`, { signal }).then(decodeCodingAgentImage)
  }
  command(action: CodingAgentAction, id: string, command: CodingAgentCommand) { return this.request<CodingAgentResult>(action === 'start' ? `${root}/sessions` : `${root}/sessions/${part(id)}/actions/${action}`, { method: 'POST', body: command, timeoutMs: 125_000 }).then(decodeCodingAgentResult) }
  async answer(scope: CodingAgentScope, id: string, decision: string, answers: Record<string, string[]>) {
    const operationId = crypto.randomUUID()
    try {
      await this.request<void>(`${root}/interactions/${part(id)}`, { method: 'POST', body: { ...requestScope(scope), operation_id: operationId, decision, answers } })
    } catch (error) {
      if (error instanceof TermousApiError && error.status >= 400 && error.status < 500 && error.code !== 'CODING_AGENT_UNCERTAIN') throw error
      const receipt = await this.operation(scope, operationId).catch(() => undefined)
      if (receipt?.state !== 'completed' || receipt.action !== 'answer') throw error
    }
  }
  operation(scope: CodingAgentScope, id: string) { return this.request<CodingAgentOperation>(`${root}/operations/${part(id)}?${params(scope)}`).then(decodeCodingAgentOperation) }
  settingsContext(scope: CodingAgentScope, directory: string, signal?: AbortSignal) { return this.request(`${root}/settings-context?${params(scope, { directory })}`, { signal }).then(decodeCodingAgentSettingsContext) }
  settings() { return this.request<{ revision: number; value: CodingAgentSettings }>('/api/v1/settings/coding_agent').then(decodeCodingAgentSettings) }
  saveSettings(revision: number, settings: CodingAgentSettingsPatch) { return this.request<{ revision: number; value: CodingAgentSettings }>('/api/v1/settings/coding_agent', { method: 'PATCH', body: { expected_revision: revision, patch: settings } }).then(decodeCodingAgentSettings) }
  async upload(scope: CodingAgentScope, file: File) {
    if (file.size > 10 * 1024 * 1024) throw new Error('Image exceeds 10 MiB')
    const bytes = new Uint8Array(await file.arrayBuffer()); let binary = ''
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return this.request<CodingAgentResource>(`${root}/resources`, { method: 'POST', body: { ...requestScope(scope), name: file.name, data: btoa(binary) }, timeoutMs: 30_000 }).then(decodeCodingAgentResource)
  }
  subscribe(onEvent: Parameters<CodingAgentGateway['subscribe']>[0], onError: (error: Error) => void) {
    let stopped = false, socket: WebSocket | undefined, timer: ReturnType<typeof setTimeout> | undefined, attempt = 0
    const connect = () => {
      if (stopped) return
      const current = new WebSocket(this.websocketUrl(`${root}/events`)); socket = current
      current.onmessage = (message) => { if (stopped || socket !== current) return; try { onEvent(decodeCodingAgentEvent(JSON.parse(String(message.data)))); attempt = 0 } catch (error) { onError(error instanceof Error ? error : new Error('Invalid event')); current.close() } }
      current.onclose = () => { if (!stopped && socket === current) timer = setTimeout(connect, Math.min(15_000, 500 * 2 ** attempt++)) }
      current.onerror = () => { if (!stopped && socket === current) onError(new Error('Coding Agent connection interrupted')) }
    }
    connect()
    return () => { stopped = true; clearTimeout(timer); socket?.close() }
  }
}
