import type { DesktopSnapshotMetadata } from '#entities/remote-desktop'
import type { HostDesktopSource, HostDesktopTarget, AnalysisGateway, WindowAnchor, WindowRule, WorkflowWindowTarget } from '#common/contracts'
import type { OCRParameters, OCRPreview, OCRQuery, OCRReportPage, OCRStepSummary, OCRTarget } from './ocr'
import type { ElementStep, ElementStepResult, WorkflowElementGateway } from './elements'
import type { Point, Preview, Region, Snapshot } from './snapshot'

export type { Point, Preview, Region, Snapshot } from './snapshot'
// 模板来源仅用于编辑器回显，不限制运行时的图像查找区域。
export interface TemplateSource { window_projection?: DesktopSnapshotMetadata['window_projection']; region: Region; reference_width: number; reference_height: number }
export interface ImageTarget {
  window_projection?: DesktopSnapshotMetadata['window_projection']
  asset_id: string
  template_source?: TemplateSource
  region?: Region
  reference_width?: number
  reference_height?: number
  scales?: number[]
  threshold?: number
  anchor?: Point
  offset: Point
}
export interface Target extends Partial<Point> {
  window_anchor?: WindowAnchor
  kind: 'point' | 'image' | 'ocr'
  reference_width?: number
  reference_height?: number
  image?: ImageTarget
  ocr?: OCRTarget
}
export interface Action {
  button?: string; count?: number; delta?: number; horizontal?: boolean
  points?: Point[]; duration_ms?: number; code?: string; codes?: string[]
  text?: string; width?: number; height?: number
}
export const stepKinds = ['pointer.click', 'pointer.move', 'pointer.scroll', 'pointer.drag', 'keyboard.key', 'keyboard.shortcut', 'keyboard.text', 'clipboard.set_text', 'resize', 'capture', 'delay', 'image.wait', 'image.assert', 'ocr.read', 'ocr.wait', 'ocr.assert', 'if', 'repeat', 'breakpoint', 'element.read', 'element.action', 'window.scope', 'window.maximize', 'window.minimize', 'window.restore', 'window.activate'] as const
export type StepKind = typeof stepKinds[number]
export interface Step {
  id: string; name: string; kind: StepKind; disabled?: boolean; action: Action
  target?: Target; end_target?: Target; image?: ImageTarget; absent?: boolean
  ocr?: OCRQuery; poll_interval_ms?: number; stable_samples?: number
  element?: ElementStep
  window_rule?: WindowRule
  timeout_ms?: number; delay_ms?: number; iterations?: number
  bindings?: Record<string, string>; steps?: Step[]; else?: Step[]
}
export interface Parameter {
  id: string; name: string; type: 'string' | 'number' | 'boolean'
  sensitive?: boolean; default?: string | number | boolean
}
export interface Definition { schema_version: 1 | 2 | 3 | 4 | 5 | 6 | 7; parameters: Parameter[]; steps: Step[] }
export interface Author { origin: 'app' | 'mcp' | 'remote'; client_id?: string; client_name?: string; client_source?: 'external' | 'builtin_agent' | 'remote' }
export interface Script { origin?: Author['origin']; creator?: Author; id: string; name: string; description: string; tags: string[]; revision: number; created_at: string; updated_at: string }
export interface Version { author?: Author; name?: string; description?: string; tags?: string[]; script_id: string; number: number; definition: Definition; created_at: string }
export interface VersionSummary { number: number; author: Author; name: string; created_at: string; protected: boolean }
export interface VersionHistory {
  current: VersionSummary
  items: VersionSummary[]
  history_count: number
  history_limit: number | null
  protected_count: number | null
  next_before?: number
}
export interface SaveInput { expected_revision: number; name: string; description: string; tags: string[]; definition: Definition }
export interface Diagnostic { step_id?: string; field: string; code: string }
export interface Asset { id: string; run_id?: string; sha256: string; width: number; height: number; size: number; created_at: string }
export interface WorkflowChallenge {
  id: string
  kind: 'handoff' | 'unlock' | 'ssh_certificate' | 'certificate' | 'credentials' | 'vnc_credentials' | 'vnc_verification'
  fields?: ('username' | 'password' | 'target')[]
  fingerprint?: string; target?: string; expires_at?: string; revision: number
}
export interface Run {
  control_revision?: number
  pending?: WorkflowChallenge
  target?: HostDesktopTarget
  window_targets?: { scope_id: string; scope_name?: string; target: HostDesktopTarget; rule?: WindowRule; mode: 'window_read' | 'window_write' | 'window_observe' | 'window_control' }[]
  window_scope_id?: string
  origin?: Author['origin']; initiator?: Author
  id: string; script_id: string; version: number; name: string; state: string; phase: string
  mode?: 'window_read' | 'window_write' | 'window_observe' | 'window_control'
  session_id?: string; target_name?: string; protocol?: string; step_id?: string
  executed: number; assertions: number; revision: number; error_code?: string; cleanup_error?: string
  started_at: string; finished_at?: string
}
export interface StepResult {
  window?: { status: string; before: WindowPresentation; after: WindowPresentation; reason?: string }
  ocr?: OCRStepSummary
  element?: ElementStepResult
  run_id: string; index: number; step_id: string; occurrence: string; kind: StepKind; state: string
  window_scope_id?: string
  error_code?: string; asset_id?: string; evidence_cleared?: boolean; started_at: string; finished_at?: string
}
interface WindowPresentation { state?: 'normal' | 'maximized' | 'minimized' | ''; foreground: boolean }
export interface StartInput {
  interactive?: boolean
  target?: HostDesktopTarget
  window_targets?: WorkflowWindowTarget[]
  script_id: string; version: number; request_id: string; session_id?: string; connection_generation?: number
  profile_id?: string; keep_connection?: boolean; takeover: boolean; debug: boolean
  parameters: Record<string, string | number | boolean>
}
export type PreviewCommand = PreviewStepInput | { client_request_id: string; release: string }
export interface PreviewStepInput {
  confirmation?: string
  client_request_id: string
  schema_version: number
  step: Step
  parameters?: Parameter[]
  values?: StartInput['parameters']
}
export interface PreviewStepResult {
  state: 'accepted' | 'not_dispatched' | 'uncertain' | 'awaiting_confirmation' | 'released'
  confirmation?: string
  impact?: 'viewer' | 'control'
  hold_ms?: number
  error_code?: string
  cleanup_error?: string
}
export interface Candidate extends Region { score: number; scale: number }
export interface Located { capture: { metadata: DesktopSnapshotMetadata }; result: { state: string; candidates: Candidate[] }; image: Blob }

