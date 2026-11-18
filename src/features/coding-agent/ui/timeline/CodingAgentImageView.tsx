import { Images } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentDisclosure } from './CodingAgentDisclosure'
import { CodingAgentImage } from '../CodingAgentImage'
import type { CodingAgentMessageContext } from './messageContext'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentImageView({ items, expanded = false, onExpand, ...context }: CodingAgentMessageContext & {
  items: CodingAgentItem[]; expanded?: boolean; onExpand: (open: boolean) => void
}) {
  const { t } = useTranslation()
  return <CodingAgentDisclosure anchor={JSON.stringify([items[0].turn_id, items[0].id])} expanded={expanded} onExpand={onExpand} label={<><Images size={14} /><span>{items.length === 1 ? t('codingAgent.viewedImage') : t('codingAgent.viewedImages', { count: items.length })}</span></>}>
    <div className={styles.attachments}>{items.map((item, order) => item.images?.length
      ? item.images.map(index => <CodingAgentImage key={`${item.id}:${index}`} item={item} index={index} title={t('codingAgent.numberedImage', { number: order + 1 })} {...context} />)
      : <small key={item.id} className={styles.missing}>{t('codingAgent.noDetails')}</small>)}</div>
  </CodingAgentDisclosure>
}
