import type { Definition, Step, StepKind } from '#entities/desktop-workflow'

export const isElementStep = (kind: StepKind) => kind === 'element.read' || kind === 'element.set_value'

function containsElement(steps: Step[]): boolean {
  return steps.some(step => isElementStep(step.kind) || containsElement(step.steps ?? []) || containsElement(step.else ?? []))
}

export function workflowDefinitionForEdit(definition: Definition): Definition {
  return { ...definition, schema_version: containsElement(definition.steps) ? 3 : 2 }
}

export function elementRunRequirements(steps: Step[]) {
  let reads = false
  let writes = false
  let conflictingStep: Step | undefined
  const visit = (branch: Step[]) => {
    for (const step of branch) {
      if (step.disabled) continue
      if (step.kind === 'element.read') reads = true
      if (step.kind === 'element.set_value') writes = true
      if (!conflictingStep && (step.kind.startsWith('pointer.') || step.kind.startsWith('keyboard.') ||
        step.kind === 'resize' || step.kind === 'clipboard.set_text')) conflictingStep = step
      if (step.steps) visit(step.steps)
      if (step.else) visit(step.else)
    }
  }
  visit(steps)
  return { window: reads || writes, writes, conflictingStep }
}
