import { handleAnalysisMedia } from '#entities/screen-analysis'
import { hostDesktopTargetKey, isWorkflowDetachedMedia, workflowMediaLimit, type WorkflowDetachedMedia } from '#common/contracts'
import type { ImageTarget, PreviewCommand } from '#entities/desktop-workflow'
import { TermousApiError } from '#shared/api'
import type { WorkflowController } from '../workspace/WorkflowController'
import type { WorkflowMediaGateway } from '../workspace/types'
import { WorkflowElementMedia } from './WorkflowElementMedia'

export class WorkflowMediaHost {
  private readonly previews = new Map<string, AbortController>()
  private uploaded = new Set<string>()
  private epoch = 0
  private opening = 0
  private observations = new Map<string, { preview: string; controller: AbortController }>()
  private readonly reads = new Map<string, AbortController>()
  private readonly elements?: WorkflowElementMedia
  constructor(private readonly gateway: WorkflowMediaGateway, private readonly controller: WorkflowController) {
    if (gateway.elements) this.elements = new WorkflowElementMedia(gateway.elements)
  }
  private assetAllowed(id: string) {
    if (this.uploaded.has(id)) return true
    const model = this.controller.getSnapshot()
    const report = model.execution.report
    const definition = report.definition
    // 仅允许已发布草稿、版本、执行证据及当前报告的固定版本资源，不开放任意文件读取。
    const values = [model.state.draft?.definition, model.state.history?.detail?.definition, report.value?.steps,
      definition?.status === 'ready' && definition.runID === report.value?.run.id ? definition.value : undefined]
    const contains = (value: unknown): boolean => !!value && typeof value === 'object' && Object.entries(value).some(([key, item]) =>
      key === 'asset_id' ? item === id : typeof item === 'object' && contains(item))
    return values.some(contains)
  }
  async handle(payload: WorkflowDetachedMedia) {
    if (!isWorkflowDetachedMedia(payload)) throw new Error('workflow_media_invalid')
    if (payload.kind === 'window-rules') {
      const resolve = this.gateway.elements?.resolveWindows
      if (!resolve) throw new Error('desktop_workflow_unavailable')
      return this.read(payload.id, signal => resolve(payload.windows, signal))
    }
    if (payload.kind === 'elements') {
      if (!this.elements) throw new Error('desktop_unsupported')
      return this.elements.handle(payload.request)
    }
    const epoch = this.epoch
    if (payload.kind === 'import-asset') {
      if (!this.gateway.importAsset) throw new Error('workflow_asset_unavailable')
      return this.binary(await this.gateway.importAsset(payload.id, payload.hash))
    }
    if (payload.kind === 'analysis-read-cancel' || payload.kind === 'window-rules-cancel') { this.reads.get(payload.id)?.abort(); return }
    if (payload.kind === 'ocr-defaults') return this.gateway.ocrDefaults()
    if (payload.kind === 'ocr-report') {
      if (this.controller.getSnapshot().execution.report.value?.run.id !== payload.id) throw new Error('workflow_report_unavailable')
      const result = await this.gateway.ocrReport(payload.id,payload.index,payload.offset,payload.limit)
      if (epoch !== this.epoch || this.controller.getSnapshot().execution.report.value?.run.id !== payload.id) throw new Error('workflow_report_unavailable')
      return result
    }
    if (payload.kind === 'ocr-cancel') {
      const pending = this.observations.get(payload.request)
      if (pending?.preview === payload.id) pending.controller.abort()
      return
    }
    if (payload.kind === 'runtime-status') return this.gateway.runtimeStatus?.() ?? {}
    if (payload.kind === 'runtime-warmup') return this.gateway.warmupRuntime?.()
    if (payload.kind === 'runtime-settings') return this.gateway.openRuntimeSettings?.()
    if (payload.kind === 'analysis') {
      const request = payload.request
      if (request.operation === 'action-context') this.previewSignal(request.preview)
      if (request.operation === 'submit' && request.input.source.kind === 'preview') this.previewSignal(request.input.source.id)
      if (!payload.read_id) return handleAnalysisMedia(this.gateway, request)
      if (['submit', 'cancel', 'delete', 'clear'].includes(request.operation)) throw new Error('workflow_media_invalid')
      return this.read(payload.read_id, signal => handleAnalysisMedia(this.gateway, request, signal))
    }
    if (payload.kind === 'open' || payload.kind === 'open-host') {
      const environment = this.controller.getSnapshot().environment
      const session = payload.kind === 'open' ? environment.sessions.find(item => item.id === payload.session) : undefined
      const sources = payload.kind === 'open-host' && payload.target.host.kind === 'window'
        ? await this.gateway.elements?.sources()
        : environment.hostSources
      const allowed = payload.kind === 'open-host'
        ? sources?.some(source => hostDesktopTargetKey(source.target) === hostDesktopTargetKey(payload.target))
        : !!session && session.connection_generation === payload.generation
      if (epoch !== this.epoch || this.previews.size + this.opening >= 4 || !allowed) throw new Error('desktop_session_generation_changed')
      this.opening++
      try {
        const preview = payload.kind === 'open-host' ? await this.gateway.openPreview('', 0, payload.target)
          : payload.editor && this.gateway.openEditorPreview ? await this.gateway.openEditorPreview(payload.session, payload.generation, payload.editor)
          : await this.gateway.openPreview(payload.session, payload.generation)
        if (epoch !== this.epoch) { await this.gateway.closePreview(preview.id); throw new Error('detached_disconnected') }
        this.previews.set(preview.id, new AbortController()); return preview
      } finally { this.opening-- }
    }
    if (payload.kind === 'upload') {
      const asset = await this.gateway.upload(new Blob([payload.bytes], { type: payload.type }))
      if (epoch === this.epoch) this.uploaded.add(asset.id)
      return asset
    }
    if (payload.kind === 'asset') {
      if (!this.assetAllowed(payload.id)) throw new Error('workflow_asset_unavailable')
      return this.binary(await this.gateway.asset(payload.id))
    }
    if (payload.kind === 'execute-step') {
      const input = payload.input as unknown as PreviewCommand
      const step = 'step' in input ? input.step : undefined
      const signal = step?.kind === 'element.action' ? this.elements?.previewSignal(payload.id) : this.previewSignal(payload.id)
      if (!signal || !this.gateway.executePreviewStep) throw new TermousApiError('单步执行不可用', 'desktop_capability_unsupported', 409)
      for (const target of [step?.target, step?.end_target]) {
        if (target?.kind === 'image' && (typeof target.image?.asset_id !== 'string' || !this.assetAllowed(target.image.asset_id))) {
          throw new TermousApiError('模板不可用', 'workflow_asset_unavailable', 404)
        }
      }
      const result = await this.gateway.executePreviewStep(payload.id, input, signal)
      signal.throwIfAborted()
      return result
    }
    if (payload.kind === 'close') {
      const lifetime = this.previews.get(payload.id)
      if (!lifetime) throw new Error('workflow_preview_unavailable')
      // 在等待 Core 关闭前撤销使用权，阻止还原在预览已关闭后继续派发。
      lifetime.abort()
      for (const value of this.observations.values()) if (value.preview === payload.id) value.controller.abort()
      await this.gateway.closePreview(payload.id)
      if (this.previews.get(payload.id) === lifetime) this.previews.delete(payload.id)
      return
    }
    const signal = this.previewSignal(payload.id)
    if (payload.kind === 'restore-window') {
      if (!this.gateway.restorePreviewWindow) throw new Error('desktop_capability_unsupported')
      await this.gateway.restorePreviewWindow(payload.id, signal)
      signal.throwIfAborted()
      return
    }
    if (payload.kind === 'ocr-preview') {
      if (this.observations.size >= 4 || this.observations.has(payload.request)) throw new Error('desktop_workflow_busy')
      const controller = new AbortController()
      this.observations.set(payload.request,{ preview: payload.id,controller })
      try {
        const result = await this.gateway.previewOCR(payload.id,payload.query,controller.signal)
        controller.signal.throwIfAborted()
        const image = await this.binary(result.image)
        controller.signal.throwIfAborted()
        if (epoch !== this.epoch || !this.previews.has(payload.id)) throw new Error('workflow_preview_unavailable')
        return { capture:result.capture, observation:result.observation, ...image }
      } finally { this.observations.delete(payload.request) }
    }
    if (payload.kind === 'window-point') {
      if (!this.gateway.windowPoint) throw new Error('desktop_capability_unsupported')
      const { x, y, window_anchor } = payload
      const point = await this.gateway.windowPoint(payload.id, payload.screenshot, { x, y, window_anchor }, signal)
      signal.throwIfAborted()
      return point
    }
    if (payload.kind === 'capture') {
      const shot = await this.gateway.capture(payload.id, signal, payload.scene)
      const image = await this.binary(shot.blob)
      signal.throwIfAborted()
      return { metadata: shot.metadata, ...image }
    }
    if (payload.kind !== 'match') throw new Error('workflow_media_invalid')
    if (typeof payload.target.asset_id !== 'string' || !this.assetAllowed(payload.target.asset_id)) throw new Error('workflow_asset_unavailable')
    const located = await this.gateway.match(payload.id, payload.target as unknown as ImageTarget, signal)
    const image = await this.binary(located.image)
    signal.throwIfAborted()
    return { capture: located.capture, result: located.result, ...image }
  }
  private previewSignal(id: string) {
    const signal = this.previews.get(id)?.signal
    if (!signal || signal.aborted) throw new TermousApiError('workflow_preview_unavailable', 'desktop_workflow_not_found', 404)
    return signal
  }
  private async read<T>(id: string, request: (signal: AbortSignal) => Promise<T>) {
    if (this.reads.size >= 16 || this.reads.has(id)) throw new Error('workflow_media_invalid')
    const controller = new AbortController()
    this.reads.set(id, controller)
    try {
      const value = await request(controller.signal)
      controller.signal.throwIfAborted()
      return value
    } finally {
      if (this.reads.get(id) === controller) this.reads.delete(id)
    }
  }
  private async binary(blob: Blob) {
    if (!['image/png', 'image/jpeg'].includes(blob.type) || blob.size > workflowMediaLimit) throw new Error('workflow_binary_limit')
    return { bytes: await blob.arrayBuffer(), type: blob.type }
  }
  async reset() {
    for (const value of this.reads.values()) value.abort()
    this.reads.clear()
    for (const value of this.observations.values()) value.controller.abort()
    this.epoch++; this.uploaded.clear()
    const previews = [...this.previews.keys()]
    for (const lifetime of this.previews.values()) lifetime.abort()
    this.previews.clear()
    const results = await Promise.allSettled([...previews.map(id => this.gateway.closePreview(id)), this.elements?.reset()])
    if (results.some(result => result.status === 'rejected')) throw new Error('workflow_preview_cleanup_failed')
  }
}
