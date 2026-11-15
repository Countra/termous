import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, LoaderCircle, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { AgentWorkspaceMessage, AgentWorkspacePresentation } from '../model/types.ts'
import { AgentMessageParts, type AgentMessagePartsProps } from './AgentMessageParts.tsx'
import { formatAgentMessageDuration } from './agentMessageTimeFormat.ts'
import styles from './AgentAssistantContent.module.scss'

export interface AgentProcessActions {
  onLoadProcess?: (messageId: string, direction?: 'before' | 'after') => Promise<void>
  onReleaseProcess?: (messageId: string) => void
  onLoadFinalText?: (messageId: string) => Promise<string>
}

export function AgentAssistantContent({ message, presentation, sessionKey, onBeforeLayout, onLoadProcess, onReleaseProcess, ...render }: Omit<AgentMessagePartsProps, 'parts'> & AgentProcessActions & {
  message: AgentWorkspaceMessage
  presentation?: AgentWorkspacePresentation
  sessionKey: string
  onBeforeLayout: (automatic?: boolean) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const previous = useRef(message)
  const [accepted, setAccepted] = useState(message.process?.identity)
  const pending = Boolean(message.process && message.process.identity !== accepted)
  const displayed = pending ? previous.current : message
  // 先保留原 DOM，再决定收起；终态到达不能清空选区或卸载当前操作的工具控件。
  useLayoutEffect(() => {
    if (!pending) { previous.current = message; return }
    if (hasInteraction(container.current)) return
    onBeforeLayout(true)
    previous.current = message
    setAccepted(message.process!.identity)
  }, [message, onBeforeLayout, pending])
  useEffect(() => {
    if (!pending) return
    const resume = () => { queueMicrotask(() => {
      if (container.current && !hasInteraction(container.current)) {
        onBeforeLayout(true)
        previous.current = message
        setAccepted(message.process!.identity)
      }
    }) }
    document.addEventListener('selectionchange', resume)
    document.addEventListener('focusout', resume)
    return () => { document.removeEventListener('selectionchange', resume); document.removeEventListener('focusout', resume) }
  }, [message, onBeforeLayout, pending])
  return <div ref={container}>{displayed.process
    ? <CompletedContent key={displayed.process.identity} message={displayed} presentation={presentation} sessionKey={sessionKey}
      onBeforeLayout={onBeforeLayout} onLoadProcess={onLoadProcess} onReleaseProcess={onReleaseProcess} {...render} />
    : <AgentMessageParts parts={displayed.parts} {...render} />}</div>
}

function CompletedContent({ message, presentation, sessionKey, onBeforeLayout, onLoadProcess, onReleaseProcess, ...render }: Parameters<typeof AgentAssistantContent>[0]) {
  const { t, i18n } = useTranslation()
  const process = message.process!
  const id = useId()
  const key = `${sessionKey}:${process.identity}`
  const [expanded, setExpanded] = useState(presentation?.expandedProcesses?.[key] ?? false)
  const [requesting, setRequesting] = useState(false)
  const [readError, setReadError] = useState(false)
  const requested = useRef(false)
  const operation = useRef(0)
  const mounted = useRef(false)
  const open = expanded
  const duration = formatAgentMessageDuration(message.duration_ms, i18n.resolvedLanguage)
  const final = new Set(process.finalPartIds)
  const loading = process.loading || requesting
  const error = process.error || readError
  const load = useCallback(async (direction?: 'before' | 'after', automatic = false) => {
    if (!automatic) onBeforeLayout()
    const current = ++operation.current
    requested.current = true
    setRequesting(!process.cached || Boolean(direction) || Boolean(error)); setReadError(false)
    try { await onLoadProcess?.(message.id, direction) }
    catch { if (mounted.current && operation.current === current) setReadError(true) }
    finally { if (mounted.current && operation.current === current) setRequesting(false) }
  }, [error, message.id, onBeforeLayout, onLoadProcess, process.cached])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (open && !process.loaded && !loading && !error && !requested.current) void load(undefined, true)
  }, [error, load, loading, open, process.loaded])
  const toggle = () => {
    onBeforeLayout()
    const value = !expanded
    setExpanded(value)
    if (value) requested.current = false
    if (presentation) (presentation.expandedProcesses ??= {})[key] = value
    if (!value) {
      operation.current++
      setRequesting(false); setReadError(false)
      onReleaseProcess?.(message.id)
    }
  }
  return <>
    {process.hasProcess ? <section className={styles.process}>
      <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={id} onClick={toggle} data-agent-process-entry={message.id}>
        <ChevronRight className={open ? styles.open : undefined} size={14} aria-hidden="true" />
        <span>{t(process.incomplete ? 'agent.process.ended' : 'agent.process.completed')}</span>
        {duration ? <span className={styles.duration}>· {duration}</span> : null}
      </button>
      {open ? <div id={id} className={styles.body}>
        {!process.loaded && !loading && !error ? <button type="button" className={styles.page} onClick={() => void load()}>{t('agent.process.load')}</button> : null}
        {process.hasOlder ? <button type="button" className={styles.page} disabled={loading} onClick={() => void load('before')}>{t('agent.process.older')}</button> : null}
        <AgentMessageParts parts={message.parts.filter(part => !final.has(part.id))} {...render} />
        {loading ? <span className={styles.loading} role="status"><LoaderCircle size={13} aria-hidden="true" />{t('agent.process.loading')}</span> : null}
        {error ? <div className={styles.error} role="alert"><span>{t('agent.process.failed')}</span><button type="button" className={styles.page} disabled={loading} onClick={() => void load()}><RotateCcw size={12} aria-hidden="true" />{t('agent.process.retry')}</button></div> : null}
        {process.hasNewer ? <button type="button" className={styles.page} disabled={loading} onClick={() => void load('after')}>{t('agent.process.newer')}</button> : null}
      </div> : null}
    </section> : null}
    {process.incomplete ? <p className={styles.incomplete}>{t('agent.process.incomplete')}</p> : null}
    <AgentMessageParts parts={message.parts.filter(part => final.has(part.id))} {...render} />
  </>
}

function hasInteraction(container: HTMLElement | null) {
  if (!container) return false
  if (document.activeElement !== document.body && container.contains(document.activeElement)) return true
  const selection = document.getSelection()
  if (!selection || selection.isCollapsed) return false
  for (let i = 0; i < selection.rangeCount; i++) if (selection.getRangeAt(i).intersectsNode(container)) return true
  return false
}