export interface WorkflowGateway extends AnalysisGateway {
  remote?: { manage: boolean; receipt(id: string): Promise<Run> }
  elements?: WorkflowElementGateway
  list(signal?: AbortSignal): Promise<Script[]>
  get(id: string, signal?: AbortSignal): Promise<{ script: Script; version: Version }>
  save(id: string | undefined, input: SaveInput, operationID?: string): Promise<Script>
  remove(id: string, revision: number): Promise<void>
  versionHistory(id: string, before?: number, signal?: AbortSignal): Promise<VersionHistory>
  version(id: string, number: number, signal?: AbortSignal): Promise<Version>
  deleteVersions(id: string, expectedRevision: number, versions: number[]): Promise<{ deleted_versions: number[] }>
  restore(id: string, version: number, expectedRevision: number): Promise<Script>
  validate(definition: Definition): Promise<Diagnostic[]>
  upload(file: Blob): Promise<Asset>
  asset(id: string, signal?: AbortSignal): Promise<Blob>
  hostSources?(signal?: AbortSignal): Promise<HostDesktopSource[]>
  openPreview(session: string, generation: number, target?: HostDesktopTarget): Promise<Preview>
  closePreview(id: string): Promise<void>
  restorePreviewWindow?(id: string, signal?: AbortSignal): Promise<void>
  executePreviewStep?(id: string, input: PreviewCommand, signal?: AbortSignal): Promise<PreviewStepResult>
  capture(id: string, signal?: AbortSignal, windowScene?: boolean): Promise<Snapshot>
  windowPoint?(id: string, screenshot: string, point: Point & { window_anchor?: WindowAnchor }, signal?: AbortSignal): Promise<Target>
  match(id: string, target: ImageTarget, signal?: AbortSignal): Promise<Located>
  ocrDefaults(signal?: AbortSignal): Promise<OCRParameters>
  previewOCR(id: string, query: OCRQuery, signal?: AbortSignal): Promise<OCRPreview>
  ocrReport(id: string, index: number, offset?: number, limit?: number, signal?: AbortSignal): Promise<OCRReportPage>
  listRuns(signal?: AbortSignal): Promise<Run[]>
  run(id: string, signal?: AbortSignal): Promise<{ run: Run; steps: StepResult[] }>
  runDefinition(id: string, signal?: AbortSignal): Promise<Definition>
  start(input: StartInput): Promise<Run>
  control(id: string, requestID: string, action: 'pause' | 'resume' | 'step' | 'cancel' | 'handoff'): Promise<Run>
  eventsURL(): string
}
