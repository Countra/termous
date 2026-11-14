import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import ReactMarkdown from 'react-markdown'
import type { AgentNavigationEntry, AgentNavigationPreview as Preview } from '#entities/agent'
import styles from './AgentNavigationPreview.module.scss'

export const agentNavigationPreviewHeight = 100

interface Result {
  messageId: string
  version?: string
  revision: number
  value?: Preview
  failed?: boolean
}

export function AgentNavigationPreview({ id, entry, top, immediate, version, load }: {
  id: string; entry: AgentNavigationEntry; top: number; immediate: boolean; version?: string
  load?: (messageId: string) => Promise<Preview>
}) {
  const { t } = useTranslation()
  const [shown, setShown] = useState(immediate)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<Result>()
  const loader = useRef(load); loader.current = load

  useEffect(() => {
    let disposed = false
    // 先确认悬停意图；连续掠过刻度不会发起一串预览请求。
    const timer = setTimeout(() => {
      setShown(true)
      void (async () => {
        try {
          if (!loader.current) throw new Error('AGENT_NAVIGATION_UNAVAILABLE')
          const value = await loader.current(entry.id)
          if (!disposed) setResult({ messageId: entry.id, version, revision, value })
        } catch {
          if (!disposed) setResult({ messageId: entry.id, version, revision, failed: true })
        }
      })()
    }, immediate ? 0 : 120)
    return () => { disposed = true; clearTimeout(timer) }
  }, [entry.id, immediate, version, revision])

  if (!shown) return null
  // 内容与当前提问、版本同时匹配后才展示，切换刻度时不能闪现上一条回复。
  const current = result?.messageId === entry.id && result.version === version && result.revision === revision ? result : undefined
  const pending = !current
  const preview = current?.value
  return <div id={id} role="tooltip" aria-busy={pending} className={styles.preview} style={{ top, height: agentNavigationPreviewHeight }}>
    {pending ? <div className={styles.skeleton} role="status" aria-label={t('agentNavigation.loading')}>
      <span aria-hidden="true" /><span aria-hidden="true" /><span aria-hidden="true" />
    </div> : <>
      <div className={styles.question}>{entry.question || t('agentNavigation.attachment')}{entry.truncated ? '…' : ''}</div>
      <div className={styles.answer}>
        {preview?.response_stop_reason === 'length' && <span className={styles.incomplete}>{t('agentNavigation.incomplete')} · </span>}
        {current.failed ? <button type="button" onClick={() => setRevision(value => value + 1)}>{t('agentNavigation.previewFailed')}</button>
          : preview?.answer ? <ReactMarkdown allowedElements={['p', 'code', 'pre', 'strong', 'em', 'li', 'ul', 'ol', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'br']} unwrapDisallowed
            components={{ p: ({ children }) => <span>{children} </span>, pre: ({ children }) => <span>{children} </span>, li: ({ children }) => <span>{children} </span> }}>{preview.answer + (preview.truncated ? '…' : '')}</ReactMarkdown>
            : t(!preview?.applied ? 'agentNavigation.notApplied' : preview.status === 'completed' ? 'agentNavigation.noAnswer' : `agent.status.${preview.status}`)}
      </div>
    </>}
  </div>
}
