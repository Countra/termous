import { decodeCodingAgentCatalog } from './decode.ts'
import type { CodingAgentCatalogEntry } from './types.ts'

export const sessionIntegrationStates = [
  'available', 'disabled', 'unloaded', 'needs_configuration', 'connecting', 'unauthorized', 'connection_failed', 'restricted', 'unverified',
] as const

export interface CodingAgentIntegration {
  state: typeof sessionIntegrationStates[number]
  server_name?: string
  skills?: CodingAgentCatalogEntry[]
}

export function decodeCodingAgentIntegration(value: unknown): CodingAgentIntegration {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('CODING_AGENT_INTEGRATION_INVALID')
  const data = value as Record<string, unknown>
  const state = sessionIntegrationStates.find(item => item === data.state)
  if (!state || data.server_name !== undefined && (typeof data.server_name !== 'string' || data.server_name.length > 256)) {
    throw new Error('CODING_AGENT_INTEGRATION_INVALID')
  }
  return { state, server_name: data.server_name as string | undefined, skills: data.skills === undefined ? undefined : decodeCodingAgentCatalog(data.skills) }
}
