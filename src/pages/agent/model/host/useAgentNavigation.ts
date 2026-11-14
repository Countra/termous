import { useCallback, useEffect, useMemo } from 'react'
import type { AgentNavigationOptions, AgentNavigationTarget } from '#entities/agent'
import { AgentNavigationReader, type AgentWorkspaceGateway } from '#features/agent-runtime'

export function useAgentNavigation(gateway: AgentWorkspaceGateway, sessionId: string | undefined, version: string,
  navigate: (messageId: string, requestId: string) => Promise<void>, cancel: () => void, target?: AgentNavigationTarget) {
  const reader = useMemo(() => new AgentNavigationReader(gateway), [gateway])
  useEffect(() => { reader.invalidate(`${sessionId}:${version}`) }, [reader, sessionId, version])
  useEffect(() => () => { reader.cancel(); cancel() }, [reader, sessionId, cancel])
  const load = useCallback((options?: Omit<AgentNavigationOptions, 'signal'>) => {
    if (!sessionId) return Promise.reject(new Error('AGENT_NAVIGATION_UNAVAILABLE'))
    return reader.index(sessionId, options)
  }, [reader, sessionId])
  const preview = useCallback((messageId: string) => {
    if (!sessionId) return Promise.reject(new Error('AGENT_NAVIGATION_UNAVAILABLE'))
    return reader.preview(sessionId, messageId)
  }, [reader, sessionId])
  const abort = useCallback(() => { reader.cancel(); cancel() }, [reader, cancel])
  return gateway.navigationSupported && sessionId ? {
    navigationVersion: version, navigationTarget: target,
    onLoadNavigation: load, onLoadNavigationPreview: preview,
    onNavigateMessage: navigate, onCancelNavigation: abort,
  } : {}
}
