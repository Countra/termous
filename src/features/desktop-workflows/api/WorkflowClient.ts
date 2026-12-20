import type { Asset, Definition, Diagnostic, ImageTarget, Located, Preview, Run, SaveInput, Script, Snapshot, StartInput, StepResult, Target, Point, Version, VersionHistory, WorkflowGateway } from '#entities/desktop-workflow'
import type { DesktopSnapshotMetadata } from '#entities/remote-desktop'
import { TermousApiError } from '#shared/api'
import { ScreenAnalysisClient } from '#entities/screen-analysis'
import type { OCRParameters, OCRPreview, OCRQuery, OCRReportPage } from '#entities/desktop-workflow'
import type { PreviewCommand, PreviewStepResult, WorkflowElementGateway } from '#entities/desktop-workflow'
import type { HostDesktopSource, HostDesktopTarget, SettingsSnapshot, WindowAnchor } from '#common/contracts'
import { isWorkflowOCRQuery } from '#common/contracts'
import { decodeOCRPreview } from './ocrResponse'

const scripts = '/api/v1/desktop-workflows'
const runs = '/api/v1/desktop-workflow-runs'
const previews = '/api/v1/desktop-workflow-previews'
const elementPreviews = '/api/v1/desktop-workflow-element-previews'
const assets = '/api/v1/desktop-workflow-assets'
const key = encodeURIComponent

export class WorkflowClient extends ScreenAnalysisClient implements WorkflowGateway {
  readonly elements: WorkflowElementGateway = {
    sources: signal => this.request('/api/v1/desktops/sources?kind=window', { signal }),
    resolveWindows: (windows, signal) => this.request('/api/v1/desktop-workflow-window-targets/resolve', { method: 'POST', body: { windows }, timeoutMs: 15_000, signal }),
    open: target => this.request(elementPreviews, { method: 'POST', body: { target }, timeoutMs: 15_000 }),
    close: id => this.request(`${elementPreviews}/${key(id)}`, { method: 'DELETE' }),
    inspect: (id, screenshotID, signal) => this.request(
      `${elementPreviews}/${key(id)}/tree${screenshotID ? `?screenshot_id=${key(screenshotID)}` : ''}`, { signal }),
    resolve: (id, selector, signal) => this.request(`${elementPreviews}/${key(id)}/resolve`, { method: 'POST', body: selector, signal }),
    read: (id, selector, signal) => this.request(`${elementPreviews}/${key(id)}/read`, { method: 'POST', body: selector, signal }),
    write: (id, input) => this.request(`${elementPreviews}/${key(id)}/set-value`, { method: 'POST', body: input, timeoutMs: 20_000 }),
    receipt: (id, requestID, signal) => this.request(`${elementPreviews}/${key(id)}/operations/${key(requestID)}`, { signal }),
    capture: async (id, signal) => {
      let metadata: DesktopSnapshotMetadata | undefined
      let screenshotID: string | null = null
      const blob = await this.requestBlob(`${elementPreviews}/${key(id)}/capture`, { method: 'POST', signal, onHeaders: headers => {
        const raw = headers.get('X-Termous-Desktop-Snapshot')
        if (raw) metadata = JSON.parse(raw) as DesktopSnapshotMetadata
        screenshotID = headers.get('X-Termous-Screenshot-ID')
      } })
      if (!metadata?.width || !metadata.height || !screenshotID || blob.type !== 'image/png') {
        throw new TermousApiError('截图响应无效', 'desktop_invalid_response', 0)
      }
      return { metadata, blob, screenshotID }
    },
  }

