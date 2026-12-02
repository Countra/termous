import { isHostDesktopTarget, type HostDesktopTarget } from './desktop-target.ts'

export const windowTitleMatches = ['exact', 'contains', 'regex', 'any'] as const
export interface WindowRule {
  application_id: string
  title_match: typeof windowTitleMatches[number]
  title?: string
  ignore_case?: boolean
}
export interface WorkflowWindowTarget {
  scope_id: string
  target: HostDesktopTarget
  match_rule?: boolean
}
export interface WindowAnchor {
  key: string
  width: number
  height: number
  dpi: number
}
export interface WindowResolveQuery {
  scope_id: string
  rule?: WindowRule
  target?: HostDesktopTarget
  preferred?: HostDesktopTarget
}
export interface WindowCandidate {
  target: HostDesktopTarget
  application?: string
}
export interface WindowResolution {
  scope_id: string
  state: 'selected' | 'preferred' | 'matched' | 'ambiguous' | 'unavailable' | 'no_match' | 'invalid'
  selected?: WindowCandidate
  rule?: WindowRule
  candidates?: WindowCandidate[]
}
export interface WorkflowWindowSelection {
  editingID: string
  scopeID: string
  target?: HostDesktopTarget
  // 缺省时只记忆窗口。null 表示所选窗口无法生成规则，需要清除旧规则。
  rule?: WindowRule | null
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const scopeID = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
const hostWindow = (value: unknown) => isHostDesktopTarget(value) && value.host.kind === 'window'

export function isWindowAnchor(value: unknown): value is WindowAnchor {
  return record(value) && Object.keys(value).length === 4 && typeof value.key === 'string'
    && /^[0-9a-f]{16}$/i.test(value.key) && value.key !== '0000000000000000'
    && [value.width, value.height].every(size => typeof size === 'number' && Number.isInteger(size) && size > 0 && size <= 16384)
    && typeof value.dpi === 'number' && Number.isInteger(value.dpi) && value.dpi > 0 && value.dpi <= 65535
}

export function isWindowRule(value: unknown): value is WindowRule {
  return record(value) && typeof value.application_id === 'string' && value.application_id.length <= 512
    && windowTitleMatches.some(mode => value.title_match === mode)
    && (value.title === undefined || typeof value.title === 'string' && value.title.length <= 2048)
    && (value.ignore_case === undefined || typeof value.ignore_case === 'boolean')
}

export function isWindowResolveQuery(value: unknown): value is WindowResolveQuery {
  if (!record(value) || !scopeID(value.scope_id)) return false
  if (value.target !== undefined) return hostWindow(value.target) && value.rule === undefined && value.preferred === undefined
  return isWindowRule(value.rule) && (value.preferred === undefined || hostWindow(value.preferred))
}

export function isWorkflowWindowTarget(value: unknown): value is WorkflowWindowTarget {
  return record(value) && scopeID(value.scope_id) && hostWindow(value.target)
    && (value.match_rule === undefined || typeof value.match_rule === 'boolean')
}

export function isWorkflowWindowSelection(value: unknown): value is WorkflowWindowSelection {
  if (!record(value) || !scopeID(value.editingID) || !scopeID(value.scopeID)) return false
  if (value.target === undefined) return value.rule === undefined
  return hostWindow(value.target) && (value.rule === undefined || value.rule === null || isWindowRule(value.rule))
}
