import { useCallback, useEffect, useRef } from 'react'
import { Button, Empty, Alert, Spin, App } from 'antd'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useTranslation } from 'react-i18next'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'
import { writeClipboardText } from '#shared/clipboard'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentScope } from '#common/coding-agent'
import { CodingAgentImage } from './CodingAgentImage'
import styles from './CodingAgent.module.scss'

export function CodingAgentTimeline({ api, scope, session, history, reading, older }: { api: CodingAgentGateway; scope: CodingAgentScope; session: string; history?: CodingAgentHistoryWindow; reading: boolean; older: () => Promise<void> }) {
  const { message } = App.useApp()
  const { t } = useTranslation(), root = useRef<HTMLDivElement>(null), following = useRef(true)
  useEffect(() => { if (following.current && root.current) root.current.scrollTop = root.current.scrollHeight }, [history])
  async function loadOlder() { const el = root.current, height = el?.scrollHeight ?? 0, top = el?.scrollTop ?? 0; following.current = false; await older(); requestAnimationFrame(() => { if (el) el.scrollTop = top + el.scrollHeight - height }) }
  return <div ref={root} className={styles.timeline} onScroll={() => { const el = root.current; if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64 }}>
    {history?.next_cursor && <Button block type="text" loading={reading} onClick={() => void loadOlder()}>{t('codingAgent.older')}</Button>}
    {(history?.truncated || history?.evicted) && <Alert type="info" title={t('codingAgent.trimmed')} />}
    {!history?.items.length && !reading && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('codingAgent.empty')} />}
    {history?.items.map((item) => <article key={`${item.turn_id}:${item.id}`} className={styles.item} data-kind={item.kind}>
      {item.kind === 'userMessage' || item.kind === 'agentMessage' || item.kind === 'plan' ? <>
        <div className={styles['item-meta']}>{item.kind === 'userMessage' ? t('codingAgent.you') : item.kind === 'plan' ? 'Plan' : 'Codex'}{item.phase && <span>{t(`codingAgent.${item.phase}`, { defaultValue: item.phase })}</span>}</div>
        <div className={styles.markdown}><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: ({ alt }) => <span>{alt || '[图片]'}</span>, a: ({ href, children }) => <a href={/^https?:\/\//i.test(href ?? '') ? href : undefined} target="_blank" rel="noreferrer">{children}</a> }}>{item.text}</ReactMarkdown></div>
      </> : <details className={styles.process} open={item.status === 'inProgress'}><summary><span>{t(`codingAgent.${item.title || item.kind}`, { defaultValue: item.title || item.kind })}</span><small>{t(`codingAgent.${item.status}`, { defaultValue: item.status ?? '' })}</small></summary>{item.text && <pre>{item.text}</pre>}{item.files?.map((file) => <div key={file.path}><strong>{file.path}</strong><pre>{file.diff}</pre></div>)}</details>}
      {item.kind === 'agentMessage' && !!item.text && <Button type="text" size="small" onClick={() => { void writeClipboardText(item.text).then(() => message.success(t('codingAgent.copied'))).catch((e: Error) => message.error(e.message)) }}>{t('codingAgent.copy')}</Button>}
      {item.images?.map((index) => <TimelineImage key={index} api={api} scope={scope} session={session} turn={item.turn_id} item={item.id} index={index} />)}
      {item.truncated && <small>{t('codingAgent.trimmed')}</small>}
    </article>)}
    {reading && <div className={styles.loading}><Spin size="small" /><span>{t('codingAgent.loading')}</span></div>}
  </div>
}

function TimelineImage({ api, scope, session, turn, item, index }: { api: CodingAgentGateway; scope: CodingAgentScope; session: string; turn: string; item: string; index: number }) {
  const { source_id, generation } = scope
  const load = useCallback((signal: AbortSignal) => api.image({ source_id, generation }, session, turn, item, index, signal), [api, source_id, generation, session, turn, item, index])
  return <CodingAgentImage load={load} />
}
