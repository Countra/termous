import { useTranslation } from 'react-i18next'
import { CircleAlert } from 'lucide-react'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentActivityText } from './CodingAgentActivityText'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import type { CodingAgentMessageContext } from './messageContext'
import { activityKind, activityIcons, activitySubject } from './activityPresentation'
import { CodingAgentToolStep } from './CodingAgentToolStep'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentProcess({ items, anchor, turnStatus, live, thinking, expanded, onExpand, ...context }: CodingAgentMessageContext & {
  items: CodingAgentItem[]; anchor: string; turnStatus?: string; live: boolean; thinking: boolean; expanded?: boolean; onExpand: (expanded: boolean) => void
}) {
  const { t } = useTranslation()
  const interrupted = turnStatus === 'interrupted'
  const terminal = turnStatus === 'completed' || turnStatus === 'failed' || interrupted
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
  const activeSummary = live && !!active
  return <CodingAgentDisclosure anchor={anchor} expanded={expanded} onExpand={onExpand} detailClass={styles.branch} label={<>
    <Icon size={14} aria-hidden="true" />
    <span className={styles.summary} aria-live="polite">
      {activeSummary || live && thinking
        ? <CodingAgentActivityText summary={activeSummary} command={kind === 'command'}>{title}</CodingAgentActivityText>
        : title}
    </span>
    {failed && <CircleAlert size={13} className={styles.failure} aria-label={t('codingAgent.failed')} />}
  </>}>
    {items.map(item => <CodingAgentToolStep key={item.id}
      item={interrupted && item.status === 'inProgress' ? { ...item, status: 'interrupted' } : item}
      running={isRunning(item)} highlight={live && item === active} {...context} />)}
  </CodingAgentDisclosure>
}
