import { Check, CircleAlert } from 'lucide-react'
import { activityIcons, activityKind, activitySubject } from './activityPresentation'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentActivityText } from './CodingAgentActivityText'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import type { CodingAgentMessageContext } from './messageContext'
import { CodingAgentAttachments } from './CodingAgentAttachments'
import { CodingAgentInlineDiff } from './CodingAgentInlineDiff'
import { fileDiffTruncated } from '../../model/fileChanges'
import { CodingAgentOutputSection } from './CodingAgentOutputSection'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentToolStep({ item, running, highlight, ...context }: CodingAgentMessageContext & {
  item: CodingAgentItem; running: boolean; highlight: boolean
}) {
  const { t } = useTranslation()
  const kind = activityKind(item), Icon = activityIcons[kind]
  const shell = item.kind === 'commandExecution'
  const title = activitySubject(item) || t(`codingAgent.${item.kind}`, { defaultValue: item.kind })
  const summary = running ? t('codingAgent.activityRunning', { detail: title }) : item.subject ? `${t(`codingAgent.activity.${kind}`)} · ${title}` : title
  const failed = ['failed', 'error', 'declined'].includes(item.status ?? '')
  return <CodingAgentDisclosure anchor={JSON.stringify(['step', item.turn_id, item.id])} className={styles.step} detailClass={styles.detail} label={<>
    <Icon size={14} aria-hidden="true" />
    <span className={styles.summary}>
      {highlight ? <CodingAgentActivityText command={kind === 'command'}>{summary}</CodingAgentActivityText> : summary}
    </span>
    {failed && <CircleAlert size={13} className={styles.failure} aria-label={t('codingAgent.failed')} />}
  </>}>
    {item.files?.map((file, index) => <CodingAgentInlineDiff key={`${index}:${file.path}`} file={file} truncated={fileDiffTruncated(file, item)} />)}
    {(shell || item.text || item.status && !item.files?.length) && <div className={styles.output}>
      {shell && <div className={styles.caption}>Shell</div>}
      {shell && item.title && <CodingAgentOutputSection kind="command" text={item.title} />}
      {item.text && <CodingAgentOutputSection kind="result" text={item.text} wrap={!shell} />}
      {item.status && <div className={styles.status} data-failed={failed}>{item.status === 'completed' && <Check size={13} />}{(item.status === 'completed' ? t('codingAgent.toolCompleted') : t(`codingAgent.${item.status}`, { defaultValue: item.status }))}</div>}
    </div>}
    <CodingAgentAttachments item={item} {...context} />
    {item.truncated && <small>{t('codingAgent.trimmed')}</small>}
    {!item.text && !item.title && !item.status && !item.files?.length && !item.images?.length && !item.attachments?.length && <small>{t('codingAgent.noDetails')}</small>}
  </CodingAgentDisclosure>
}
