import { useCallback } from 'react'
import { App, Button } from 'antd'
import { Copy } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useTranslation } from 'react-i18next'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentItem, CodingAgentScope } from '#common/coding-agent'
import { writeClipboardText } from '#shared/clipboard'
import { CodingAgentImage } from '../CodingAgentImage'
import { CodingAgentPlan } from './CodingAgentPlan'
import styles from './CodingAgentTimeline.module.scss'

export interface CodingAgentMessageContext { api: CodingAgentGateway; scope: CodingAgentScope; session: string }

export function CodingAgentMessage({ item, api, scope, session }: CodingAgentMessageContext & { item: CodingAgentItem }) {
  const { message } = App.useApp(), { t } = useTranslation()
  const body = <div className={styles.markdown}><ReactMarkdown remarkPlugins={[remarkGfm]} components={{
      img: ({ alt }) => <span>{alt || '[图片]'}</span>,
      a: ({ href, children }) => <a href={/^https?:\/\//i.test(href ?? '') ? href : undefined} target="_blank" rel="noreferrer">{children}</a>,
    }}>{item.text}</ReactMarkdown></div>
  return <article className={styles.message} data-kind={item.kind}>
    {item.kind === 'plan' ? <CodingAgentPlan text={item.text}>{body}</CodingAgentPlan> : body}
    {item.images?.map(index => <MessageImage key={index} api={api} scope={scope} session={session} item={item} index={index} />)}
    {item.truncated && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
    {item.kind === 'agentMessage' && !!item.text && <div className={styles['message-actions']}><Button type="text" size="small" aria-label={t('codingAgent.copy')} icon={<Copy size={14} />} onClick={() => { void writeClipboardText(item.text).then(() => message.success(t('codingAgent.copied'))).catch((error: Error) => message.error(error.message)) }} /></div>}
  </article>
}

export function MessageImage({ api, scope, session, item, index }: CodingAgentMessageContext & { item: CodingAgentItem; index: number }) {
  const { source_id, generation } = scope
  const load = useCallback((signal: AbortSignal) => api.image({ source_id, generation }, session, item.turn_id, item.id, index, signal), [api, source_id, generation, session, item.turn_id, item.id, index])
  return <CodingAgentImage load={load} />
}
