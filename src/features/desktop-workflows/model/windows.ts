import type { HostDesktopTarget, WindowRule, WorkflowWindowSelection } from '#common/contracts'
import type { Definition, Step, StepKind } from '#entities/desktop-workflow'
import { isElementStep } from './elements/steps'
import { editStep, findStep, insertStep, maxWorkflowStepDepth, stepTreeDepth } from './steps'
import type { WorkflowState } from './workspace/types'

export const legacyWindowScope = 'legacy_window'

export function isWindowObservation(kind: StepKind) {
  return kind === 'capture' || kind === 'if' || kind.startsWith('image.') || kind.startsWith('ocr.')
}

export function isWindowAction(kind: StepKind) {
  return kind.startsWith('window.') && kind !== 'window.scope'
}

export function hasWindowActivation(steps: readonly Step[]): boolean {
  return steps.some(step => !step.disabled && (
    step.kind === 'window.activate' || hasWindowActivation(step.steps ?? []) || hasWindowActivation(step.else ?? [])
  ))
}

export function stepAllowedInWindow(kind: StepKind, inside: boolean, mixed = false) {
  if (kind === 'window.scope') return !inside
  if (mixed) {
    if (isWindowAction(kind) || isElementStep(kind)) return inside
    return !inside || kind !== 'resize' && kind !== 'clipboard.set_text'
  }
  if (kind === 'delay' || kind === 'repeat' || kind === 'breakpoint') return true
  return inside && (isElementStep(kind) || isWindowObservation(kind))
}

export function hasWindowStepConflict(steps: Step[], inside = false, mixed = false): boolean {
  return steps.some(step => {
    if (step.disabled) return false
    if (!stepAllowedInWindow(step.kind, inside, mixed)) return true
    const scoped = inside || step.kind === 'window.scope'
    return hasWindowStepConflict(step.steps ?? [], scoped, mixed) || hasWindowStepConflict(step.else ?? [], scoped, mixed)
  })
}

export function windowScopeForStep(steps: Step[], id?: string): Step | undefined {
  const visit = (branch: Step[], scope?: Step): Step | undefined => {
    for (const step of branch) {
      const nearest = step.kind === 'window.scope' ? step : scope
      if (step.id === id) return nearest
      const child = visit(step.steps ?? [], nearest) ?? visit(step.else ?? [], nearest)
      if (child) return child
    }
  }
  return id ? visit(steps) : undefined
}

export function requiredWindows(definition: Definition) {
  const groups: { step: Step; mode?: 'window_observe' | 'window_read' | 'window_write' | 'window_control' }[] = []
  const visit = (branch: Step[], active?: typeof groups[number]) => {
    for (const step of branch) {
      if (step.disabled) continue
      if (step.kind === 'window.scope') {
        const scope = { step }
        groups.push(scope)
        visit(step.steps ?? [], scope)
        continue
      }
      if (active) {
        if (step.kind === 'element.set_value' || step.kind === 'element.action') active.mode = 'window_write'
        else if (step.kind === 'element.read' && active.mode !== 'window_write') active.mode = active.mode === 'window_control' ? 'window_write' : 'window_read'
        else if (definition.schema_version === 6 && (isWindowAction(step.kind) || step.kind.startsWith('pointer.') || step.kind.startsWith('keyboard.'))) {
          if (active.mode !== 'window_write') active.mode = active.mode === 'window_read' ? 'window_write' : 'window_control'
        }
        else if (isWindowObservation(step.kind) && !active.mode) active.mode = 'window_observe'
      }
      visit(step.steps ?? [], active)
      visit(step.else ?? [], active)
    }
  }
  visit(definition.steps)
  return groups.filter(group => group.mode !== undefined)
}

export function windowGroups(steps: Step[], depth = 1): { step: Step; depth: number }[] {
  return steps.flatMap(step => [
    ...(step.kind === 'window.scope' ? [{ step, depth }] : []),
    ...windowGroups(step.steps ?? [], depth + 1),
    ...windowGroups(step.else ?? [], depth + 1),
  ])
}

export function hasNestedWindowGroup(steps: Step[], inside = false): boolean {
  return steps.some(step => {
    const isGroup = step.kind === 'window.scope'
    const scoped = inside || isGroup
    return inside && isGroup || hasNestedWindowGroup(step.steps ?? [], scoped) || hasNestedWindowGroup(step.else ?? [], scoped)
  })
}

export function canMoveToWindow(step: Step, groupDepth: number, mixed = false): boolean {
  return stepAllowedInWindow(step.kind, true, mixed) && !hasNestedWindowGroup([step], true) &&
    !hasWindowStepConflict([step], true, mixed) && groupDepth + stepTreeDepth([step]) <= maxWorkflowStepDepth
}

export function moveToWindow(steps: Step[], stepID: string, scopeID: string, mixed = false): Step[] {
  const step = findStep(steps, stepID)
  const target = windowGroups(steps).find(group => group.step.id === scopeID)
  if (!step || !target || !canMoveToWindow(step, target.depth, mixed) ||
    windowScopeForStep(steps, stepID)?.id === scopeID) return steps
  return insertStep(editStep(steps, stepID, () => undefined), step, scopeID)
}

export function rememberedWindows(state: Pick<WorkflowState, 'draft' | 'windowSelections'>): Record<string, HostDesktopTarget> | undefined {
  return state.windowSelections?.editingID === state.draft?.editingID ? state.windowSelections?.targets : undefined
}

export function windowSelectionFor(windows: Record<string, HostDesktopTarget> | undefined, scopeID: string) {
  return windows && Object.prototype.hasOwnProperty.call(windows, scopeID) ? windows[scopeID] : undefined
}

export function applyWindowSelection(state: WorkflowState, { editingID, scopeID, target, rule }: WorkflowWindowSelection):
  Partial<Pick<WorkflowState, 'windowSelections' | 'draft' | 'dirty'>> | undefined {
  const { draft } = state
  if (!draft || draft.editingID !== editingID) return
  const group = findStep(draft.definition.steps, scopeID)
  if (group?.kind !== 'window.scope' && scopeID !== legacyWindowScope) return
  const targets = target ? { ...rememberedWindows(state), [scopeID]: target } : { ...rememberedWindows(state) }
  if (!target) delete targets[scopeID]
  const windowSelections = { editingID, targets }
  const nextRule = rule ?? undefined
  if (group?.kind !== 'window.scope' || rule === undefined || sameWindowRule(group.window_rule, nextRule)) return { windowSelections }
  const definition = { ...draft.definition, steps: editStep(draft.definition.steps, scopeID, step => ({ ...step, window_rule: nextRule })) }
  return { windowSelections, draft: { ...draft, definition }, dirty: true }
}

function sameWindowRule(left?: WindowRule, right?: WindowRule) {
  return left?.application_id === right?.application_id && left?.title_match === right?.title_match &&
    (left?.title ?? '') === (right?.title ?? '') && !!left?.ignore_case === !!right?.ignore_case
}
