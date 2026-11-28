import { useEffect, useState } from 'react'
import type { CodingAgentDocument, CodingAgentScope } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'

export function usePlanReview(api: CodingAgentGateway, scope: CodingAgentScope, session: string | undefined, turn: string | undefined, onError: (message: string) => void) {
  const [result, setResult] = useState<{ key: string; plan: CodingAgentDocument }>()
  const { source_id, generation } = scope
  const key = JSON.stringify([source_id, generation, session, turn])
  useEffect(() => {
    setResult(undefined)
    if (!session || !api.latestPlan) return
    const controller = new AbortController()
    void api.latestPlan({ source_id, generation }, session, controller.signal).then(plan => {
      if (!controller.signal.aborted && plan?.session_id === session && (!turn || plan.turn_id === turn)) setResult({ key, plan })
    }).catch((error: Error) => { if (!controller.signal.aborted) onError(error.message) })
    return () => controller.abort()
  }, [api, key, session, turn, source_id, generation, onError])
  return result?.key === key ? result.plan : undefined
}
