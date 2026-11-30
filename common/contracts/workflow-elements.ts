import { isHostDesktopTarget, type HostDesktopTarget } from './desktop-target.ts'

export interface ElementSelector {
  role: string
  name: string
  native_id?: string
}

export const elementActionKinds = [
  'click', 'set_value', 'clear', 'select', 'check', 'uncheck', 'toggle', 'expand', 'collapse', 'scroll', 'scroll_to',
] as const
export type ElementActionKind = typeof elementActionKinds[number]

export const elementScrollDirections = ['up', 'down', 'left', 'right'] as const

export interface ElementAction {
  kind: ElementActionKind
  value?: string
  option?: string
  direction?: typeof elementScrollDirections[number]
  amount?: number
}

export interface ElementWrite {
  selector: ElementSelector
  value: string
  client_request_id: string
}

export type WorkflowElementRequest =
  | { operation: 'sources' }
  | { operation: 'open'; target: HostDesktopTarget }
  | { operation: 'close' | 'capture'; id: string }
  | { operation: 'inspect'; id: string; screenshot_id?: string }
  | { operation: 'resolve' | 'read'; id: string; selector: ElementSelector }
  | { operation: 'write'; id: string; input: ElementWrite }
  | { operation: 'receipt'; id: string; client_request_id: string }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128
const boundedText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 1024 * 1024 && !value.includes('\0') && new TextEncoder().encode(value).length <= 1024 * 1024
const fields = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key))
const selector = (value: unknown): value is ElementSelector => record(value) && fields(value, ['role', 'name', 'native_id']) &&
  boundedText(value.role) && value.role.length > 0 && boundedText(value.name) &&
  (value.native_id === undefined || boundedText(value.native_id)) && (value.name.length > 0 || Boolean(value.native_id?.trim()))

export function isWorkflowElementRequest(value: unknown): value is WorkflowElementRequest {
  if (!record(value)) return false
  if (value.operation === 'sources') return fields(value, ['operation'])
  if (value.operation === 'open') return fields(value, ['operation', 'target']) &&
    isHostDesktopTarget(value.target) && value.target.host.kind === 'window'
  if (!id(value.id)) return false
  switch (value.operation) {
    case 'close':
    case 'capture':
      return fields(value, ['operation', 'id'])
    case 'inspect':
      return fields(value, ['operation', 'id', 'screenshot_id']) && (value.screenshot_id === undefined || id(value.screenshot_id))
    case 'resolve':
    case 'read':
      return fields(value, ['operation', 'id', 'selector']) && selector(value.selector)
    case 'write': {
      const input = value.input
      return fields(value, ['operation', 'id', 'input']) && record(input) &&
        fields(input, ['selector', 'value', 'client_request_id']) && selector(input.selector) && input.selector.role === 'textfield' &&
        boundedText(input.value) && id(input.client_request_id)
    }
    case 'receipt':
      return fields(value, ['operation', 'id', 'client_request_id']) && id(value.client_request_id)
    default:
      return false
  }
}
