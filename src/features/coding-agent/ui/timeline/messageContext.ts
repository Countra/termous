import { createContext } from 'react'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentScope } from '#common/coding-agent'

export const CodingAgentLocalFiles = createContext(true)
export type MessageFilePreview = (turnId: string, itemId: string, path: string) => void
export const CodingAgentRemoteFilePreview = createContext<MessageFilePreview | undefined>(undefined)
export interface CodingAgentMessageContext { api: Pick<CodingAgentGateway, 'image' | 'fileDiff'>; scope: CodingAgentScope; session: string; directory?: string }
