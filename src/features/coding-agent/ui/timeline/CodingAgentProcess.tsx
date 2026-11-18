import { useTranslation } from 'react-i18next'
import { CircleAlert, LoaderCircle } from 'lucide-react'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import type { CodingAgentMessageContext } from './messageContext'
import { activityKind, activityIcons, activitySubject } from './activityPresentation'
import { CodingAgentToolStep } from './CodingAgentToolStep'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentProcess({ items, turnStatus, expanded, onExpand, ...context }: CodingAgentMessageContext & {
  items: CodingAgentItem[]; turnStatus?: string; expanded?: boolean; onExpand: (expanded: boolean) => void
}) {
  const { t } = useTranslation()
  const kinds = [...new Set(items.map(activityKind))]
  const terminal = turnStatus === 'completed' || turnStatus === 'failed' || turnStatus === 'interrupted'
  // 计划进度是持续更新的合成项，不参与原生工具的开始与完成判断。
  const isRunning = (item: CodingAgentItem) => !terminal && item.kind !== 'planProgress' && item.status === 'inProgress'
  let active: CodingAgentItem | undefined
  for (const item of items) if (isRunning(item)) active = item
  const Icon = activityIcons[active ? activityKind(active) : kinds[0]]
  const title = active
    ? t('codingAgent.activityRunning', { detail: activitySubject(active) || t(`codingAgent.activity.${activityKind(active)}`) })
    : kinds.map(kind => t(`codingAgent.activity.${kind}`)).join(t('codingAgent.activitySeparator'))
  const failed = !active && items.some(item => ['failed', 'error', 'declined'].includes(item.status ?? ''))
  return <CodingAgentDisclosure anchor={JSON.stringify([items[0].turn_id, items[0].id])} expanded={expanded} onExpand={onExpand} detailClass={styles.branch} label={<>
    <Icon size={14} /><span className={styles.summary}>{title}</span>
    {failed && <CircleAlert size={13} className={styles.failure} aria-label={t('codingAgent.failed')} />}
    {active && <LoaderCircle size={13} className={styles.spinner} aria-hidden="true" />}
  </>}>
    {items.map(item => <CodingAgentToolStep key={item.id} item={item} running={isRunning(item)} {...context} />)}
  </CodingAgentDisclosure>
}
