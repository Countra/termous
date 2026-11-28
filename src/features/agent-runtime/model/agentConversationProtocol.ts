import type { AgentConversationContent, AgentConversationPage } from '#entities/agent'
import { decodeAgentMessage } from './agentRuntimeProtocol.ts'

export function decodeAgentConversationPage(value: unknown, sessionId: string, messageId?: string, process = false): AgentConversationPage {
  const object = (value: unknown): Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('AGENT_CONVERSATION_INVALID')
    return value as Record<string, unknown>
  }
  const page = object(value)
  if (!Array.isArray(page.items) || page.items.length > 100 || typeof page.has_older !== 'boolean' || typeof page.has_newer !== 'boolean') throw new Error('AGENT_CONVERSATION_INVALID')
  let previous = 0
  const items = page.items.map(value => {
    const entry = object(value), content = object(entry.content)
    const message = decodeAgentMessage(entry.message)
    if (message.session_id !== sessionId || messageId && message.id !== messageId || message.sequence <= previous
      || content.version !== 1 || typeof content.has_process !== 'boolean'
      || !['full', 'final_answer', 'process'].includes(String(content.scope)) || (content.scope === 'process') !== process) throw new Error('AGENT_CONVERSATION_INVALID')
    previous = message.sequence
    const identity = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256 && [...value].every(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127)
    const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0
    const run = content.run_id !== undefined || content.generation !== undefined || content.run_revision !== undefined
    if (run && (message.role !== 'assistant' || !identity(content.run_id) || !positive(content.generation) || !positive(content.run_revision))) throw new Error('AGENT_CONVERSATION_INVALID')
    const metadata: AgentConversationContent = { version: 1, scope: content.scope as AgentConversationContent['scope'], has_process: content.has_process }
    if (run) { metadata.run_id = content.run_id as string; metadata.generation = content.generation as number; metadata.run_revision = content.run_revision as number }
    if (content.scope !== 'full') {
      if (message.role !== 'assistant' || message.status !== 'completed' || !run || !identity(content.response_id)
        || content.stop_reason !== 'stop' && content.stop_reason !== 'length') throw new Error('AGENT_CONVERSATION_INVALID')
      if (content.scope === 'final_answer' && message.parts.some(part => part.kind !== 'text')) throw new Error('AGENT_CONVERSATION_INVALID')
      metadata.response_id = content.response_id
      metadata.stop_reason = content.stop_reason
    }
    return { message, content: metadata }
  })
  const cursor = (value: unknown) => {
    if (value === undefined) return undefined
    if (typeof value !== 'string' || !value || value.length > 1024) throw new Error('AGENT_CONVERSATION_INVALID')
    return value
  }
  const before_cursor = cursor(page.before_cursor), after_cursor = cursor(page.after_cursor)
  if (items.length && (page.has_older && !before_cursor || page.has_newer && !after_cursor)) throw new Error('AGENT_CONVERSATION_INVALID')
  return { items, before_cursor, after_cursor, has_older: page.has_older, has_newer: page.has_newer }
}
