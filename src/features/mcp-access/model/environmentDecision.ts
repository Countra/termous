import type { McpApproval } from '#entities/mcp-access'

// 审批请求已送达不代表配置已生效。仅呈现 Core 确认的结果，避免显示错误正文中的参数。
export function environmentDecisionFeedback(request: McpApproval, result?: McpApproval | void) {
  const key = 'settings.mcp.approval.environment'
  if (request.kind === 'environment' && result?.kind === 'environment' && result.agent_session_id === request.agent_session_id
    && result.id === request.id && result.client_id === request.client_id
    && result.client_request_id === request.client_request_id && result.revision > request.revision) {
    if (result.state === 'rejected') return { type: 'info', title: `${key}.rejected` } as const
    if (result.state === 'dispatch_conflict') return { type: 'warning', title: `${key}.conflict` } as const
    if (result.state === 'cancelled' || result.state === 'expired') return { type: 'warning', title: `${key}.expired` } as const
    if (result.state === 'approved' && result.operation.environment && request.operation.environment
      && result.operation.action === request.operation.action && result.operation.environment.id === request.operation.environment.id
      && result.operation.environment.revision === request.operation.environment.revision) {
      return { type: 'success', title: `${key}.${result.operation.action === 'values.read' ? 'allowed' : 'completed'}` } as const
    }
  }
  return { type: 'warning', title: `${key}.unknown` } as const
}
