import { isHostDesktopTarget, type HostDesktopTarget } from './desktop-target.ts'
import { isAnalysisMediaRequest, type AnalysisMediaRequest } from './analysis-media.ts'
import { isWorkflowOCRQuery, type WorkflowOCRQuery } from './workflow-ocr.ts'
import { isWorkflowCatalogWidth, isWorkflowEditorPanels } from './workflow-layout.ts'
import { analysisPanelLimits } from './screen-analysis-records.ts'
import { isWorkflowElementRequest, type WorkflowElementRequest } from './workflow-elements.ts'
import { isWorkflowHistoryCommand } from './workflow-history.ts'
import { isWindowAnchor, isWindowResolveQuery, isWindowRule, isWorkflowWindowSelection, isWorkflowWindowTarget, type WindowAnchor, type WindowResolveQuery } from './workflow-windows.ts'

export const workflowDetachedActions = [
  'exchange',
  'create', 'load', 'change', 'selectStep', 'target', 'windowSelection', 'view', 'showRun', 'save', 'validate',
  'history', 'historyCommand', 'remove', 'copy', 'openRun', 'closeRun', 'changeRun',
  'start', 'control', 'refresh', 'refreshReport', 'viewDesktop', 'dismissNotice', 'presentation',
] as const
export type WorkflowDetachedAction = typeof workflowDetachedActions[number]
const noArgumentActions = new Set<WorkflowDetachedAction>([
  'save', 'validate', 'history', 'remove', 'closeRun', 'start', 'refresh', 'refreshReport',
])
export function isWorkflowDetachedNoArgumentAction(name: WorkflowDetachedAction) {
  return noArgumentActions.has(name)
}
export interface WorkflowDetachedCommand {
  name: WorkflowDetachedAction
  args: unknown[]
  owner?: string
  inputSequence?: number
}
export const workflowDetachedInputs = ['change', 'selectStep', 'target', 'windowSelection', 'view', 'changeRun', 'presentation'] as const
export const workflowMediaLimit = 32 * 1024 * 1024
export type WorkflowDetachedMedia =
  | { kind: 'elements'; request: WorkflowElementRequest }
  | { kind: 'window-rules'; id: string; windows: WindowResolveQuery[] }
  | { kind: 'window-rules-cancel'; id: string }
  | { kind: 'import-asset'; id: string; hash: string }
  | { kind: 'ocr-defaults' }
  | { kind: 'ocr-preview'; id: string; request: string; query: WorkflowOCRQuery }
  | { kind: 'ocr-cancel'; id: string; request: string }
  | { kind: 'ocr-report'; id: string; index: number; offset: number; limit: number }
  | { kind: 'runtime-status' }
  | { kind: 'runtime-warmup' }
  | { kind: 'runtime-settings' }
  | { kind: 'analysis'; request: AnalysisMediaRequest; read_id?: string }
  | { kind: 'analysis-read-cancel'; id: string }
  | { kind: 'open-host'; target: HostDesktopTarget }
  | { kind: 'open'; session: string; generation: number; editor?: string }
  | { kind: 'close' | 'asset'; id: string }
  | { kind: 'capture'; id: string; scene?: boolean }
  | { kind: 'window-point'; id: string; screenshot: string; x: number; y: number; window_anchor?: WindowAnchor }
  | { kind: 'restore-window'; id: string }
  | { kind: 'execute-step'; id: string; input: Record<string, unknown> }
  | { kind: 'match'; id: string; target: Record<string, unknown> }
  | { kind: 'upload'; bytes: ArrayBuffer; type: string }

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const id = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 200
const strings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string')
const fields = (value: Record<string, unknown>, allowed: string[]) => Object.keys(value).every(key => allowed.includes(key))

function definition(value: unknown): boolean {
  return record(value) && (value.schema_version === 1 || value.schema_version === 2 || value.schema_version === 3 || value.schema_version === 4 || value.schema_version === 5 || value.schema_version === 6 || value.schema_version === 7)
    && Array.isArray(value.parameters) && Array.isArray(value.steps)
    && value.parameters.every(item => record(item) && typeof item.id === 'string' && typeof item.name === 'string' && ['string', 'number', 'boolean'].includes(String(item.type)))
    && value.steps.every(step)
}
function step(value: unknown): boolean {
  return record(value) && typeof value.id === 'string' && typeof value.name === 'string' && typeof value.kind === 'string' && record(value.action)
    && (value.window_rule === undefined || value.kind === 'window.scope' && isWindowRule(value.window_rule))
    && (value.steps === undefined || Array.isArray(value.steps) && value.steps.every(step))
    && (value.else === undefined || Array.isArray(value.else) && value.else.every(step))
}

