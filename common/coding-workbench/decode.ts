import type { CatalogSession, InboxCard, InboxOperation, InboxSnapshot } from './types.ts'
import { asRecord, sharedProjects } from './types.ts'

function invalid(): never { throw new Error('CODING_AGENT_CONTRACT_INVALID') }

function strings(row: Record<string, unknown>, required: string[], optional: string[] = []) {
  if (required.some(key => typeof row[key] !== 'string') || optional.some(key => row[key] !== undefined && typeof row[key] !== 'string')) invalid()
}

function decodeCard(value: unknown): InboxCard {
  const row = asRecord(value)
  strings(row, ['host', 'grant', 'engine', 'source', 'generation', 'session', 'kind', 'status', 'title'], ['turn', 'item', 'digest', 'ticket', 'text'])
  if (row.expires_at !== undefined && (typeof row.expires_at !== 'number' || !Number.isSafeInteger(row.expires_at) || row.expires_at <= 0)) invalid()
  if (row.decisions !== undefined && (!Array.isArray(row.decisions) || row.decisions.some(v => typeof v !== 'string'))) invalid()
  if (row.questions !== undefined) {
    if (!Array.isArray(row.questions)) invalid()
    for (const q of row.questions) {
      const question = asRecord(q)
      strings(question, ['id', 'title'], ['description'])
      if (typeof question.required !== 'boolean' || (question.secret !== undefined && typeof question.secret !== 'boolean')) invalid()
      if (question.options === undefined) continue
      if (!Array.isArray(question.options)) invalid()
      for (const option of question.options) strings(asRecord(option), ['label', 'value'])
    }
  }
  return value as InboxCard
}

export function decodeInboxOperation(value: unknown): InboxOperation {
  strings(asRecord(value), ['host', 'operation_id', 'state', 'kind'], ['session', 'turn', 'code'])
  return value as InboxOperation
}

export function decodeInboxSnapshot(value: unknown): InboxSnapshot {
  const row = asRecord(value)
  const projects = sharedProjects(row.projects).map(project => {
    const { host, sessions } = asRecord(project)
    if (typeof host !== 'string') invalid()
    if (sessions == null) return { ...project, host, sessions: undefined }
    if (!Array.isArray(sessions)) invalid()
    for (const entry of sessions) {
      const item = asRecord(entry)
      strings(item,['id','title'],['status'])
      for (const key of ['updated_at','pinned_at']) if (item[key] !== undefined && !Number.isSafeInteger(item[key])) invalid()
    }
    return { ...project, host, sessions: sessions as CatalogSession[] }
  })
  if (!Array.isArray(row.cards) || !Array.isArray(row.operations)) invalid()
  return { projects, cards: row.cards.map(decodeCard), operations: row.operations.map(decodeInboxOperation) }
}
