import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { desktopElementActionTools, desktopElementReceiptTool, readDesktopElementReceipt } from '../../contracts/desktopElementTools.ts'
import { isMCPToolDetails } from '../../contracts/mcpTools.ts'
import { isRecord } from '../../contracts/validation.ts'
import type { Arguments } from './contracts.ts'

const desktopInput = /^termous\.desktops\.(?:pointer\.|keyboard\.|clipboard\.set_text$|resize$)/u

// 传输异常不能证明未执行；只提供原操作查询，不自动重发或泄露底层异常正文。
export function unconfirmedDispatch(name: string, callID: string, args: Arguments): AgentToolResult<unknown> {
  const batch = name === 'termous.desktops.execute'
  const element = desktopElementActionTools.has(name)
  const input = batch || element || name !== 'termous.desktops.pointer.position' && desktopInput.test(name)
  const recovery = element ? { kind: 'query_operation', tool: desktopElementReceiptTool, arguments: elementReceiptArguments(args) }
    : input ? { kind: 'query_operation', tool: batch ? 'termous.desktops.executions.get' : 'termous.desktops.operations.get', arguments: { tool_call_id: callID } }
    : { kind: 'user_action' }
  const output = { error: { code: input ? 'desktop_input_uncertain' : 'AGENT_TOOL_DELIVERY_UNCONFIRMED',
    message: 'The operation may have been dispatched, but its receipt was not confirmed. Inspect the original operation; do not repeat the business action.', retryable: false,
    execution: { phase: 'dispatch', dispatch: 'unknown', recovery,
      ...(typeof args.client_request_id === 'string' ? { request_id: args.client_request_id } : {}),
    },
  } }
  const content = [{ type: 'text' as const, text: JSON.stringify(output) }]
  return { content, details: { kind: 'mcp', originalToolName: name, result: { isError: true, content, structuredContent: output } } }
}

function elementReceiptArguments(args: Arguments) {
  return { attachment_id: args.attachment_id, client_request_id: args.client_request_id }
}

// 响应丢失或重入时只读核查已登记的动作。未取得可信终态时保留待确认结果。
export async function reconcileDesktopElementAction(query: AgentTool | undefined, callID: string, args: Arguments,
  signal?: AbortSignal, update?: Parameters<AgentTool['execute']>[3]): Promise<AgentToolResult<unknown> | undefined> {
  if (!query || signal?.aborted) return undefined
  const timeout = AbortSignal.timeout(3000)
  const querySignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    const receipt = await query.execute(callID, elementReceiptArguments(args), querySignal, update)
    if (!isMCPToolDetails(receipt.details) || receipt.details.result.isError) return undefined
    const output = receipt.details.result.structuredContent
    if (!isRecord(output) || output.error) return undefined
    const operation = readDesktopElementReceipt(desktopElementReceiptTool, output)
    if (operation?.requestID && operation.requestID === args.client_request_id && !operation.pending && operation.delivery) return receipt
  } catch { /* 查询失败不覆盖原操作的待确认状态。 */ }
  return undefined
}
