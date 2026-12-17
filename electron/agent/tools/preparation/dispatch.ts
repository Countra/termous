import type { AgentTool, AgentToolResult } from '@earendil-works/pi-agent-core'
import { desktopElementActionTool, desktopElementReceiptTool, desktopOperationTool, readDesktopElementReceipt } from '../../contracts/desktopElementTools.ts'
import { isMCPToolDetails } from '../../contracts/mcpTools.ts'
import { isRecord } from '../../contracts/validation.ts'
import type { Arguments, PreparedCall } from './contracts.ts'

const desktopInput = /^termous\.desktops\.(?:pointer\.(?:move|click|click_current|scroll|drag)|keyboard\.(?:key|shortcut|text)|clipboard\.set_text|resize|windows\.action)$/u

export function isDesktopInput(name: string) { return desktopInput.test(name) }

export function storedDesktopReceipt(name: string, original: PreparedCall): AgentToolResult<unknown> | undefined {
  let output: Arguments
  let isError = false
  if (original.tool_name === desktopElementActionTool) {
    output = { element_operation: original.element_operation_result }
    const receipt = readDesktopElementReceipt(original.tool_name, output)
    if (receipt?.requestID !== original.request_id || receipt.pending || !receipt.delivery) return undefined
  } else {
    const operation = original.operation_result
    if (operation?.client_request_id !== original.request_id || !['accepted', 'failed', 'uncertain'].includes(String(operation.state))) return undefined
    output = { operation }
    isError = operation.state !== 'accepted'
  }
  const content = [{ type: 'text' as const, text: JSON.stringify(output) }]
  return { content, details: { kind: 'mcp', originalToolName: name, result: { content, structuredContent: output, isError } } }
}

// 传输异常不能证明未执行；只提供原操作查询，不自动重发或泄露底层异常正文。
export function unconfirmedDispatch(name: string, callID: string, args: Arguments, unifiedReceipt = false): AgentToolResult<unknown> {
  const batch = name === 'termous.desktops.execute'
  const element = name === desktopElementActionTool
  const input = batch || element || isDesktopInput(name)
  const recovery = element && !unifiedReceipt ? { kind: 'query_operation', tool: desktopElementReceiptTool, arguments: operationArguments(args) }
    : input ? { kind: 'query_operation', tool: batch ? 'termous.desktops.executions.get' : desktopOperationTool, arguments: { tool_call_id: callID } }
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

function operationArguments(args: Arguments, element = false) {
  return { attachment_id: args.attachment_id, client_request_id: args.client_request_id, ...(element ? { operation_kind: 'element' } : {}) }
}

// 响应丢失或重入时只读核查已登记的动作。未取得可信终态时保留待确认结果。
export async function reconcileDesktopAction(query: AgentTool | undefined, name: string, unifiedReceipt: boolean, callID: string, args: Arguments,
  signal?: AbortSignal, update?: Parameters<AgentTool['execute']>[3]): Promise<AgentToolResult<unknown> | undefined> {
  if (!query || signal?.aborted) return undefined
  const timeout = AbortSignal.timeout(3000)
  const querySignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    const element = name === desktopElementActionTool
    const receipt = await query.execute(callID, operationArguments(args, element && unifiedReceipt), querySignal, update)
    if (!isMCPToolDetails(receipt.details)) return undefined
    const output = receipt.details.result.structuredContent
    if (!isRecord(output) || output.error) return undefined
    if (element) {
      const operation = readDesktopElementReceipt(name, output)
      if (operation?.requestID && operation.requestID === args.client_request_id
        && ((!operation.pending && operation.delivery) || unifiedReceipt && operation.pending)) return receipt
    } else if (isRecord(output.operation) && output.operation.client_request_id === args.client_request_id
      && ['running', 'accepted', 'failed', 'uncertain'].includes(String(output.operation.state))) return receipt
  } catch { /* 查询失败不覆盖原操作的待确认状态。 */ }
  return undefined
}
