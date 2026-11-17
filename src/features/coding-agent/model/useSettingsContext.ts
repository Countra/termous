import { useCallback, useEffect, useState } from 'react'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentScope, CodingAgentSettingsContext } from '#common/coding-agent'

export function useCodingAgentSettingsContext(api: CodingAgentGateway, scope: CodingAgentScope, directory: string, connected: boolean) {
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ key: string; data?: CodingAgentSettingsContext; error?: string }>()
  const key = JSON.stringify([scope.source_id, scope.generation, directory, revision])
  const refresh = useCallback(() => setRevision((value) => value + 1), [])
  useEffect(() => {
    if (!connected) return
    const controller = new AbortController()
    void api.settingsContext({ source_id: scope.source_id, generation: scope.generation }, directory, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setResult({ key, data }) })
      .catch((error: unknown) => { if (!controller.signal.aborted) setResult({ key, error: error instanceof Error ? error.message : String(error) }) })
    return () => controller.abort()
  }, [api, scope.source_id, scope.generation, directory, connected, key])
  const current = connected && result?.key === key ? result : undefined
  return { data: current?.data, error: current?.error, loading: connected && !current, refresh }
}
