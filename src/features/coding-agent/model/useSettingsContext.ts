import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentScope, CodingAgentSettingsContext } from '#common/coding-agent'

export function useCodingAgentSettingsContext(api: CodingAgentGateway, scope: CodingAgentScope, directory: string, connected: boolean) {
  const [revision, setRevision] = useState(0)
  const { source_id, generation } = scope
  // 切回原目录也需要重新读取，不能短暂复用上一次访问的原生配置。
  const request = useMemo(() => ({ api, scope: { source_id, generation }, directory, connected, revision }),
    [api, source_id, generation, directory, connected, revision])
  const [result, setResult] = useState<{ request: typeof request; data?: CodingAgentSettingsContext; error?: string }>()
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => {
    if (!request.connected) return
    const controller = new AbortController()
    void request.api.settingsContext(request.scope, request.directory, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ request, data }) })
      .catch((error: unknown) => { if (!controller.signal.aborted) setResult({ request, error: error instanceof Error ? error.message : String(error) }) })
    return () => controller.abort()
  }, [request])
  const current = connected && result?.request === request ? result : undefined
  return { data: current?.data, error: current?.error, loading: connected && !current, refresh }
}
