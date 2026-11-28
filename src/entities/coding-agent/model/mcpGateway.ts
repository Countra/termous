import type { CodexMcpAction, CodexMcpConfiguration, CodexMcpReceipt, CodexMcpSelection, CodexMcpTarget } from '#common/coding-agent'

export interface CodexMcpChange {
  sourceId: string
  name: string
  clientId?: string
}

export interface CodexMcpGateway {
  mcpTargets(signal?: AbortSignal): Promise<CodexMcpTarget[]>
  mcpConfiguration(target: CodexMcpSelection, signal?: AbortSignal, serverName?: string): Promise<CodexMcpConfiguration>
  mcpAction(action: CodexMcpAction): Promise<CodexMcpReceipt>
  subscribeMcpChanges?(listener: (change: CodexMcpChange) => void): () => void
}
