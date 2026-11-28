import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AgentNavigationEntry } from '#entities/agent'
import type { AgentWorkspaceProps, AgentWorkspaceMessage } from './types.ts'

export type AgentNavigationProps = Pick<AgentWorkspaceProps, 'navigationVersion' | 'navigationTarget' | 'onLoadNavigation' | 'onLoadNavigationPreview' | 'onNavigateMessage' | 'onCancelNavigation'>

export function useAgentConversationNavigation(props: AgentNavigationProps, messages: AgentWorkspaceMessage[], active: boolean,
  pause: () => void, scroll: (id: string) => void) {
  const shellRef = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(false)
  const [pending, setPending] = useState<{ messageId: string; requestId: string }>()
  const [failed, setFailed] = useState(false)
  const lastEntry = useRef<AgentNavigationEntry | undefined>(undefined)
  const request = useRef<string | undefined>(undefined)
  const callbacks = useRef(props); callbacks.current = props
  const enabled = active && wide && Boolean(props.onLoadNavigation && props.onNavigateMessage)
  useLayoutEffect(() => {
    const element = shellRef.current
    if (!element) return
    const measure = () => setWide(element.getBoundingClientRect().width > 640)
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure)
    observer?.observe(element)
    return () => observer?.disconnect()
  }, [])
  const cancel = useCallback(() => {
    if (!request.current) return
    request.current = undefined; setPending(undefined)
    callbacks.current.onCancelNavigation?.()
  }, [])
  useEffect(() => {
    if (!enabled) cancel()
    return cancel
  }, [enabled, cancel])
  const navigate = async (entry: AgentNavigationEntry) => {
    lastEntry.current = entry
    cancel(); pause(); setFailed(false)
    const requestId = crypto.randomUUID()
    request.current = requestId
    if (messages.some(message => message.id === entry.id)) {
      scroll(entry.id); request.current = undefined; return
    }
    setPending({ messageId: entry.id, requestId })
    try { await callbacks.current.onNavigateMessage?.(entry.id, requestId) }
    catch { if (request.current === requestId) { setFailed(true); setPending(undefined); request.current = undefined } }
  }
  useLayoutEffect(() => {
    if (!pending || props.navigationTarget?.request_id !== pending.requestId || props.navigationTarget.message_id !== pending.messageId
      || !messages.some(message => message.id === pending.messageId)) return
    scroll(pending.messageId); request.current = undefined; setPending(undefined)
  }, [messages, pending, props.navigationTarget, scroll])
  return { shellRef, enabled, pending: pending?.messageId, failed, navigate, cancel, retry: () => { if (lastEntry.current) void navigate(lastEntry.current) } }
}
