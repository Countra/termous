import { hostDesktopTargetKey, type WorkflowElementRequest } from '#common/contracts'
import type { WorkflowElementGateway } from '#entities/desktop-workflow'
import { TermousApiError } from '#shared/api'

export class WorkflowElementMedia {
  private readonly previews = new Map<string, AbortController>()
  private opening = 0
  private epoch = 0

  constructor(private readonly gateway: WorkflowElementGateway) {}

  async handle(request: WorkflowElementRequest) {
    const epoch = this.epoch
    if (request.operation === 'sources') {
      const sources = await this.gateway.sources()
      if (epoch !== this.epoch) throw new Error('detached_disconnected')
      return sources
    }
    if (request.operation === 'open') {
      if (this.previews.size + this.opening >= 4) throw new Error('desktop_workflow_busy')
      this.opening++
      try {
        const sources = await this.gateway.sources()
        const selected = sources.find(source => hostDesktopTargetKey(source.target) === hostDesktopTargetKey(request.target))
        if (!selected || epoch !== this.epoch) throw new Error('desktop_stale')
        const preview = await this.gateway.open(selected.target)
        if (epoch !== this.epoch) {
          await this.gateway.close(preview.id)
          throw new Error('detached_disconnected')
        }
        this.previews.set(preview.id, new AbortController())
        return preview
      } finally {
        this.opening--
      }
    }
    const { id } = request
    const lifetime = this.previews.get(id)
    if (!lifetime) throw new TermousApiError('窗口控件预览已关闭', 'desktop_workflow_not_found', 404)
    if (request.operation === 'close') {
      lifetime.abort()
      await this.gateway.close(id)
      this.previews.delete(id)
      return
    }
    const signal = this.previewSignal(id)
    const result = await this.perform(request, signal)
    signal.throwIfAborted()
    return result
  }

  previewSignal(id: string) {
    const signal = this.previews.get(id)?.signal
    if (!signal || signal.aborted) throw new TermousApiError('窗口控件预览已关闭', 'desktop_workflow_not_found', 404)
    return signal
  }

  private async perform(request: Exclude<WorkflowElementRequest, { operation: 'sources' | 'open' }>, signal: AbortSignal) {
    const { id } = request
    switch (request.operation) {
      case 'inspect': return this.gateway.inspect(id, request.screenshot_id, signal)
      case 'resolve': return this.gateway.resolve(id, request.selector, signal)
      case 'read': return this.gateway.read(id, request.selector, signal)
      case 'write': return this.gateway.write(id, request.input)
      case 'receipt': return this.gateway.receipt(id, request.client_request_id, signal)
      case 'capture': {
        const { blob, ...snapshot } = await this.gateway.capture(id, signal)
        if (blob.type !== 'image/png' || blob.size > 8 * 1024 * 1024) throw new Error('workflow_binary_limit')
        return { ...snapshot, type: blob.type, bytes: await blob.arrayBuffer() }
      }
    }
  }

  async reset() {
    this.epoch++
    const previews = [...this.previews]
    this.previews.clear()
    const results = await Promise.allSettled(previews.map(([id, controller]) => {
      controller.abort()
      return this.gateway.close(id)
    }))
    if (results.some(result => result.status === 'rejected')) throw new Error('workflow_preview_cleanup_failed')
  }
}
