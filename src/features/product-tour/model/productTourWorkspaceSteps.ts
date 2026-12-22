import type { ProductTourStepBlueprint } from './productTourTypes.ts'

const notes = '[data-tour="notes-workspace"]'
const coding = '[data-tour="coding-agent-workspace"]'

export const productTourWorkspaceSteps: ProductTourStepBlueprint[] = [
  { id: 'terminalCompletion', route: 'workbench', element: '[data-tour="workbench-terminal"]', side: 'bottom', align: 'start' },
  {
    id: 'workbenchFiles', route: 'workbench',
    element: '[data-tour="workbench-tools"] [data-tour="workbench-files"]', fallbackElement: '[data-tour="workbench-tools"]',
    side: 'left', align: 'start',
  },
  {
    id: 'workbenchNotes', route: 'workbench',
    element: '[data-tour="workbench-tools"] [data-tour="workbench-notes"]', fallbackElement: '[data-tour="workbench-tools"]',
    side: 'left', align: 'start',
  },
  { id: 'globalSearch', element: '[data-tour="global-search"]', side: 'bottom', align: 'end' },
  {
    id: 'hostEnvironments', route: 'hosts', preparation: 'hostCatalog',
    element: '[data-active-view="catalog"] [data-tour="host-environments"]',
    fallbackElement: '[data-active-view="catalog"] [data-tour="hosts-add"]',
    side: 'bottom', align: 'end',
  },
  { id: 'workbenchStatus', route: 'workbench', element: '[data-tour="workbench-status"]', side: 'top', align: 'start' },
  { id: 'commandConsole', route: 'workbench', element: '[data-tour="command-console"]', side: 'top', align: 'end' },
  {
    id: 'commandEnvironment', route: 'workbench',
    element: '[data-tour="command-environment"]', fallbackElement: '[data-tour="command-console"]',
    side: 'top', align: 'start',
  },
  {
    id: 'filesClipboard', route: 'files',
    element: '[data-tour="files-workspace"] [data-shortcut-adapter="files-page"]', fallbackElement: '[data-tour="files-workspace"]',
  },
  {
    id: 'filesMountDirectory', route: 'files',
    element: '[data-tour="files-mount-directory"]', fallbackElement: '[data-tour="files-workspace"]',
  },
  {
    id: 'mountDevelopment', route: 'mounts',
    element: '[data-tour="mounts-create"]', fallbackElement: '[data-tour="mounts-overview"]',
    side: 'bottom', align: 'end',
  },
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
    id: 'codingAgentReceipts', route: 'coding-agent',
    element: `${coding} [data-tour="coding-agent-receipts"]`, fallbackElement: coding,
    side: 'bottom', align: 'end',
  },
  {
    id: 'codingAgentCrossDevice', route: 'coding-agent',
    element: '[data-tour="coding-agent-cross-device"], [data-tour="coding-agent-inbox"]',
    fallbackElement: coding,
    side: 'bottom', align: 'end',
  },
]
