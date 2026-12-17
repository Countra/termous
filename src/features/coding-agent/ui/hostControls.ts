import { createContext } from 'react'
import type { CodingAgentAction } from '#common/coding-agent'

export interface CodingAgentHostPick { files?: boolean; directory?: string; projectId?: string; sessionId?: string }

export interface CodingAgentHostControls {
  full: boolean
  create: boolean
  manageProject: (id?: string) => boolean
  createInProject: (id?: string) => boolean
  createDirectories?: (projectId: string) => string[]
  attachments: boolean
  storageKey: string
  permits: (id: string, action: CodingAgentAction | 'answer' | 'approve') => boolean
  pick: (request?: CodingAgentHostPick) => Promise<string[]>
  select: (id: string) => void
}
export const CodingAgentHost = createContext<CodingAgentHostControls | undefined>(undefined)
