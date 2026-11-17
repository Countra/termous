import type { CodingAgentUsage } from '#common/coding-agent'

export function codingAgentContextUsage(usage?: CodingAgentUsage) {
  const used = usage?.last?.total_tokens
  const capacity = usage?.context_window
  if (used == null || capacity == null || !Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(capacity) || capacity <= 0) return undefined
  return { used, capacity, percent: Math.round(used / capacity * 100), ratio: Math.min(1, used / capacity) }
}

export function formatContextTokens(value: number): string {
  if (value < 1000) return String(value)
  return `${Number((value / 1000).toFixed(value < 10000 ? 1 : 0))}K`
}
