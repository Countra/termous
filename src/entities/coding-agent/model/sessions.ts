import type { CodingAgentSession } from '#common/coding-agent'

// 原生分页可能重复返回身份；保持首次位置，并保留较新的目录信息。
export function uniqueCodingAgentSessions(items: CodingAgentSession[]): CodingAgentSession[] {
  const result: CodingAgentSession[] = [], positions = new Map<string, number>()
  for (const item of items) {
    if (!item.id) continue
    const index = positions.get(item.id)
    if (index === undefined) { positions.set(item.id, result.length); result.push(item) }
    else if (item.updated_at >= result[index].updated_at) result[index] = item
  }
  return result
}
