import { useTranslation } from 'react-i18next'
import { CircleAlert, LoaderCircle } from 'lucide-react'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import type { CodingAgentMessageContext } from './messageContext'
import { activityKind, activityIcons, activitySubject } from './activityPresentation'
import { CodingAgentToolStep } from './CodingAgentToolStep'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentProcess({ items, turnStatus, thinking, expanded, onExpand, ...context }: CodingAgentMessageContext & {
  items: CodingAgentItem[]; turnStatus?: string; thinking: boolean; expanded?: boolean; onExpand: (expanded: boolean) => void
}) {
  const { t } = useTranslation()
  const terminal = turnStatus === 'completed' || turnStatus === 'failed' || turnStatus === 'interrupted'
  // 计划进度是持续更新的合成项，不参与原生工具的开始与完成判断。
  const isRunning = (item: CodingAgentItem) => !terminal && item.kind !== 'planProgress' && item.status === 'inProgress'
  let active: CodingAgentItem | undefined
  for (const item of items) if (isRunning(item)) active = item
  const kind = active ? activityKind(active) : thinking ? 'reasoning' : activityKind(items[0])
  const Icon = activityIcons[kind]
  let title: string
  if (active) title = t('codingAgent.activityRunning', { detail: activitySubject(active) || t(`codingAgent.activity.${kind}`) })
  else if (thinking) title = t('codingAgent.thinking')
  else title = [...new Set(items.map(activityKind))].map(kind => t(`codingAgent.activity.${kind}`)).join(t('codingAgent.activitySeparator'))
  const failed = !active && !thinking && items.some(item => ['failed', 'error', 'declined'].includes(item.status ?? ''))
  return <CodingAgentDisclosure anchor={JSON.stringify([items[0].turn_id, items[0].id])} expanded={expanded} onExpand={onExpand} detailClass={styles.branch} label={<>
    <Icon size={14} aria-hidden="true" />
    <span className={thinking ? `${styles.summary} ${styles.thinking}` : styles.summary} aria-live="polite">{title}</span>
    {failed && <CircleAlert size={13} className={styles.failure} aria-label={t('codingAgent.failed')} />}
    {active && <LoaderCircle size={13} className={styles.spinner} aria-hidden="true" />}
  </>}>
    {items.map(item => <CodingAgentToolStep key={item.id} item={item} running={isRunning(item)} {...context} />)}
  </CodingAgentDisclosure>
}
