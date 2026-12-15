import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { decodeCodingAgentCatalog, decodeCodingAgentHistory, decodeCodingAgentImage, decodeCodingAgentInstallations, decodeCodingAgentModels,
  decodeCodingAgentOperation, decodeCodingAgentPlanReview, decodeCodingAgentQueue, decodeCodingAgentResult, decodeCodingAgentSession,
  decodeCodingAgentSessions, decodeCodingAgentSettingsContext, type CodingAgentEvent, type CodingAgentItem, type CodingAgentScope } from '#common/coding-agent'
import { asRecord, type SharedProject } from '#common/coding-workbench'
import { mergeCodingAgentItems, type CodingAgentGateway } from '#entities/coding-agent'
import type { RemoteClient } from '#entities/remote-control'
import { TermousApiError } from '#shared/api'
import { remoteDraftFile, uploadRemoteFile } from '../remoteAttachment'
import { managementWorkspace } from './workspaceGateway'
import { watchManagedSession } from './sessionEvents'
import { commandRequest, managementCall, managementSnapshot } from './transport'

export function createManagementGateways(client: RemoteClient, grant: SharedProject | undefined, initial: ReturnType<typeof managementSnapshot>) {
  const call = managementCall(client, grant?.grant_id ?? '', grant?.engine_id ?? initial.snapshot.connection.engine_id ?? '')
  let current = initial.snapshot, preferences = initial.preferences
  const rules = new Map<string, { actions: Set<string>; approve: boolean; answer: boolean }>()
  let activeSession = '', activeItems: CodingAgentItem[] = []
  const operations = new Map<string, string>()
  const remember = (id: string, session: string) => {
    operations.set(id, session)
    if (operations.size > 512) operations.delete(operations.keys().next().value!)
  }
  const scopeRequest = (scope: CodingAgentScope, sessionId?: string) => ({ ...(sessionId ? { grantId: '' } : {}), generation: scope.generation, sessionId, management: { sourceId: scope.source_id } })
  const listeners = new Set<(event: CodingAgentEvent) => void>(), errors = new Set<(error: Error) => void>()
  const emit = (event: CodingAgentEvent) => listeners.forEach(fn => fn(event))
  async function snapshot(signal?: AbortSignal) {
    const envelope = managementSnapshot(await call(Action.SNAPSHOT, {}, signal))
    if (envelope.full !== initial.full || grant && !envelope.grants.some(g => g.grant_id === grant.grant_id && g.execute === grant.execute && g.approve === grant.approve)) throw new Error('coding_access_denied')
    if (envelope.snapshot.connection.generation === current.connection.generation && envelope.snapshot.sequence < current.sequence) return current
    preferences = envelope.preferences
    current = envelope.snapshot
    return current
  }
  const operation = async (scope: CodingAgentScope, id: string) => {
    const result = decodeCodingAgentOperation(await call(Action.OPERATION, { ...scopeRequest(scope, operations.get(id)), grantId: '', operationId: id }))
    // 删除必须核对主机返回的原始操作身份。
    return result.action === 'delete' ? result : { ...result, id }
  }
  const api: CodingAgentGateway = {
    snapshot,
    discover: (_, signal) => call(Action.DISCOVER, {}, signal).then(decodeCodingAgentInstallations),
    async connect() { await call(Action.CONNECT, { operationId: crypto.randomUUID() }); return snapshot() },
    async disconnect(scope) { await call(Action.DISCONNECT, { ...scopeRequest(scope), operationId: crypto.randomUUID(), management: { sourceId: scope.source_id, confirmed: true } }) },
    subscribe(event, onError) {
      listeners.add(event); errors.add(onError)
      return () => { listeners.delete(event); errors.delete(onError) }
    },
    watchSession(scope, sessionId) {
      activeSession = sessionId; activeItems = []
      const stop = watchManagedSession(call, scope, sessionId, snapshot, event => {
        if (event.item) activeItems = mergeCodingAgentItems(activeItems, [event.item]).items
        if (event.type === 'turn' && event.status !== 'inProgress') activeItems = activeItems.filter(item => item.turn_id !== event.turn_id)
        emit(event)
      }, events => { activeItems = mergeCodingAgentItems([], events.flatMap(e => e.item ? [e.item] : [])).items }, error => errors.forEach(fn => fn(error)))
      return () => { stop(); activeSession = ''; activeItems = [] }
    },
    sessions: (scope, query, signal) => call(Action.SESSIONS, { ...scopeRequest(scope), cursor: query.cursor,
      management: { sourceId: scope.source_id, archived: query.archived, search: query.search, directory: query.directory } }, signal).then(decodeCodingAgentSessions),
    async session(scope, id, signal) {
      const row = asRecord(await call(Action.SESSION, scopeRequest(scope, id), signal))
      const value = decodeCodingAgentSession(row)
      if (value.id !== id || !Array.isArray(row.remote_actions) || row.remote_actions.some(a => typeof a !== 'string')) throw new Error('coding_session_invalid')
      if (rules.size > 512) rules.delete(rules.keys().next().value!)
      rules.set(id, { actions: new Set(row.remote_actions), approve: row.can_approve === true, answer: row.can_answer === true })
      return value
    },
    async history(scope, sessionId, cursor, signal) {
      const page = decodeCodingAgentHistory(await call(Action.HISTORY, { ...scopeRequest(scope, sessionId), cursor }, signal))
      if (cursor || activeSession !== sessionId || !activeItems.length) return page
      const completed = new Set(page.turns?.filter(turn => turn.status !== 'inProgress').map(turn => turn.id))
      return { ...page, items: mergeCodingAgentItems(page.items, activeItems.filter(item => !completed.has(item.turn_id))).items }
    },
    image: (scope, sessionId, turnId, itemId, imageIndex, signal) => call(Action.IMAGE, { ...scopeRequest(scope, sessionId), turnId, itemId, imageIndex }, signal).then(decodeCodingAgentImage),
    latestPlan: async (scope, id, signal) => decodeCodingAgentPlanReview({ plan: await call(Action.PLAN, scopeRequest(scope, id), signal) }),
    models: (scope, signal, id) => call(Action.MODELS, scopeRequest(scope, id), signal).then(decodeCodingAgentModels),
    catalog: (scope, kind, value, signal, id) => call(Action.CATALOG, { ...scopeRequest(scope, id ?? (kind === 'mcp' ? value : undefined)),
      management: { sourceId: scope.source_id, catalogKind: kind, directory: kind === 'skills' ? value : undefined } }, signal).then(decodeCodingAgentCatalog),
    queue: (scope, id, cursor, signal) => call(Action.QUEUE, { ...scopeRequest(scope, id), cursor }, signal).then(decodeCodingAgentQueue),
    queueImage: (scope, id, itemId, cursor, signal) => call(Action.QUEUE_IMAGE, { ...scopeRequest(scope, id), itemId, cursor }, signal).then(decodeCodingAgentImage),
    async command(action, id, body) {
      if (rules.has(id) && !rules.get(id)!.actions.has(action)) throw new TermousApiError('coding_access_denied', 'coding_access_denied', 403)
      remember(body.operation_id, id)
      const request = commandRequest(id, body)
      const wire = body.review ? body.review.action === 'implement' ? Action.IMPLEMENT : Action.REFINE : Action.COMMAND
      const result = decodeCodingAgentResult(await call(wire, { ...request, grantId: '', management: { ...request.management, command: action } }))
      if (action === 'delete') return result
      return { ...result, operation: { ...result.operation, id: body.operation_id } }
    },
    async answer(scope, itemId, decision, fields, sessionId, turnId) {
      if (!sessionId) throw new Error('coding_session_invalid')
      const id = crypto.randomUUID()
      remember(id, sessionId)
      try {
        const result = asRecord(await call(Action.ANSWER, { ...scopeRequest(scope, sessionId), itemId, turnId, decision, operationId: id,
          answers: Object.fromEntries(Object.entries(fields).map(([key, values]) => [key, { values }])) }))
        if (result.state !== 'completed') throw new Error('coding_state_changed')
      } catch (error) {
        if (error instanceof TermousApiError) throw error
        const receipt = await operation(scope, id).catch(() => undefined)
        if (receipt?.state !== 'completed' || receipt.action !== 'answer') throw error
      }
    },
    operation,
    settingsContext: (scope, directory, signal) => call(Action.SETTINGS_CONTEXT, { ...scopeRequest(scope), management: { sourceId: scope.source_id, directory } }, signal).then(decodeCodingAgentSettingsContext),
    async settings() { return { revision: 0, value: { installation_id: '', executable: '', recent_directories: initial.grants.map(g => g.directory).filter(Boolean),
      show_reasoning_summaries: preferences.reasoning, codex: { defaults: {}, context: {}, mode_availability: { full_access: preferences.fullAccess } } } } },
    async saveSettings() { throw new Error('coding_settings_host_only') },
    async discardUpload(scope, id, sessionId) { await call(Action.ATTACHMENT_DROP, { ...scopeRequest(scope, sessionId), operationId: id }) },
    async upload(scope, file, sessionId, signal) {
      if (!sessionId) throw new Error('coding_session_invalid')
      const draft = remoteDraftFile(file)
      const binding = { client, sessionId, grantId: '', generation: scope.generation, management: {} }
      try {
        const id = await uploadRemoteFile(binding, draft, signal)
        signal?.throwIfAborted()
        return { id, source_id: scope.source_id, name: file.name, mime: file.type || 'text/plain', size: file.size, state: 'ready' }
      } catch (error) {
        if (draft.digest) {
          // 连接已关闭时临时附件由主机按有效期回收，保留原始上传错误。
          try { await call(Action.ATTACHMENT_DROP, { ...scopeRequest(scope, sessionId), operationId: draft.id }) }
          catch { /* 主机关闭连接时也会清理该连接的附件。 */ }
        }
        throw error
      }
    }
  }
  return {
    api, workspaceApi: managementWorkspace(call, () => current.connection), call, rules,
    synchronize(value: typeof current, prefs: typeof preferences) {
      preferences = prefs
      if (value.sequence < current.sequence && value.connection.generation === current.connection.generation) return
      const changed = current.sequence !== value.sequence || current.connection.state !== value.connection.state || current.connection.generation !== value.connection.generation
      current = value
      if (changed) emit({ ...value.connection, type: 'snapshot', sequence: value.sequence, snapshot: value })
    }
  }
}
