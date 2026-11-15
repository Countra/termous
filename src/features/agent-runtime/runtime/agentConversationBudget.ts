import { maxAgentMessageRequestUsage } from '#common/contracts'
import type { AgentConversationItem, AgentMessage, AgentRequestUsage } from '#entities/agent'
import { trimAgentMessages } from '../model/agentContentWindow.ts'

const sizes = new WeakMap<object, number>()
export function agentDisplaySize(value: unknown): number {
  if (typeof value === 'string') return value.length * 2
  if (!value || typeof value !== 'object') return 8
  const cached = sizes.get(value)
  if (cached !== undefined) return cached
  const size = Object.entries(value).reduce((sum, [key, value]) => sum + key.length * 2 + agentDisplaySize(value), 32)
  sizes.set(value, size)
  return size
}
export function agentDisplayUnits(items: AgentConversationItem[]) {
  return items.reduce((sum, { message }) => sum + Math.max(1, message.parts.length + (message.progress?.length ?? 0) + (message.retries?.length ?? 0) + (message.compactions?.length ?? 0)), 0)
}
export function mergeDisplayUsage(left: AgentRequestUsage[] | undefined, right: AgentRequestUsage[] | undefined) {
  if (!right?.length) return left
  if (!left?.length) return right
  const values = new Map(left.map(value => [value.request_index, value]))
  for (const value of right) values.set(value.request_index, value)
  const merged = [...values.values()].sort((a, b) => a.request_index - b.request_index).slice(-maxAgentMessageRequestUsage)
  return merged.length === left.length && merged.every((value, index) => value === left[index]) ? left : merged
}

export function retainDisplayRuntime(messages: Record<string, AgentMessage[]>, finals: Map<string, AgentConversationItem>, windows: ReadonlyArray<{ items: AgentConversationItem[] }>, selected?: string) {
  const displayed = windows.flatMap(window => window.items)
  const byID = new Map(displayed.map(item => [item.message.id, item]))
  const sessions = new Set(displayed.map(item => item.message.session_id))
  let remaining = Math.max(0, 200 - agentDisplayUnits(displayed))
  let bytes = Math.max(0, 16 * 1024 * 1024 - agentDisplaySize(displayed))
  const result: Record<string, AgentMessage[]> = {}
  const entries = Object.entries(messages).sort(([a], [b]) => Number(b === selected) - Number(a === selected))
  for (const [session, values] of entries) {
    if (sessions.size >= 3 && !sessions.has(session)) continue
    const candidates = values.filter(message => {
      if (finals.has(message.id)) return false
      const entry = byID.get(message.id)
      return !(message.role === 'user' && entry && entry.message.revision >= message.revision
        && message.parts.every(part => entry.message.parts.some(value => value.id === part.id && value.revision >= part.revision)))
    })
    if (!candidates.length || remaining === 0) continue
    let bounded = trimAgentMessages(candidates, remaining)
    while (agentDisplaySize(bounded) > bytes && bounded.reduce((n, message) => n + Math.max(1, message.parts.length), 0) > 1) {
      const count = bounded.reduce((n, message) => n + Math.max(1, message.parts.length), 0)
      bounded = trimAgentMessages(candidates, Math.max(1, Math.floor(count / 2)))
    }
    result[session] = bounded
    remaining -= bounded.reduce((n, message) => n + Math.max(1, message.parts.length), 0)
    bytes -= agentDisplaySize(bounded)
    sessions.add(session)
  }
  const keys = Object.keys(result)
  return keys.length === Object.keys(messages).length && keys.every(key => result[key] === messages[key]) ? messages : result
}
