import { codingAgentEngineId, decodeCodingAgentResult, decodeCodingAgentSession, validCodingAgentEngineId } from '#common/coding-agent'
import type { CodingAgentCreateResult, CodingAgentDirectoryPage, CodingAgentOrganization, CodingAgentProjectSummary, CodingAgentWorkspaceEvent, CodingAgentWorkspaceState } from './types'

const invalid = () => new Error('CODING_WORKSPACE_CONTRACT_INVALID')
function record(value: unknown): Record<string, unknown> { if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid(); return value as Record<string, unknown> }
function text(value: unknown, max = 4096): asserts value is string { if (typeof value !== 'string' || value.length > max) throw invalid() }
function integer(value: unknown) { if (!Number.isSafeInteger(value) || Number(value) < 0) throw invalid() }
function optionalTexts(value: Record<string, unknown>, keys: string[]) { for (const key of keys) if (value[key] !== undefined) text(value[key]) }
function array(value: unknown, max: number): asserts value is unknown[] { if (!Array.isArray(value) || value.length > max) throw invalid() }
export function decodeCodingAgentWorkspace(value: unknown): CodingAgentWorkspaceState {
  const r = record(value); integer(r.revision); array(r.projects, 200)
  const ids = new Set<string>()
  for (const raw of r.projects) {
    const p = record(raw); text(p.id, 128); text(p.name, 128); integer(p.revision); integer(p.created_at); integer(p.updated_at); array(p.directories, 20)
    if (!p.id || ids.has(p.id)) throw invalid(); ids.add(p.id)
    if (p.pinned_at !== undefined) integer(p.pinned_at)
    if (p.position !== undefined) integer(p.position)
    for (const raw of p.directories) { const d = record(raw); text(d.id, 256); text(d.path) }
  }
  return value as CodingAgentWorkspaceState
}
export function decodeCodingAgentProjectSummary(value: unknown): CodingAgentProjectSummary {
  const r = record(value); integer(r.sessions)
  if (r.active_sessions !== undefined) { integer(r.active_sessions); if (Number(r.active_sessions) > Number(r.sessions)) throw invalid() }
  return value as CodingAgentProjectSummary
}
export function decodeCodingAgentOrganization(value: unknown, expected?: { engine_id: string; source_id: string; session_id: string }): CodingAgentOrganization {
  const o = record(value); text(o.source_id, 256); text(o.session_id, 256); integer(o.revision)
  if (!validCodingAgentEngineId(o.engine_id) || !o.source_id || !o.session_id || o.source_id.includes('\0') || o.session_id.includes('\0')) throw invalid()
  if (expected && (o.engine_id !== expected.engine_id || o.source_id !== expected.source_id || o.session_id !== expected.session_id)) throw invalid()
  optionalTexts(o, ['project_id', 'origin_operation_id']); if (o.origin !== undefined && o.origin !== 'termous') throw invalid()
  if (o.pinned_at !== undefined) integer(o.pinned_at)
  for (const key of ['archived', 'deleted']) if (o[key] !== undefined && typeof o[key] !== 'boolean') throw invalid()
  const session = decodeCodingAgentSession(o.summary); if (session.id !== o.session_id) throw invalid()
  return value as CodingAgentOrganization
}
export function decodeCodingAgentDirectory(value: unknown, scope?: { engine_id?: string; source_id: string }): CodingAgentDirectoryPage {
  const r = record(value); integer(r.revision); array(r.items, 200); if (r.next_cursor !== undefined) text(r.next_cursor, 32768)
  for (const raw of r.items) {
    const entry = record(raw), session = decodeCodingAgentSession(entry.session)
    if (!['available', 'offline', 'unavailable'].includes(String(entry.availability))) throw invalid()
    optionalTexts(entry, ['error'])
    if (entry.organization !== undefined && decodeCodingAgentOrganization(entry.organization, scope && { engine_id: codingAgentEngineId(scope), source_id: scope.source_id, session_id: session.id }).session_id !== session.id) throw invalid()
  }
  return value as CodingAgentDirectoryPage
}
export function decodeCodingAgentWorkspaceEvent(value: unknown): CodingAgentWorkspaceEvent { const r = record(value); text(r.type, 128); integer(r.revision); optionalTexts(r, ['source_id', 'session_id', 'project_id']); if (r.engine_id !== undefined && !validCodingAgentEngineId(r.engine_id)) throw invalid(); return value as CodingAgentWorkspaceEvent }
export function decodeCodingAgentCreateResult(value: unknown): CodingAgentCreateResult { decodeCodingAgentResult(value); const r = record(value); if (r.organization_pending !== undefined && typeof r.organization_pending !== 'boolean') throw invalid(); return value as CodingAgentCreateResult }
