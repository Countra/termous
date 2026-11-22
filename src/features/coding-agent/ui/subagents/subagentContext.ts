import { createContext } from 'react'
import type { CodingAgentSubagent } from '#common/coding-agent'

export const SUBAGENTS_TAB = 'subagents'

export const CodingAgentSubagentContext = createContext<{
  agents: ReadonlyMap<string, CodingAgentSubagent>
  select: (id?: string) => void
} | undefined>(undefined)
