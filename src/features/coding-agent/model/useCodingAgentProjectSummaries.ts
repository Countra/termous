import { useCallback, useRef } from 'react'
import type { CodingAgentWorkspaceGateway } from '#entities/coding-agent'
import { codingAgentSourceKey } from '#common/coding-agent'
import type { CodingAgentProjectSummary, CodingAgentWorkspaceScope } from '#common/coding-workspace'

// 详情只按需读取轻量计数；缓存有界、短期复用，组织或原生状态失效后重新读取。
export function useCodingAgentProjectSummaries(api: CodingAgentWorkspaceGateway | undefined, scope: CodingAgentWorkspaceScope, archived: boolean, epoch: number) {
  const cache = useRef(new Map<string, { value: CodingAgentProjectSummary; at: number; epoch: number }>())
  const currentEpoch = useRef(epoch); currentEpoch.current = epoch
  const source = `${codingAgentSourceKey(scope)}\0${scope.generation}\0${archived}`
  return useCallback(async (id: string, signal: AbortSignal, force = false) => {
    if (!api || signal.aborted) throw new Error('CODING_WORKSPACE_UNAVAILABLE')
    const key = `${source}\0${id}`, previous = cache.current.get(key)
    if (!force && previous?.epoch === epoch && Date.now() - previous.at < 15_000) return previous.value
    const value = await api.projectSummary(scope, id, archived, signal)
    if (!signal.aborted && epoch === currentEpoch.current) {
      cache.current.delete(key); cache.current.set(key, { value, at: Date.now(), epoch })
      while (cache.current.size > 40) cache.current.delete(cache.current.keys().next().value!)
    }
    return value
  }, [api, scope, source, archived, epoch])
}