// 草稿允许暂时不满足业务校验；这里只限制消息形状、大小和深度，正式保存仍由 Core 校验。
function safeJSON(value: unknown, budget: { size: number }, depth = 0): boolean {
  if (depth > 40 || budget.size > 2 * 1024 * 1024) return false
  if (value === undefined || value === null || typeof value === 'boolean') { budget.size += 4; return true }
  if (typeof value === 'number') { budget.size += 16; return Number.isFinite(value) }
  if (typeof value === 'string') { budget.size += value.length * 2; return budget.size <= 2 * 1024 * 1024 }
  if (Array.isArray(value)) return value.length <= 2000 && value.every(item => safeJSON(item, budget, depth + 1))
  return record(value) && Object.keys(value).length <= 100 && Object.entries(value).every(([key, item]) =>
    !['__proto__', 'constructor', 'prototype'].includes(key) && safeJSON(key, budget, depth + 1) && safeJSON(item, budget, depth + 1))
}

export function isWorkflowDetachedCommand(value: unknown): value is WorkflowDetachedCommand {
  if (!record(value) || !workflowDetachedActions.includes(value.name as WorkflowDetachedAction) || !Array.isArray(value.args) || value.args.length > 1) return false
  if (value.owner !== undefined && !id(value.owner)) return false
  const input = (workflowDetachedInputs as readonly string[]).includes(String(value.name))
  if (input !== (value.inputSequence !== undefined) || input && (!Number.isSafeInteger(value.inputSequence) || Number(value.inputSequence) < 1)) return false
  if (!safeJSON(value.args, { size: 0 })) return false
  const [arg] = value.args
  switch (value.name) {
    case 'exchange': return record(arg) && (
      ['import', 'cancel', 'close', 'commit'].includes(String(arg.kind)) && fields(arg, ['kind'])
      || arg.kind === 'open-directory' && fields(arg, ['kind', 'location_id']) && typeof arg.location_id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(arg.location_id)
      || arg.kind === 'name' && fields(arg, ['kind', 'name']) && typeof arg.name === 'string' && arg.name.length <= 160
      || arg.kind === 'target' && fields(arg, ['kind', 'id']) && (arg.id === undefined || id(arg.id))
      || arg.kind === 'export' && fields(arg, ['kind', 'version', 'layout']) && ['zip', 'json', 'directory'].includes(String(arg.layout))
        && (arg.version === undefined || Number.isSafeInteger(arg.version) && Number(arg.version) > 0))
    case 'create': case 'copy': return value.args.length === 1 && typeof arg === 'string' && arg.length <= 240
    case 'load': case 'showRun': case 'viewDesktop': case 'dismissNotice': return value.args.length === 1 && id(arg)
    case 'selectStep': return value.args.length === 1 && (arg === undefined || id(arg))
    case 'view': return value.args.length === 1 && ['scripts', 'runs'].includes(String(arg))
    case 'control': return id(value.owner) && value.args.length === 1 && typeof arg === 'string' && ['pause', 'resume', 'step', 'cancel', 'handoff'].includes(arg)
    case 'openRun': return value.args.length === 1 && typeof arg === 'boolean'
    case 'historyCommand': return value.args.length === 1 && isWorkflowHistoryCommand(arg)
    case 'change': return record(arg) && fields(arg, ['name', 'description', 'tags', 'definition'])
      && (arg.name === undefined || typeof arg.name === 'string') && (arg.description === undefined || typeof arg.description === 'string')
      && (arg.tags === undefined || strings(arg.tags)) && (arg.definition === undefined || definition(arg.definition))
    case 'target': return record(arg) && ['session', 'profile', 'host'].includes(String(arg.mode)) && (arg.id === undefined || id(arg.id))
      && (arg.mode === 'host' ? arg.host === undefined || isHostDesktopTarget(arg.host) : arg.host === undefined)
      && (arg.connectionGeneration === undefined || Number.isSafeInteger(arg.connectionGeneration) && Number(arg.connectionGeneration) > 0)
    case 'windowSelection': return isWorkflowWindowSelection(arg)
    case 'changeRun': return record(arg) && fields(arg, ['takeover', 'keep', 'parameters', 'windowTargets'])
      && (arg.takeover === undefined || typeof arg.takeover === 'boolean') && (arg.keep === undefined || typeof arg.keep === 'boolean')
      && (arg.parameters === undefined || record(arg.parameters) && Object.values(arg.parameters).every(value => ['string', 'number', 'boolean'].includes(typeof value)))
      && (arg.windowTargets === undefined || Array.isArray(arg.windowTargets) && arg.windowTargets.length <= 256 && arg.windowTargets.every(isWorkflowWindowTarget))
    case 'presentation': return record(arg) && fields(arg, ['catalogCollapsed', 'catalogWidth', 'propertiesVisible', 'chainCollapsed', 'editorPanels', 'foldedSteps', 'queries', 'runFilter', 'reportExpansion', 'analysis'])
      && (arg.catalogWidth === undefined || isWorkflowCatalogWidth(arg.catalogWidth))
      && (arg.chainCollapsed === undefined || typeof arg.chainCollapsed === 'boolean')
      && (arg.editorPanels === undefined || isWorkflowEditorPanels(arg.editorPanels))
      && (arg.analysis === undefined || record(arg.analysis) && fields(arg.analysis, ['open', 'id', 'layer', 'filter', 'selected', 'history', 'view', 'panels', 'resultsVisible'])
        && (arg.analysis.resultsVisible === undefined || typeof arg.analysis.resultsVisible === 'boolean')
        && (arg.analysis.panels === undefined || record(arg.analysis.panels) && fields(arg.analysis.panels, ['historyWidth', 'resultsWidth'])
          && (['history', 'results'] as const).every(side => {
            const value = (arg.analysis as Record<string, unknown>).panels as Record<string, unknown>
            const width = value[`${side}Width`]
            return typeof width === 'number' && Number.isFinite(width) && width >= analysisPanelLimits[side].min && width <= analysisPanelLimits[side].max
          }))
        && typeof arg.analysis.open === 'boolean' && typeof arg.analysis.history === 'boolean' && ['elements', 'ocr'].includes(String(arg.analysis.layer))
        && (arg.analysis.id === undefined || id(arg.analysis.id)) && record(arg.analysis.filter)
        && isAnalysisMediaRequest({ operation: 'elements', id: 'presentation', query: arg.analysis.filter })
        && (arg.analysis.view === undefined || record(arg.analysis.view) && fields(arg.analysis.view, ['zoom', 'boxes', 'labelMode'])
          && (arg.analysis.view.labelMode === undefined || typeof arg.analysis.view.labelMode === 'string' && ['auto', 'all', 'none'].includes(arg.analysis.view.labelMode))
          && typeof arg.analysis.view.boxes === 'boolean' && (arg.analysis.view.zoom === 'fit' || typeof arg.analysis.view.zoom === 'number' && Number.isFinite(arg.analysis.view.zoom) && arg.analysis.view.zoom > 0 && arg.analysis.view.zoom <= 4))
        && (arg.analysis.selected === undefined || Number.isSafeInteger(arg.analysis.selected) && Number(arg.analysis.selected) >= 0 && Number(arg.analysis.selected) < 1300))
      && (arg.catalogCollapsed === undefined || typeof arg.catalogCollapsed === 'boolean') && (arg.propertiesVisible === undefined || typeof arg.propertiesVisible === 'boolean')
      && (arg.foldedSteps === undefined || strings(arg.foldedSteps)) && (arg.runFilter === undefined || ['all', 'active'].includes(String(arg.runFilter)))
      && (arg.queries === undefined || record(arg.queries) && fields(arg.queries, ['scripts', 'runs']) && typeof arg.queries.scripts === 'string' && typeof arg.queries.runs === 'string')
      && (arg.reportExpansion === undefined || record(arg.reportExpansion) && fields(arg.reportExpansion, ['runID', 'allExpanded', 'exceptions'])
        && id(arg.reportExpansion.runID) && typeof arg.reportExpansion.allExpanded === 'boolean' && strings(arg.reportExpansion.exceptions))
    default: return isWorkflowDetachedNoArgumentAction(value.name as WorkflowDetachedAction) && value.args.length === 0
  }
}

