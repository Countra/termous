import type { AgentNavigationOptions, AgentNavigationPreview } from '#entities/agent'
import type { AgentWorkspaceGateway } from '../api/agentRuntimeGateway.ts'

// 预览只缓存当前会话的少量终态结果，运行中的状态下次聚焦时重新读取。
export class AgentNavigationReader {
  private readonly previews = new Map<string, AgentNavigationPreview>()
  private version = ''
  private indexRequest?: AbortController
  private previewRequest?: AbortController
  private readonly gateway: Pick<AgentWorkspaceGateway, 'navigation' | 'navigationPreview'>
  constructor(gateway: Pick<AgentWorkspaceGateway, 'navigation' | 'navigationPreview'>) { this.gateway = gateway }

  invalidate(version: string) {
    if (version === this.version) return
    this.version = version
    this.previews.clear()
  }

  cancel() { this.indexRequest?.abort(); this.previewRequest?.abort() }

  async index(sessionId: string, options: AgentNavigationOptions = {}) {
    this.indexRequest?.abort()
    const request = new AbortController()
    this.indexRequest = request
    try {
      if (!this.gateway.navigation) throw new Error('AGENT_NAVIGATION_UNAVAILABLE')
      const signal = options.signal ? AbortSignal.any([request.signal, options.signal]) : request.signal
      const result = await this.gateway.navigation(sessionId, { ...options, signal })
      signal.throwIfAborted()
      return result
    } finally { if (this.indexRequest === request) this.indexRequest = undefined }
  }

  async preview(sessionId: string, messageId: string, signal?: AbortSignal) {
    this.previewRequest?.abort()
    const request = new AbortController()
    this.previewRequest = request
    try {
      signal?.throwIfAborted()
      const key = `${sessionId}:${messageId}`
      const cached = this.previews.get(key)
      if (cached) {
        this.previews.delete(key); this.previews.set(key, cached)
        return cached
      }
      if (!this.gateway.navigationPreview) throw new Error('AGENT_NAVIGATION_UNAVAILABLE')
      const version = this.version
      const result = await this.gateway.navigationPreview(sessionId, messageId, AbortSignal.any([request.signal, ...(signal ? [signal] : [])]))
      request.signal.throwIfAborted()
      signal?.throwIfAborted()
      if (version === this.version && ['completed', 'failed', 'cancelled', 'interrupted'].includes(result.status)) {
        this.previews.set(key, result)
        if (this.previews.size > 32) this.previews.delete(this.previews.keys().next().value!)
      }
      return result
    } finally { if (this.previewRequest === request) this.previewRequest = undefined }
  }
}
