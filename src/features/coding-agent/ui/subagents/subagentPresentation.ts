import type { CodingAgentSubagent } from '#common/coding-agent'

export function subagentName(agent: Pick<CodingAgentSubagent, 'name' | 'role'> | undefined, fallback: string) {
  return agent?.name || agent?.role || fallback
}

export function subagentColor(id: string) {
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return hash % 4
}
