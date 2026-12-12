import { createContext, useContext, useMemo } from 'react'
import type {
  McpApproval,
  McpApprovalDecision,
  McpClient,
  McpClientInput,
  McpClientPatch,
  McpClientToken,
  McpStatus,
} from '#entities/mcp-access'
import type { CodexMcpGateway } from '#entities/coding-agent'

export type McpAccessRuntimePhase = 'idle' | 'loading' | 'ready' | 'reconciling' | 'degraded'

export interface McpAccessRuntimeValue {
  codexMcp?: CodexMcpGateway
  readFileReview: import('../api/mcpAccessGateway').McpApprovalGateway['readFileReview']
  phase: McpAccessRuntimePhase
  status: McpStatus | null
  clients: McpClient[]
  approvals: McpApproval[]
  mutationKey: string
  errorCode: string
  reload(): Promise<void>
  setEnabled(enabled: boolean): Promise<void>
  createClient(input: McpClientInput): Promise<McpClientToken>
  patchClient(clientId: string, patch: McpClientPatch): Promise<void>
  deleteClient(clientId: string): Promise<void>
  issueToken(clientId: string): Promise<McpClientToken>
  decideApproval(approvalId: string, decision: McpApprovalDecision, rememberSession?: boolean, expectedRevision?: number): Promise<McpApproval | void>
}

export const McpAccessRuntimeContext = createContext<McpAccessRuntimeValue | null>(null)

export function useMcpAccessRuntime() {
  const runtime = useContext(McpAccessRuntimeContext)
  if (!runtime) throw new Error('useMcpAccessRuntime 必须在 McpAccessRuntimeProvider 内使用')
  return runtime
}

export function useOptionalMcpAccessRuntime() {
  return useContext(McpAccessRuntimeContext)
}

export function useMcpConnectionConfiguration() {
  const runtime = useContext(McpAccessRuntimeContext)
  const status = runtime?.status
  const clients = runtime?.clients
  const pending = !!runtime && !status && runtime.phase !== 'degraded'
  return useMemo(() => {
    if (!status) return pending ? null : undefined
    // 客户端实际使用产生的时间戳和审批事件不影响会话探测缓存。
    const clientRevisions = new Map(clients?.map(client => [client.id, client.revision]))
    return { enabled: status.enabled, revision: JSON.stringify([status.instance_id, status.revision]), clientRevisions }
  }, [status, clients, pending])
}
