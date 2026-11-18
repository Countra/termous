import { useTranslation } from 'react-i18next'
import { CircleAlert, LoaderCircle } from 'lucide-react'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import type { CodingAgentMessageContext } from './messageContext'
import { activityKind, activityIcons } from './activityPresentation'
import { CodingAgentToolStep } from './CodingAgentToolStep'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentProcess({ items, expanded, onExpand, ...context }: CodingAgentMessageContext & {
  items: CodingAgentItem[]; expanded?: boolean; onExpand: (expanded: boolean) => void
}) {
  const { t } = useTranslation()
  const kinds = [...new Set(items.map(activityKind))]
  const Icon = activityIcons[kinds[0]]
  const title = kinds.map(kind => t(`codingAgent.activity.${kind}`)).join(t('codingAgent.activitySeparator'))
  const failed = items.some(item => ['failed', 'error', 'declined'].includes(item.status ?? ''))
  const busy = items.some(item => item.status === 'inProgress')
  return <CodingAgentDisclosure anchor={JSON.stringify([items[0].turn_id, items[0].id])} expanded={expanded} onExpand={onExpand} detailClass={styles.branch} label={<>
    <Icon size={14} /><span className={styles.summary}>{title}</span>
    {failed && <CircleAlert size={13} className={styles.failure} aria-label={t('codingAgent.failed')} />}
    {busy && <LoaderCircle size={13} className={styles.spinner} aria-label={t('codingAgent.inProgress')} />}
  </>}>
    {items.map(item => <CodingAgentToolStep key={item.id} item={item} {...context} />)}
  </CodingAgentDisclosure>
}
