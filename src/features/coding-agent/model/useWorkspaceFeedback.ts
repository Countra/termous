import { useCallback, useRef, useState } from 'react'
import { codingAgentFeedback, type CodingAgentFeedback } from './feedback'

type FeedbackArea = 'connection' | 'history' | 'older_history' | 'models' | 'session' | 'sessions' | 'more_sessions' | 'composer' | 'session_action' | 'workspace_action' | 'create'

export function useWorkspaceFeedback() {
  const [feedback, setFeedback] = useState<Partial<Record<FeedbackArea, CodingAgentFeedback & { revision: number }>>>({})
  const revision = useRef(0)

  const report = useCallback((area: FeedbackArea, error: unknown, operation: string = area) => {
    const next = { ...codingAgentFeedback(error, operation), revision: ++revision.current }
    setFeedback(current => ({ ...current, [area]: next }))
  }, [])

  const clear = useCallback((area: FeedbackArea, operation?: string) => {
    setFeedback(current => current[area] && (!operation || current[area].operation === operation) ? { ...current, [area]: undefined } : current)
  }, [])

  const clearSession = useCallback(() => {
    setFeedback(current => ({ ...current, history: undefined, older_history: undefined, session: undefined, models: undefined, composer: undefined, session_action: undefined }))
  }, [])

  const reset = useCallback(() => setFeedback({}), [])
  return { feedback, report, clear, clearSession, reset }
}
