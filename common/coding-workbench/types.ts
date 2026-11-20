import type { CodingAgentInteraction } from '#common/coding-agent'

export interface SharedProject {
  grant_id: string; project_id: string; name: string; directory: string; engine_id: string; source_id: string
  generation: string; role?: 'view' | 'collaborate' | 'manage'; execute: boolean; approve: boolean; supports_plan?: boolean; auto_connect?: boolean
}
export interface CatalogSession { id: string; title: string; status?: string; updated_at?: number; pinned_at?: number }
export interface InboxProject extends SharedProject { host: string; sessions?: CatalogSession[] }
export interface InboxCard {
  host: string; grant: string; engine: string; source: string; generation: string; session: string; turn?: string; item?: string
  kind: string; title: string; text?: string; status: string; digest?: string; ticket?: string; expires_at?: number
  questions?: { id: string; title: string; description?: string; secret?: boolean; required: boolean; options?: { label: string; value: string }[] }[]
  decisions?: string[]
}
export interface InboxOperation { operation_id: string; host: string; kind?: string; state: string; session?: string; turn?: string; code?: string }
export interface InboxSnapshot { projects: InboxProject[]; cards: InboxCard[]; operations: InboxOperation[] }
export interface InboxTarget { host: string; grant: string; session: string }
export interface InboxTaskDraft { text: string; plan: boolean; submission?: { text: string; plan: boolean; optionsKey: string; id: string } }
export interface InboxCommand {
  grant: string; engine: string; source: string; generation: string; session?: string; turn?: string; item?: string
  action: string; text?: string; digest?: string; ticket?: string; answers?: Record<string, string[]>
}
export interface InboxGateway {
  inbox(generation: string, signal?: AbortSignal): Promise<InboxSnapshot>
  submit(generation: string, host: string, operation_id: string, kind: 'task' | 'decision' | 'cancel', command?: InboxCommand): Promise<InboxOperation>
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || !value || Array.isArray(value)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  return value as Record<string, unknown>
}

export function sharedProjects(value: unknown): SharedProject[] {
  if (!Array.isArray(value)) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  for (const item of value) {
    const row = asRecord(item)
    if (['grant_id', 'project_id', 'name', 'directory', 'engine_id', 'source_id', 'generation'].some(key => typeof row[key] !== 'string') ||
      typeof row.execute !== 'boolean' || typeof row.approve !== 'boolean' ||
      (row.auto_connect !== undefined && typeof row.auto_connect !== 'boolean') ||
      (row.supports_plan !== undefined && typeof row.supports_plan !== 'boolean')) throw new Error('CODING_AGENT_CONTRACT_INVALID')
  }
  return value
}

export function cardInteraction(card: InboxCard): CodingAgentInteraction {
  return {
    id: card.item || '', session_id: card.session, turn_id: card.turn, kind: card.kind, title: card.title,
    state: 'pending', blocking: true, supported: true, decisions: card.decisions ?? [], questions: (card.questions ?? []).map(q => ({
      id: q.id, title: q.title, description: q.description, kind: 'string', required: q.required, is_secret: !!q.secret, choices: q.options,
    }))
  }
}
