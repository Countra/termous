import { useEffect, useMemo, useState } from 'react'
import type { CodingAgentInstallation } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'

export function resolveInstallation(installations: CodingAgentInstallation[], executable: string, preferredId: string) {
  if (preferredId) return installations.find(installation => installation.id === preferredId || installation.alias_ids?.includes(preferredId))
  // 指定可执行文件时只选该文件；允许标准发现路径仍出现在手动选择列表中。
  return executable
    ? installations.find(installation => installation.kind === 'selected')
    : installations.find(installation => installation.available)
}

export function useCodingAgentInstallations(api: Pick<CodingAgentGateway, 'discover'>, executable: string, enabled: boolean) {
  const [attempt, setAttempt] = useState(0)
  // 每次切换都用新的请求身份，切回原路径时也等待新的探测结果。
  const request = useMemo(() => ({ api, executable, enabled, attempt }), [api, executable, enabled, attempt])
  const [result, setResult] = useState<{ request: typeof request; installations?: CodingAgentInstallation[]; error?: string }>()
  useEffect(() => {
    if (!request.enabled) return
    const abort = new AbortController()
    void request.api.discover(request.executable, abort.signal).then(installations => {
      if (!abort.signal.aborted) setResult({ request, installations })
    }).catch((error: unknown) => {
      if (!abort.signal.aborted) setResult({ request, error: error instanceof Error ? error.message : String(error) })
    })
    return () => abort.abort()
  }, [request])
  const current = enabled && result?.request === request ? result : undefined
  return { installations: current?.installations, error: current?.error, loading: enabled && !current, refresh: () => setAttempt(value => value + 1) }
}
