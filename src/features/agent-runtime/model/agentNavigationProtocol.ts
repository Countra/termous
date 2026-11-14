import { agentRunStatuses, type AgentNavigationEntry, type AgentNavigationPage, type AgentNavigationPreview } from '#entities/agent'

const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('AGENT_NAVIGATION_INVALID')
  return value as Record<string, unknown>
}
const text = (value: unknown, maximum: number) => {
  if (typeof value !== 'string' || value.length > maximum) throw new Error('AGENT_NAVIGATION_INVALID')
  return value
}
const id = (value: unknown) => {
  const result = text(value, 256)
  if (!result) throw new Error('AGENT_NAVIGATION_INVALID')
  return result
}
const integer = (value: unknown) => {
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error('AGENT_NAVIGATION_INVALID')
  return value as number
}
const bool = (value: unknown) => {
  if (typeof value !== 'boolean') throw new Error('AGENT_NAVIGATION_INVALID')
  return value
}

export function decodeAgentNavigationPage(value: unknown, sessionId: string): AgentNavigationPage {
  const page = object(value)
  if (!Array.isArray(page.items) || page.items.length > 200) throw new Error('AGENT_NAVIGATION_INVALID')
  let sequence = 0
  const items = page.items.map((value): AgentNavigationEntry => {
    const entry = object(value)
    const next = integer(entry.sequence)
    if (id(entry.session_id) !== sessionId || next <= sequence) throw new Error('AGENT_NAVIGATION_INVALID')
    sequence = next
    return { id: id(entry.id), session_id: sessionId, sequence: next, created_at: text(entry.created_at, 64), question: text(entry.question, 320), truncated: bool(entry.truncated) }
  })
  if (new Set(items.map(entry => entry.id)).size !== items.length) throw new Error('AGENT_NAVIGATION_INVALID')
  const before_cursor = page.before_cursor === undefined ? undefined : text(page.before_cursor, 512)
  const after_cursor = page.after_cursor === undefined ? undefined : text(page.after_cursor, 512)
  const has_older = bool(page.has_older), has_newer = bool(page.has_newer)
  if (items.length && (has_older && !before_cursor || has_newer && !after_cursor)) throw new Error('AGENT_NAVIGATION_INVALID')
  return { items, before_cursor, after_cursor, has_older, has_newer }
}

export function decodeAgentNavigationPreview(value: unknown, sessionId: string, messageId: string): AgentNavigationPreview {
  const preview = object(value)
  if (id(preview.session_id) !== sessionId || id(preview.message_id) !== messageId || !agentRunStatuses.includes(preview.status as never)) throw new Error('AGENT_NAVIGATION_INVALID')
  const answer = text(preview.answer, 4096)
  const responseID = preview.response_id === undefined ? undefined : id(preview.response_id)
  const stopReason = preview.response_stop_reason
  if ((responseID === undefined) !== (stopReason === undefined) || stopReason !== undefined && stopReason !== 'stop' && stopReason !== 'length') throw new Error('AGENT_NAVIGATION_INVALID')
  if (new TextEncoder().encode(answer).length > 4096) throw new Error('AGENT_NAVIGATION_INVALID')
  return { session_id: sessionId, message_id: messageId, assistant_message_id: preview.assistant_message_id === undefined ? undefined : id(preview.assistant_message_id),
    run_id: preview.run_id === undefined ? undefined : id(preview.run_id), revision: integer(preview.revision),
    status: preview.status as AgentNavigationPreview['status'], applied: bool(preview.applied), answer, truncated: bool(preview.truncated),
    ...(responseID ? { response_id: responseID, response_stop_reason: stopReason as 'stop' | 'length' } : {}) }
}