  async ocrDefaults(signal?: AbortSignal): Promise<OCRParameters> {
    const saved = await this.request<SettingsSnapshot<OCRParameters>>('/api/v1/settings/screen_analysis', { signal })
    const value = { text_confidence: saved.value.text_confidence, ocr_max_side: saved.value.ocr_max_side }
    if (!isWorkflowOCRQuery(value)) throw new TermousApiError('文字识别设置无效', 'desktop_workflow_ocr_invalid', 0)
    return value
  }
  async previewOCR(id: string, query: OCRQuery, signal?: AbortSignal): Promise<OCRPreview> {
    let contentType = ''
    const blob = await this.requestBlob(`${previews}/${key(id)}/ocr`, {
      method: 'POST', body: query, signal, timeoutMs: 35_000,
      onHeaders: headers => { contentType = headers.get('Content-Type') ?? '' },
    })
    return decodeOCRPreview(blob, contentType)
  }
  ocrReport(id: string, index: number, offset = 0, limit = 20, signal?: AbortSignal) {
    return this.request<OCRReportPage>(`${runs}/${key(id)}/steps/${index}/ocr?offset=${offset}&limit=${limit}`, { signal })
  }
  list(signal?: AbortSignal) { return this.request<Script[]>(scripts, { signal }) }
  get(id: string, signal?: AbortSignal) { return this.request<{ script: Script; version: Version }>(`${scripts}/${key(id)}`, { signal }) }
  save(id: string | undefined, input: SaveInput) { return this.request<Script>(id ? `${scripts}/${key(id)}` : scripts, { method: id ? 'PUT' : 'POST', body: input }) }
  remove(id: string, revision: number) { return this.request<void>(`${scripts}/${key(id)}?revision=${revision}`, { method: 'DELETE' }) }
  versionHistory(id: string, before?: number, signal?: AbortSignal) {
    const path = `${scripts}/${key(id)}/history`
    return this.request<VersionHistory>(before ? `${path}?before=${before}` : path, { signal })
  }
  version(id: string, number: number, signal?: AbortSignal) {
    return this.request<Version>(`${scripts}/${key(id)}/versions/${number}`, { signal })
  }
  deleteVersions(id: string, expectedRevision: number, versions: number[]) {
    return this.request<{ deleted_versions: number[] }>(`${scripts}/${key(id)}/history/delete`, {
      method: 'POST', body: { expected_revision: expectedRevision, versions },
    })
  }
  restore(id: string, version: number, expectedRevision: number) { return this.request<Script>(`${scripts}/${key(id)}/restore`, { method: 'POST', body: { version, expected_revision: expectedRevision } }) }
  validate(definition: Definition) { return this.request<Diagnostic[]>(`${scripts}/validate`, { method: 'POST', body: definition }) }
  upload(file: Blob) { const body = new FormData(); body.append('file', file, 'template.png'); return this.request<Asset>(assets, { method: 'POST', body }) }
  asset(id: string, signal?: AbortSignal) { return this.requestBlob(`${assets}/${key(id)}`, { signal }) }
  hostSources(signal?: AbortSignal) { return this.request<HostDesktopSource[]>('/api/v1/desktops/sources?kind=screen', { signal }) }
  openPreview(session: string, generation: number, target?: HostDesktopTarget) { return this.request<Preview>(previews, { method: 'POST', body: target ? { target } : { session_id: session, connection_generation: generation }, timeoutMs: 15_000 }) }
  closePreview(id: string) { return this.request<void>(`${previews}/${key(id)}`, { method: 'DELETE' }) }
  restorePreviewWindow(id: string, signal?: AbortSignal) {
    return this.request<void>(`${previews}/${key(id)}/restore-window`, { method: 'POST', signal, timeoutMs: 18_000 })
  }
  executePreviewStep(id: string, input: PreviewCommand, signal?: AbortSignal) {
    return this.request<PreviewStepResult>(`${previews}/${key(id)}/execute-step`, { method: 'POST', body: { ...input, interactive: true }, signal, timeoutMs: 145_000 })
  }
  async capture(id: string, signal?: AbortSignal, windowScene = false): Promise<Snapshot> {
    let metadata: DesktopSnapshotMetadata | undefined
    const blob = await this.requestBlob(`${previews}/${key(id)}/capture${windowScene ? '?window_scene=true' : ''}`, { method: 'POST', signal, onHeaders(headers) {
      const raw = headers.get('X-Termous-Desktop-Snapshot')
      if (raw) metadata = JSON.parse(raw) as DesktopSnapshotMetadata
    } })
    if (!metadata?.width || !metadata.height || blob.type !== 'image/png') throw new TermousApiError('截图响应无效', 'desktop_invalid_response', 0)
    return { metadata, blob }
  }
  windowPoint(id: string, screenshot: string, point: Point & { window_anchor?: WindowAnchor }, signal?: AbortSignal) {
    return this.request<Target>(`${previews}/${key(id)}/point`, { method: 'POST', body: { screenshot_id: screenshot, ...point }, signal })
  }
  async match(id: string, target: ImageTarget, signal?: AbortSignal): Promise<Located> {
    let metadata: DesktopSnapshotMetadata | undefined
    let result: Located['result'] | undefined
    const image = await this.requestBlob(`${previews}/${key(id)}/match`, { method: 'POST', body: target, signal, timeoutMs: 20_000, onHeaders(headers) {
      const snapshot = headers.get('X-Termous-Desktop-Snapshot'); const match = headers.get('X-Termous-Desktop-Match')
      if (snapshot) metadata = JSON.parse(snapshot) as DesktopSnapshotMetadata
      if (match) result = JSON.parse(match) as Located['result']
    } })
    if (!metadata || !result || image.type !== 'image/png') throw new TermousApiError('定位响应无效', 'desktop_invalid_response', 0)
    return { capture: { metadata }, result, image }
  }
  listRuns(signal?: AbortSignal) { return this.request<Run[]>(runs, { signal }) }
  run(id: string, signal?: AbortSignal) { return this.request<{ run: Run; steps: StepResult[] }>(`${runs}/${key(id)}`, { signal }) }
  runDefinition(id: string, signal?: AbortSignal) { return this.request<Definition>(`${runs}/${key(id)}/definition`, { signal }) }
  start(input: StartInput) { return this.request<Run>(runs, { method: 'POST', body: input }) }
  control(id: string, requestID: string, action: 'pause' | 'resume' | 'step' | 'cancel' | 'handoff') { return this.request<Run>(`${runs}/${key(id)}/control`, { method: 'POST', body: { request_id: requestID, action } }) }
  eventsURL() { return this.websocketUrl(`${scripts}/events`) }
}
