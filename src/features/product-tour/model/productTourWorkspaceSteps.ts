import type { ProductTourStepBlueprint } from './productTourTypes.ts'

const notes = '[data-tour="notes-workspace"]'
const coding = '[data-tour="coding-agent-workspace"]'

export const productTourWorkspaceSteps: ProductTourStepBlueprint[] = [
  { id: 'globalSearch', element: '[data-tour="global-search"]', side: 'bottom', align: 'end' },
  {
    id: 'notesLibrary', route: 'notes',
    element: '[data-tour="notes-sidebar"]', fallbackElement: '[data-tour="notes-sidebar-toggle"]',
    side: 'right', align: 'start',
  },
  {
    id: 'noteEditing', route: 'notes',
    element: `${notes} [data-tour="note-editor-toolbar"]`, fallbackElement: notes,
    side: 'bottom', align: 'start',
  },
  {
    id: 'noteForwarding', route: 'notes',
    element: `${notes} [data-tour="note-editor-insert"]`, fallbackElement: notes,
    side: 'bottom', align: 'end',
  },
  {
    id: 'codingAgent', route: 'coding-agent',
    element: `${coding} [data-tour="coding-agent-local"]`, fallbackElement: coding,
  },
  {
    id: 'codingAgentSessions', route: 'coding-agent',
    element: `${coding} [data-tour="coding-agent-sessions"]`, fallbackElement: coding,
    side: 'right', align: 'start',
  },
  {
    id: 'codingAgentMessages', route: 'coding-agent',
    element: `${coding} [data-tour="coding-agent-composer"]`, fallbackElement: coding,
    side: 'top', align: 'start',
  },
  {
    id: 'codingAgentCrossDevice', route: 'coding-agent',
    element: '[data-tour="coding-agent-cross-device"], [data-tour="coding-agent-inbox"]',
    fallbackElement: coding,
    side: 'bottom', align: 'end',
  },
]
