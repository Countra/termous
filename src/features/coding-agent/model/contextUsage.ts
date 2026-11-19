import type { CodingAgentUsage } from '#common/coding-agent'

export function codingAgentContextUsage(usage?: CodingAgentUsage) {
  const used = usage?.last?.total_tokens
  const capacity = usage?.context_window
  if (used == null || capacity == null || !Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(capacity) || capacity <= 0) return undefined
  return { used, capacity, percent: Math.round(used / capacity * 100), ratio: Math.min(1, used / capacity) }
}

const tokenUnits = ['K', 'M', 'B'] as const

export function formatCodingAgentTokens(value: number): string {
  if (value < 1_000) return String(value)

  let unit = 0
  let tokensPerHundredth = 10
  let hundredths = Math.round(value / tokensPerHundredth)
  while (hundredths >= 100_000 && unit < tokenUnits.length - 1) {
    unit++
    tokensPerHundredth *= 1_000
    // 从原始计数重新舍入，避免单位进位时叠加误差。
    hundredths = Math.round(value / tokensPerHundredth)
  }
  return `${(hundredths / 100).toFixed(2)}${tokenUnits[unit]}`
}
