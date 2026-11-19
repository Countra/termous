import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentScope } from '#common/coding-agent'

export interface CodingAgentMessageContext { api: CodingAgentGateway; scope: CodingAgentScope; session: string; directory?: string }
