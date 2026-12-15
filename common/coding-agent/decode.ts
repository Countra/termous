import type { CodingAgentEvent, CodingAgentSnapshot, CodingAgentSession, CodingAgentHistoryPage, CodingAgentSessionPage, CodingAgentModel, CodingAgentCatalogEntry, CodingAgentQueuePage, CodingAgentResult, CodingAgentOperation, CodingAgentInstallation, CodingAgentResource, CodingAgentSettings, CodingAgentSettingsContext } from './types'

import { codingAgentEngineId, validCodingAgentEngineId } from './identity.ts'
import { decodeCodingAgentDiagnostic } from './diagnostic.ts'
import type { CodingAgentFileDiff, CodingAgentSubagentPage } from './types'

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  return value as Record<string, unknown>
}
function text(value: unknown, max = 262144): asserts value is string { if (typeof value !== 'string' || value.length > max) throw new Error('CODING_AGENT_CONTRACT_INVALID') }
function array(value: unknown): asserts value is unknown[] { if (!Array.isArray(value) || value.length > 10000) throw new Error('CODING_AGENT_CONTRACT_INVALID') }
function boolean(value: unknown) { if (typeof value !== 'boolean') throw new Error('CODING_AGENT_CONTRACT_INVALID') }
function integer(value: unknown) { if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error('CODING_AGENT_CONTRACT_INVALID') }
function optionalTexts(r: Record<string, unknown>, keys: string[]) { for (const key of keys) if (r[key] !== undefined) text(r[key]) }
function usage(value: unknown) {
  const r = record(value)
  for (const key of ['input_tokens', 'output_tokens', 'cached_input_tokens', 'total_tokens', 'context_window']) if (r[key] !== null) integer(r[key])
  for (const key of ['reasoning_output_tokens', 'cache_write_input_tokens', 'received_at']) if (r[key] !== undefined) integer(r[key])
  optionalTexts(r, ['turn_id'])
  if (r.last !== undefined) { const last = record(r.last); for (const key of ['input_tokens', 'output_tokens', 'cached_input_tokens', 'total_tokens', 'reasoning_output_tokens', 'cache_write_input_tokens']) if (last[key] !== null) integer(last[key]) }
}
function failure(value: unknown) {
  const r = record(value)
  text(r.turn_id, 256); text(r.message, 2048); boolean(r.will_retry)
  if (r.code !== undefined) text(r.code, 80)
  if (r.details !== undefined) text(r.details, 2048)
  if (r.http_status !== undefined) {
    integer(r.http_status)
    if (Number(r.http_status) < 100 || Number(r.http_status) > 599) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  }
}
function session(value: unknown) {
  const r = record(value)
  if (r.subagent !== undefined) subagent(r.subagent)
  if (r.goal !== undefined) goal(r.goal)
  if (r.execution_settings !== undefined) executionSettings(r.execution_settings)
  if (r.usage !== undefined) usage(r.usage)
  if (r.failure !== undefined) failure(r.failure)
  text(r.id, 256); text(r.title); text(r.preview); text(r.directory)
  if (r.archived !== undefined) boolean(r.archived)
  if (r.input_allowed !== undefined) boolean(r.input_allowed)
  if (r.compacting !== undefined) boolean(r.compacting)
  text(r.status); integer(r.created_at); integer(r.updated_at)
  optionalTexts(r, ['tree_id', 'model', 'turn_id'])
  boolean(r.loaded)
}
function goal(value: unknown) {
  const r = record(value)
  boolean(r.available); optionalTexts(r, ['error'])
  if (r.value === null) return
  const g = record(r.value)
  text(g.objective, 8000); text(g.status, 64)
  if (!g.objective.trim() || [...g.objective].length > 4000 || !g.status) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  for (const key of ['tokens_used', 'time_used_seconds', 'created_at', 'updated_at']) integer(g[key])
  if (g.token_budget !== null) { integer(g.token_budget); if (Number(g.token_budget) <= 0) throw new Error('CODING_AGENT_CONTRACT_INVALID') }
}
function executionSettings(value: unknown) {
  const settings = record(value)
  if (settings.access !== undefined) { const access = record(settings.access); for (const key of ['profile', 'sandbox', 'approval', 'reviewer', 'preset']) text(access[key], 256) }
  for (const key of ['model', 'effort', 'previous_effort', 'settings_digest', 'mode', 'sandbox', 'approval']) if (settings[key] !== undefined) text(settings[key], 256)
}
function turnSummary(value: unknown) {
  const r = record(value)
  text(r.id, 256); text(r.status, 128)
  if (r.duration_ms !== undefined) integer(r.duration_ms)
  if (r.started_at !== undefined) integer(r.started_at)
  if (r.completed_at !== undefined) integer(r.completed_at)
  return r
}
function item(value: unknown) {
  const r = record(value)
  text(r.id, 256); text(r.turn_id, 256); text(r.kind, 128); text(r.text)
  optionalTexts(r, ['status', 'phase', 'title', 'activity', 'subject'])
  if (r.subagent_activity !== undefined) {
    array(r.subagent_activity)
    for (const value of r.subagent_activity) subagentActivity(value)
  }
  if (r.started_at_ms !== undefined) integer(r.started_at_ms)
  if (r.completed_at_ms !== undefined) integer(r.completed_at_ms)
  if (r.attachments !== undefined) {
    array(r.attachments)
    for (const value of r.attachments) {
      const attachment = record(value)
      text(attachment.kind, 64); text(attachment.name, 2048)
      if (attachment.index !== undefined) integer(attachment.index)
    }
  }
  if (r.delivery !== undefined) text(r.delivery, 32)
  if (r.async_questions !== undefined) {
    array(r.async_questions)
    if (r.async_questions.length > 16) throw new Error('CODING_AGENT_CONTRACT_INVALID')
    const encoder = new TextEncoder()
    let remaining = 16 * 1024
    function part(value: unknown, max: number) {
      text(value, max)
      const size = encoder.encode(value).length
      if (size > max || size > remaining) throw new Error('CODING_AGENT_CONTRACT_INVALID')
      remaining -= size
    }
    for (const value of r.async_questions) {
      const question = record(value)
      part(question.title, 2048)
      if (question.options !== undefined) {
        array(question.options)
        if (question.options.length > 16) throw new Error('CODING_AGENT_CONTRACT_INVALID')
        question.options.forEach(option => part(option, 512))
      }
    }
  }
  if (r.kind === 'userQuestion' || r.questions !== undefined) {
    array(r.questions)
    if (r.questions.length < 1 || r.questions.length > 8) throw new Error('CODING_AGENT_CONTRACT_INVALID')
    for (const value of r.questions) {
      const q = record(value)
      text(q.text, 1027); text(q.state, 32)
      if (q.answers !== undefined) {
        array(q.answers)
        if (q.state !== 'answered' || q.answers.length > 2) throw new Error('CODING_AGENT_CONTRACT_INVALID')
        q.answers.forEach(answer => text(answer, 515))
      }
    }
  }
  if (r.truncated !== undefined) boolean(r.truncated)
  if (r.images !== undefined) { array(r.images); r.images.forEach(integer) }
  if (r.files !== undefined) {
    array(r.files)
    for (const file of r.files) {
      const f = record(file)
      text(f.path); text(f.diff); text(f.kind)
      if (f.diff_truncated !== undefined) boolean(f.diff_truncated)
    }
  }
  if (r.files_omitted !== undefined) boolean(r.files_omitted)
}
function interaction(value: unknown) { const r = record(value); text(r.id); text(r.session_id); text(r.kind); text(r.title); text(r.state); array(r.questions); array(r.decisions); r.decisions.forEach((v) => text(v)); optionalTexts(r, ['turn_id', 'url']); if (typeof r.supported !== 'boolean' || typeof r.blocking !== 'boolean') throw new Error('CODING_AGENT_CONTRACT_INVALID'); for (const q of r.questions) { const question = record(q); text(question.id); text(question.title); text(question.kind); boolean(question.required); boolean(question.is_secret); optionalTexts(question, ['description']); if (question.choices !== undefined) { array(question.choices); for (const c of question.choices) { const choice = record(c); text(choice.label); optionalTexts(choice, ['value', 'description']) } } } }
export function decodeCodingAgentSnapshot(value: unknown): CodingAgentSnapshot {
  const r = record(value), c = record(r.connection)
  text(c.state); text(c.source_id); text(c.generation); record(c.capabilities)
  if (c.engine_id !== undefined && !validCodingAgentEngineId(c.engine_id)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  for (const value of Object.values(record(c.capabilities))) { const capability = record(value); boolean(capability.implemented); boolean(capability.available); optionalTexts(capability, ['reason']) }
  optionalTexts(c, ['installation_id', 'version', 'error'])
  if (c.diagnostic !== undefined && !decodeCodingAgentDiagnostic(c.diagnostic)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  if (c.context_config !== undefined) contextConfig(c.context_config)
  array(r.sessions); r.sessions.forEach(session); array(r.interactions); r.interactions.forEach(interaction)
  if (!Number.isSafeInteger(r.sequence) || Number(r.sequence) < 0 || typeof r.closing !== 'boolean') throw new Error('CODING_AGENT_CONTRACT_INVALID')
  return value as CodingAgentSnapshot
}
export function decodeCodingAgentEvent(value: unknown): CodingAgentEvent {
  const r = record(value); text(r.type); text(r.source_id); text(r.generation)
  if (r.engine_id !== undefined && !validCodingAgentEngineId(r.engine_id)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  if (!Number.isSafeInteger(r.sequence) || Number(r.sequence) < 0) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  if (r.type === 'snapshot' || r.type === 'connection') {
    const snapshot = decodeCodingAgentSnapshot(r.snapshot)
    if (codingAgentEngineId(r as { engine_id?: string }) !== codingAgentEngineId(snapshot.connection)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
    if (snapshot.sequence !== r.sequence || snapshot.connection.generation !== r.generation || snapshot.connection.source_id !== r.source_id) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  }
  if (r.type === 'item') item(r.item)
  if (r.type === 'interaction') interaction(r.interaction)
  if (r.type === 'session') session(r.session)
  if (r.type === 'compaction') { text(r.session_id, 256); text(r.status, 32) }
  if (r.type === 'settings') { text(r.session_id, 256); executionSettings(r.execution_settings) }
  if (r.type === 'goal') { text(r.session_id, 256); goal(r.goal) }
  if (r.type === 'usage') usage(r.usage)
  if (r.type === 'error' || r.type === 'retry-recovered') { text(r.session_id, 256); text(r.turn_id, 256) }
  if (r.type === 'error') failure(r.failure)
  if (['item', 'delta', 'turn', 'status', 'usage', 'session-name'].includes(r.type)) text(r.session_id, 256)
  if (['item', 'delta', 'turn'].includes(r.type)) text(r.turn_id, 256)
  if (r.type === 'delta') { text(r.item_id, 256); text(r.delta) }
  if (r.turn !== undefined) {
    const turn = turnSummary(r.turn)
    if (r.type !== 'turn' || turn.id !== r.turn_id || turn.status !== r.status) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  }
  if (r.type === 'turn' || r.type === 'status') text(r.status)
  if (r.type === 'interaction-resolved') text(r.interaction_id)
  if (r.session !== undefined) session(r.session)
  if (r.execution_settings !== undefined) executionSettings(r.execution_settings)
  if (r.item !== undefined) item(r.item)
  if (r.interaction !== undefined) interaction(r.interaction)
  if (r.delta !== undefined) text(r.delta)
  optionalTexts(r, ['session_id', 'turn_id', 'item_id', 'status', 'interaction_id', 'message', 'reason'])
  if (r.usage !== undefined) usage(r.usage)
  if (r.failure !== undefined) failure(r.failure)
  if (r.child !== undefined) boolean(r.child)
  if (r.subagent_updates !== undefined) {
    array(r.subagent_updates)
    r.subagent_updates.forEach(subagent)
  }
  return value as CodingAgentEvent
}

export function decodeCodingAgentFileDiff(value: unknown): CodingAgentFileDiff {
  const r = record(value)
  text(r.path)
  text(r.diff, 2 * 1024 * 1024)
  boolean(r.truncated)
  return value as CodingAgentFileDiff
}

export function decodeCodingAgentImage(value: unknown): { mime: string; data: string } {
  const r = record(value)
  if (typeof r.mime !== 'string' || !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(r.mime)) throw new Error('CODING_AGENT_IMAGE_INVALID')
  text(r.data, 14 * 1024 * 1024)
  if (!r.data || !/^[A-Za-z0-9+/]+={0,2}$/.test(r.data)) throw new Error('CODING_AGENT_IMAGE_INVALID')
  return { mime: r.mime, data: r.data }
}
export function decodeCodingAgentSession(value: unknown): CodingAgentSession { session(value); return value as CodingAgentSession }
export function decodeCodingAgentInteractions(value: unknown) { array(value); value.forEach(interaction); return value as CodingAgentSnapshot['interactions'] }
export function decodeCodingAgentSessions(value: unknown): CodingAgentSessionPage { const r = record(value); array(r.items); r.items.forEach(session); if (r.next_cursor !== undefined) text(r.next_cursor); return value as CodingAgentSessionPage }
export function decodeCodingAgentHistory(value: unknown): CodingAgentHistoryPage {
  const r = record(value)
  if (r.turns !== undefined) { array(r.turns); r.turns.forEach(turnSummary) }
  array(r.items); r.items.forEach(item); text(r.mode); boolean(r.truncated)
  if (r.next_cursor !== undefined) text(r.next_cursor)
  if (r.live_items !== undefined) { array(r.live_items); r.live_items.forEach(item) }
  if (r.live_only !== undefined) boolean(r.live_only)
  if (r.sequence !== undefined) integer(r.sequence)
  return value as CodingAgentHistoryPage
}

function subagentActivity(value: unknown) {
  const r = record(value)
  text(r.id, 256)
  text(r.state, 32)
  return r
}

function subagent(value: unknown) {
  const r = subagentActivity(value)
  text(r.parent_id, 256)
  optionalTexts(r, ['name', 'role', 'directory', 'model', 'effort', 'activity', 'turn_id'])
  for (const key of ['started_at', 'finished_at']) if (r[key] !== undefined) integer(r[key])
  if (r.ephemeral !== undefined) boolean(r.ephemeral)
}

export function decodeCodingAgentSubagents(value: unknown): CodingAgentSubagentPage {
  const r = record(value)
  if (r.coverage !== 'scoped' && r.coverage !== 'observed') throw new Error('CODING_AGENT_CONTRACT_INVALID')
  integer(r.sequence)
  array(r.items)
  r.items.forEach(subagent)
  if (r.next_cursor !== undefined) text(r.next_cursor, 16384)
  return value as CodingAgentSubagentPage
}

export function decodeCodingAgentModels(value: unknown): CodingAgentModel[] {
  array(value)
  for (const item of value) {
    const r = record(item)
    text(r.id); text(r.name); text(r.default_effort); boolean(r.default)
    if (r.supports_persistent !== undefined) boolean(r.supports_persistent)
    array(r.efforts); r.efforts.forEach(v => text(v))
  }
  return value as CodingAgentModel[]
}
export function decodeCodingAgentCatalog(value: unknown): CodingAgentCatalogEntry[] { array(value); for (const item of value) { const r = record(item); text(r.id); text(r.name); text(r.description); boolean(r.enabled); optionalTexts(r, ['status', 'path']) }; return value as CodingAgentCatalogEntry[] }
export function decodeCodingAgentQueue(value: unknown): CodingAgentQueuePage {
  const result = record(value)
  array(result.items)
  for (const item of result.items) {
    const entry = record(item)
    text(entry.id); text(entry.text); text(entry.status); boolean(entry.editable)
    optionalTexts(entry, ['image_cursor'])
    if (entry.image_count !== undefined) integer(entry.image_count)
    if (entry.attachments !== undefined) {
      array(entry.attachments)
      for (const value of entry.attachments) {
        const attachment = record(value)
        text(attachment.kind); text(attachment.name)
      }
    }
  }
  optionalTexts(result, ['next_cursor'])
  return value as CodingAgentQueuePage
}
export function decodeCodingAgentOperation(value: unknown): CodingAgentOperation { const r = record(value); for (const key of ['id', 'source_id', 'generation', 'action', 'state', 'created_at']) text(r[key]); optionalTexts(r, ['session_id', 'turn_id', 'error']); return value as CodingAgentOperation }
export function decodeCodingAgentResult(value: unknown): CodingAgentResult { const r = record(value); decodeCodingAgentOperation(r.operation); if (r.session !== undefined) session(r.session); if (r.goal !== undefined) goal(r.goal); return value as CodingAgentResult }
export function decodeCodingAgentInstallations(value: unknown): CodingAgentInstallation[] {
  array(value)
  for (const item of value) {
    const r = record(item)
    for (const key of ['id', 'kind', 'path', 'version']) text(r[key])
    boolean(r.available)
    optionalTexts(r, ['error'])
    if (r.alias_ids !== undefined) {
      array(r.alias_ids)
      for (const id of r.alias_ids) text(id, 256)
    }
  }
  return value as CodingAgentInstallation[]
}
export function decodeCodingAgentResource(value: unknown): CodingAgentResource { const r = record(value); for (const key of ['id', 'source_id', 'name', 'mime', 'state']) text(r[key]); integer(r.size); return value as CodingAgentResource }
export function decodeCodingAgentSettings(value: unknown): { revision: number; value: CodingAgentSettings } {
  const r = record(value), s = record(r.value)
  integer(r.revision); text(s.installation_id); text(s.executable); array(s.recent_directories); s.recent_directories.forEach((v) => text(v, 4096))
  if (s.show_reasoning_summaries !== undefined) boolean(s.show_reasoning_summaries)
  if (s.codex !== undefined) {
    const c = record(s.codex)
    contextConfig(c.context); options(c.defaults)
    if (c.inherit_permissions !== undefined) {
      boolean(c.inherit_permissions)
      if (c.inherit_permissions && Object.values(record(c.defaults)).some(Boolean)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
    }
    if (c.goal !== undefined) { const g = record(c.goal); if (g.token_budget !== undefined) { integer(g.token_budget); if (Number(g.token_budget) <= 0) throw new Error('CODING_AGENT_CONTRACT_INVALID') } }
    if (c.mode_availability !== undefined) { const modes = record(c.mode_availability); if (modes.full_access !== undefined) boolean(modes.full_access) }
  }
  return value as { revision: number; value: CodingAgentSettings }
}

function contextConfig(value: unknown) {
  const r = record(value)
  for (const key of ['window', 'compact_limit']) if (r[key] !== undefined) { integer(r[key]); if (Number(r[key]) <= 0) throw new Error('CODING_AGENT_CONTRACT_INVALID') }
}
function options(value: unknown) {
  const r = record(value)
  optionalTexts(r, ['model', 'effort', 'mode', 'sandbox', 'approval', 'permissions', 'reviewer'])
  if (r.permissions && r.sandbox) throw new Error('CODING_AGENT_CONTRACT_INVALID')
}
export function decodeCodingAgentSettingsContext(value: unknown): CodingAgentSettingsContext {
  const r = record(value)
  if (r.native_permissions !== undefined) optionalTexts(record(r.native_permissions), ['sandbox', 'approval', 'reviewer'])
  for (const key of ['approval_policies', 'reviewers']) { array(r[key]); (r[key] as unknown[]).forEach((v) => text(v, 128)) }
  array(r.permissions); array(r.presets); array(r.warnings); r.warnings.forEach((v) => text(v, 2048))
  contextConfig(r.context); text(r.compact_scope, 128)
  for (const item of r.permissions) { const p = record(item); text(p.id, 256); text(p.description, 2048); boolean(p.allowed); options(p.options) }
  for (const item of r.presets) { const p = record(item); text(p.id, 128); boolean(p.available); optionalTexts(p, ['reason']); options(p.options) }
  return value as CodingAgentSettingsContext
}
