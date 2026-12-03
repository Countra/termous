import { isRecord } from './validation.ts'

export const desktopElementActionTool = 'termous.desktops.elements.action'
export const desktopElementReceiptTool = 'termous.desktops.elements.operations.get'
export const desktopOperationTool = 'termous.desktops.operations.get'

const deliveries = new Set(['confirmed', 'delivered', 'not_dispatched', 'uncertain'])

export function isDesktopElementReceiptTool(name: string) {
  return name === desktopElementActionTool || name === desktopElementReceiptTool || name === desktopOperationTool
}

export function readDesktopElementReceipt(name: string, data: Record<string, unknown>) {
  const receipt = data.element_operation
  if (!isDesktopElementReceiptTool(name) || !isRecord(receipt)) return undefined
  const { client_request_id, pending, delivery, reason } = receipt
  if (pending !== undefined && typeof pending !== 'boolean') return undefined
  return {
    requestID: typeof client_request_id === 'string' ? client_request_id : undefined,
    pending: pending === true,
    delivery: typeof delivery === 'string' && deliveries.has(delivery) ? delivery : undefined,
    reason: typeof reason === 'string' ? reason.slice(0, 128) : undefined,
  }
}

export function desktopElementFailureCode(receipt: ReturnType<typeof readDesktopElementReceipt>) {
  if (!receipt || receipt.pending) return undefined
  if (receipt.delivery === 'uncertain') return 'desktop_input_uncertain'
  if (receipt.delivery === 'not_dispatched') return receipt.reason || 'operation_failed'
}
