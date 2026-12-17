import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentCopyButton } from './CodingAgentCopyButton'
import type { CodingAgentMessageContext } from './messageContext'
import { projectUserMessage } from '../../model/userMessage'
import { CodingAgentMarkdown } from './CodingAgentMarkdown'
import { CodingAgentAttachments } from './CodingAgentAttachments'
import { InlineTextFile } from '../attachments/InlineTextFile'
import { CodingAgentPlan } from './CodingAgentPlan'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentMessage({ item, api, scope, session, directory, finalAnswer = false }: CodingAgentMessageContext & { item: CodingAgentItem; finalAnswer?: boolean }) {
  const { t, i18n } = useTranslation()
  const user = item.kind === 'userMessage'
  const timestamp = user ? item.started_at_ms : item.completed_at_ms
  const date = timestamp ? new Date(timestamp) : undefined
  const completed = date && Number.isFinite(date.getTime()) ? date : undefined
  const imageCount = item.images?.length ?? 0
  const display = useMemo(() => item.kind === 'userMessage' ? projectUserMessage(item.text, imageCount) : { text: item.text }, [item.kind, item.text, imageCount])
  const context = { api, scope, session, item }
  const body = <div className={styles.markdown}><CodingAgentMarkdown {...context} directory={directory} text={display.text} /></div>
  return <article data-history-row={JSON.stringify([item.turn_id, item.id])} className={styles.message} data-kind={item.kind}>
    {item.kind === 'reasoning' && <small>{t('codingAgent.reasoning')}</small>}
    <CodingAgentAttachments {...context} files={display.files} />
    {display.inlineFiles?.map((file,index)=><InlineTextFile key={index} file={file}/>)}
    {display.text.trim() && (item.kind === 'plan' ? <CodingAgentPlan text={item.text}>{body}</CodingAgentPlan> : body)}
    {item.delivery === 'async' && !!item.async_questions?.length && <section className={styles['async-questions']}>
      <small>{t('codingAgent.asyncQuestions')}</small>
      {item.async_questions.map(({ title, options }, index) => <div key={index}>
        <strong>{title}</strong>
        {!!options?.length && <ul>{options.map((option, idx) => <li key={idx}>{option}</li>)}</ul>}
      </div>)}
    </section>}
    {item.truncated && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
    {(user || finalAnswer) && (completed || !!display.text.trim()) && <div className={styles['message-actions']}>
      {completed && <time dateTime={completed.toISOString()}>{completed.toLocaleString(i18n?.language, { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>}
      {!!display.text.trim() && <CodingAgentCopyButton text={display.text} label={t('codingAgent.copy')} />}</div>}
  </article>
}
