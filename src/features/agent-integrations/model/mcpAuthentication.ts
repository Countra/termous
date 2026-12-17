import type { AgentIntegrationSource } from '#entities/agent-integrations'
import type { IntegrationConnectionStatus } from '#common/agent-integrations'

export type MCPHTTPAuth = 'none' | 'headers' | 'oauth'
export type MCPHeaderDraft = { name?: string; value?: string }

export function httpMCPAuth(config: AgentIntegrationSource['mcp']): MCPHTTPAuth | undefined {
  if (config?.transport !== 'http') return undefined
  if (config.auth === 'oauth') return 'oauth'
  return config.auth === 'headers' || config.header_keys?.length ? 'headers' : 'none'
}

export function currentMCPConnection(source: AgentIntegrationSource, connections: IntegrationConnectionStatus[]) {
  const matches = connections.filter(value => value.source === source.id && value.revision === source.revision)
  return matches.find(value => value.state === 'connected')
    ?? matches.sort((left, right) => (right.status_revision ?? 0) - (left.status_revision ?? 0))[0]
}

export function changedMCPHeaders(headers: MCPHeaderDraft[] | undefined, hasSaved: boolean) {
  return headers !== undefined && (hasSaved || headers.some(row => row?.name?.trim() || row?.value))
}

export function serializeMCPHeaders(headers: MCPHeaderDraft[]) {
  return Object.fromEntries(headers
    .filter(row => row?.name?.trim())
    .map(row => [row.name!.trim(), row.value ?? '']))
}
