import type { HostDesktopSource, HostDesktopTarget, AnalysisGateway, AnalysisPresentation, WorkflowEditorPanels, WorkflowHistoryCommand, WorkflowWindowSelection, WorkflowWindowTarget } from '#common/contracts'
import type { Definition, Diagnostic, Preview, Run, Script, StartInput, StepResult, WorkflowGateway } from '#entities/desktop-workflow'
import type { RemoteDesktopAccessProfile, RemoteDesktopSession } from '#entities/remote-desktop'
import type { WorkflowTarget } from '../target'
import type { AIRuntimeStatus } from '#entities/ai-runtime'
import type { ExchangeCommand, ExchangeState } from '../exchange/types'
import type { WorkflowFailure } from '../failure'
import type { WorkflowHistoryState } from '../history/WorkflowHistoryController'
export { workflowFailure, type WorkflowFailure } from '../failure'

export interface WorkflowDraft { editingID: string; script?: Script; name: string; description: string; tags: string[]; definition: Definition }
export type WorkflowNotice = { id: string } & (
  | { kind: 'error'; error: WorkflowFailure }
  | { kind: 'validation'; editor: string; diagnostics: Diagnostic[] }
)
export interface WorkflowReportExpansion { runID: string; allExpanded: boolean; exceptions: string[] }
export interface WorkflowPresentation {
  analysis?: AnalysisPresentation
  catalogCollapsed?: boolean
  catalogWidth?: number
  chainCollapsed?: boolean
  editorPanels?: WorkflowEditorPanels
  propertiesVisible: boolean
  foldedSteps?: string[]
  queries: { scripts: string; runs: string }
  runFilter: 'all' | 'active'
  reportExpansion?: WorkflowReportExpansion
}
export type WorkflowSession = Pick<RemoteDesktopSession, 'id' | 'profile_name' | 'protocol' | 'connection_generation' | 'status'> & Partial<Pick<RemoteDesktopSession, 'host_name'>>
export type WorkflowProfile = Pick<RemoteDesktopAccessProfile, 'id' | 'name' | 'protocol'>
export interface TrialHold { request: string; ms: number; until: number }
export type EditorPreview = Preview & { hold?: TrialHold }
export type WorkflowMediaGateway = Pick<WorkflowGateway, 'openPreview' | 'closePreview' | 'restorePreviewWindow' | 'executePreviewStep' | 'capture' | 'windowPoint' | 'match' | 'upload' | 'asset' | 'ocrDefaults' | 'previewOCR' | 'ocrReport'> & AnalysisGateway & {
  openEditorPreview?: (session: string, generation: number, editor: string) => Promise<EditorPreview>
  isTrialHeld?: (request: string) => boolean
  elements?: WorkflowGateway['elements']
  runtimeStatus?: () => Promise<Pick<AIRuntimeStatus, 'service'>>
  warmupRuntime?: () => Promise<void>
  openRuntimeSettings?: () => Promise<void>
  importAsset?: (id: string, hash: string, signal?: AbortSignal) => Promise<Blob>
}
export interface WorkflowLaunch {
  script: Script; definition: Definition; target: WorkflowTarget; debug: boolean
  takeover: boolean; keep: boolean; parameters: StartInput['parameters']
  busy: boolean; request?: StartInput; error?: WorkflowFailure
  windowTargets?: WorkflowWindowTarget[]
  preferredWindows?: Record<string, HostDesktopTarget>
}
export interface WorkflowReport {
  value?: { run: Run; steps: StepResult[] }; error?: WorkflowFailure; busy: boolean; loading: boolean
  definition?: { runID: string; status: 'loading' | 'ready' | 'unavailable' | 'failed'; value?: Definition }
}
export interface WorkflowExecutionState { launch?: WorkflowLaunch; report: WorkflowReport }
export interface WorkflowState {
  exchange?: ExchangeState
  draft?: WorkflowDraft; dirty: boolean; view: 'scripts' | 'runs'; selected?: string; selectedRun?: string
  loadingScriptID?: string
  notice?: WorkflowNotice; busy: boolean; history?: WorkflowHistoryState; chosenTarget?: WorkflowTarget
  windowSelections?: { editingID: string; targets: Record<string, HostDesktopTarget> }
  presentation: WorkflowPresentation
}
export type SourceLoadStatus = 'loading' | 'ready' | 'failed'
export type WorkflowCatalogStatus = Record<WorkflowState['view'], SourceLoadStatus>
export interface WorkflowEnvironment {
  hostSources?: HostDesktopSource[]
  hostSourceStatus?: SourceLoadStatus
  sessions: WorkflowSession[]
  sessionStatus?: SourceLoadStatus
  profiles: WorkflowProfile[]
  activeSessionId?: string
}
export interface WorkflowActions {
  exchange?: (command: ExchangeCommand) => Promise<void>
  create: (name: string) => void
  load: (id: string) => Promise<boolean>
  change: (patch: Partial<Pick<WorkflowDraft, 'name' | 'description' | 'tags' | 'definition'>>) => void
  selectStep: (id?: string) => void
  target: (target: WorkflowTarget) => void
  windowSelection: (selection: WorkflowWindowSelection) => void
  view: (view: 'scripts' | 'runs') => void
  showRun: (id: string) => void
  save: () => Promise<void>
  validate: () => Promise<void>
  history: () => Promise<void>
  historyCommand: (command: WorkflowHistoryCommand) => Promise<void>
  remove: () => Promise<void>
  copy: (name: string) => void
  openRun: (debug: boolean) => void
  closeRun: () => void
  changeRun: (patch: Partial<Pick<WorkflowLaunch, 'takeover' | 'keep' | 'parameters' | 'windowTargets'>>) => void
  start: () => Promise<void>
  control: (action: 'pause' | 'resume' | 'step' | 'cancel' | 'handoff') => Promise<void>
  refresh: () => void
  refreshReport: () => Promise<void>
  viewDesktop: (session: string) => Promise<void>
  dismissNotice: (id: string) => void
  presentation: (patch: Partial<WorkflowPresentation>) => void
}
export interface WorkflowSurfaceModel {
  state: WorkflowState; execution: WorkflowExecutionState; environment: WorkflowEnvironment
  scripts: Script[]; runs: Run[]; loading: boolean; dataError?: WorkflowFailure
  catalogStatus?: WorkflowCatalogStatus
  target: WorkflowTarget; actions: WorkflowActions
}
