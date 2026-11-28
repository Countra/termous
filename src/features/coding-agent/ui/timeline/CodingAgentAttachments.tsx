import { AtSign, BookOpen, File, Music } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import type { MentionedFile } from '../../model/userMessage'
import { CodingAgentImage } from '../CodingAgentImage'
import { CodingAgentPathAttachment } from '../attachments/CodingAgentPathAttachment'
import type { CodingAgentMessageContext } from './messageContext'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentAttachments({ item, files, ...context }: CodingAgentMessageContext & { item: CodingAgentItem; files?: MentionedFile[] }) {
  const { t } = useTranslation()
  const attachments = item.attachments?.filter(value => value.kind !== 'inlineImage')
  if (!attachments?.length && !item.images?.length && !files?.length) return null
  return <div className={styles.attachments} data-user-attachments={item.kind === 'userMessage' || undefined}>
    {!!item.images?.length && <div className={styles['attachment-row']}>
      {item.images.map((index, order) => <CodingAgentImage key={index} index={index} title={t('codingAgent.numberedImage', { number: order + 1 })} item={item} {...context} />)}
    </div>}
    {!!(files?.length || attachments?.length) && <div className={styles['attachment-row']}>
      {files?.map(file => <CodingAgentPathAttachment key={file.path} {...file} />)}
      {attachments?.map(({ name, kind }, i) => {
        const audio = /audio/i.test(kind), Icon = audio ? Music : kind === 'skill' ? BookOpen : kind === 'mention' ? AtSign : File
        return <span className={styles.attachment} key={i}><Icon size={14} /><span>{name || (audio ? t('codingAgent.audio') : kind)}</span></span>
      })}
    </div>}
  </div>
}
