import type { ElementAction, ElementActionKind } from '#common/contracts'
import type { Definition, Step, StepKind } from '#entities/desktop-workflow'

export const isElementStep = (kind: StepKind) => kind === 'element.read' || kind === 'element.set_value' || kind === 'element.action'

function minimumSchemaVersion(steps: Step[]): 2 | 3 | 4 | 5 {
  let version: 2 | 3 | 4 | 5 = 2
  for (const step of steps) {
    const children = minimumSchemaVersion(step.steps ?? [])
    const otherwise = minimumSchemaVersion(step.else ?? [])
    if (step.kind === 'window.scope' || children === 5 || otherwise === 5) return 5
    if (step.kind === 'element.action' || children === 4 || otherwise === 4) version = 4
    else if (version < 3 && (isElementStep(step.kind) || children === 3 || otherwise === 3)) version = 3
  }
  return version
}

function needsWindowScene(steps: Step[]): boolean {
  return steps.some(step => {
    const images = [step.image, step.target?.image, step.end_target?.image]
    const text = [step.ocr, step.target?.ocr, step.end_target?.ocr]
    return !!step.target?.window_anchor || !!step.end_target?.window_anchor
      || images.some(image => image?.window_projection || image?.template_source?.window_projection)
      || text.some(query => query?.window_projection)
      || needsWindowScene(step.steps ?? []) || needsWindowScene(step.else ?? [])
  })
}

export function workflowDefinitionForEdit(definition: Definition): Definition {
  if (definition.schema_version >= 6) return needsWindowScene(definition.steps) ? { ...definition, schema_version: 7 } : definition
  return { ...definition, schema_version: minimumSchemaVersion(definition.steps) }
}

function requiresTextRole(kind?: ElementActionKind): boolean {
  return kind === 'set_value' || kind === 'clear'
}

export function elementStepRequiresText(step: Step): boolean {
  return step.kind === 'element.set_value' || step.kind === 'element.action' && requiresTextRole(step.element?.action?.kind)
}

export function changeElementActionKind(step: Step, kind: ElementActionKind): Step {
  if (step.element?.action?.kind === kind) return step
  let selector = step.element?.selector ?? { role: '', name: '' }
  if (requiresTextRole(kind)) {
    selector = selector.role && selector.role !== 'textfield'
      ? { role: 'textfield', name: '' }
      : { ...selector, role: 'textfield' }
  }
  const action: ElementAction = kind === 'scroll' ? { kind, direction: 'down' } : { kind }
  const bindings = { ...step.bindings }
  delete bindings.element_value
  delete bindings.element_option
  return { ...step, bindings, element: { selector, action } }
}

export function elementActionBindingField(step: Step): 'element_value' | 'element_option' | undefined {
  if (step.kind !== 'element.action') return undefined
  switch (step.element?.action?.kind) {
    case 'set_value': return 'element_value'
    case 'select': return 'element_option'
  }
}

export function bindElementActionArgument(step: Step, field: string): Step {
  const element = step.element
  if (!element?.action || field !== elementActionBindingField(step)) return step
  const argument = field === 'element_value' ? 'value' : 'option'
  return { ...step, element: { ...element, action: { ...element.action, [argument]: undefined } } }
}

export function elementRunRequirements(steps: Step[]) {
  let reads = false
  let writes = false
  let conflictingStep: Step | undefined
  const visit = (branch: Step[]) => {
    for (const step of branch) {
      if (step.disabled) continue
      if (step.kind === 'element.read') reads = true
      if (step.kind === 'element.set_value' || step.kind === 'element.action') writes = true
      if (!conflictingStep && (step.kind.startsWith('pointer.') || step.kind.startsWith('keyboard.') ||
        step.kind === 'resize' || step.kind === 'clipboard.set_text')) conflictingStep = step
      if (step.steps) visit(step.steps)
      if (step.else) visit(step.else)
    }
  }
  visit(steps)
  return { window: reads || writes, writes, conflictingStep }
}