export function isWorkflowDetachedMedia(value: unknown): value is WorkflowDetachedMedia {
  if (!record(value)) return false
  if (value.kind === 'import-asset') return fields(value, ['kind', 'id', 'hash']) && id(value.id) && typeof value.hash === 'string' && /^[a-f0-9]{64}$/.test(value.hash)
  if (value.kind === 'ocr-defaults') return fields(value, ['kind'])
  if (value.kind === 'ocr-preview') return fields(value, ['kind','id','request','query']) && id(value.id) && id(value.request) && isWorkflowOCRQuery(value.query)
  if (value.kind === 'ocr-cancel') return fields(value, ['kind','id','request']) && id(value.id) && id(value.request)
  if (value.kind === 'ocr-report') return fields(value, ['kind','id','index','offset','limit']) && id(value.id) && Number.isSafeInteger(value.index) && Number(value.index) > 0 && Number.isSafeInteger(value.offset) && Number(value.offset) >= 0 && Number.isSafeInteger(value.limit) && Number(value.limit) >= 1 && Number(value.limit) <= 100
  if (value.kind === 'elements') return fields(value, ['kind', 'request']) && isWorkflowElementRequest(value.request)
  if (value.kind === 'window-rules') return fields(value, ['kind', 'id', 'windows']) && id(value.id) && Array.isArray(value.windows)
    && value.windows.length > 0 && value.windows.length <= 256 && value.windows.every(isWindowResolveQuery)
  if (value.kind === 'runtime-status' || value.kind === 'runtime-settings' || value.kind === 'runtime-warmup') return fields(value, ['kind'])
  if (value.kind === 'analysis-read-cancel' || value.kind === 'window-rules-cancel') return fields(value, ['kind', 'id']) && id(value.id)
  if (value.kind === 'analysis') return fields(value, ['kind', 'request', 'read_id']) && isAnalysisMediaRequest(value.request) && (value.read_id === undefined || id(value.read_id))
  if (value.kind === 'upload') return value.bytes instanceof ArrayBuffer && value.bytes.byteLength > 0
    && value.bytes.byteLength <= 8 * 1024 * 1024 && ['image/png', 'image/jpeg'].includes(String(value.type))
  if (value.kind === 'open-host') return fields(value, ['kind', 'target']) && isHostDesktopTarget(value.target)
  if (value.kind === 'restore-window') return fields(value, ['kind', 'id']) && id(value.id)
  if (value.kind === 'execute-step') {
    const input = value.input
    if (record(input) && input.release !== undefined) {
      return fields(value, ['kind', 'id', 'input']) && id(value.id) && fields(input, ['client_request_id', 'release']) && id(input.client_request_id) && id(input.release)
    }
    return fields(value, ['kind', 'id', 'input']) && id(value.id) && record(input) && safeJSON(input, { size: 0 })
      && fields(input, ['client_request_id', 'schema_version', 'step', 'parameters', 'values', 'confirmation'])
      && (input.confirmation === undefined || id(input.confirmation))
      && id(input.client_request_id) && Number.isInteger(input.schema_version) && record(input.step)
      && (input.step.steps === undefined || Array.isArray(input.step.steps) && !input.step.steps.length)
      && (input.step.else === undefined || Array.isArray(input.step.else) && !input.step.else.length) && step(input.step)
      && (input.parameters === undefined || Array.isArray(input.parameters) && input.parameters.length <= 64)
      && (input.values === undefined || record(input.values) && Object.values(input.values).every(item => ['string', 'number', 'boolean'].includes(typeof item)))
  }
  if (value.kind === 'open') return fields(value, ['kind', 'session', 'generation', 'editor']) && id(value.session)
    && Number.isSafeInteger(value.generation) && Number(value.generation) > 0 && (value.editor === undefined || id(value.editor))
  if (value.kind === 'capture') return fields(value, ['kind', 'id', 'scene']) && id(value.id) && (value.scene === undefined || typeof value.scene === 'boolean')
  if (value.kind === 'window-point') {
    return fields(value, ['kind', 'id', 'screenshot', 'x', 'y', 'window_anchor']) && id(value.id) && id(value.screenshot)
      && [value.x, value.y].every(n => Number.isInteger(n) && Number(n) >= 0 && Number(n) < 16384)
      && (value.window_anchor === undefined || isWindowAnchor(value.window_anchor))
  }
  if (['close', 'asset'].includes(String(value.kind))) return id(value.id)
  return value.kind === 'match' && id(value.id) && record(value.target) && safeJSON(value.target, { size: 0 })
}
