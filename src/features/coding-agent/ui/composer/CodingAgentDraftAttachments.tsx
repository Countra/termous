import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentFileReference } from '#common/coding-agent'
import type { CodingAgentDraftImage } from '../../model/draft'
import { codingAgentPathName } from '../../model/userMessage'
import { InlineTextFile } from '../attachments/InlineTextFile'
import { CodingAgentAttachmentImage } from '../attachments/CodingAgentAttachmentImage'
import { CodingAgentPathAttachment } from '../attachments/CodingAgentPathAttachment'
import styles from './CodingAgentComposer.module.scss'

export function CodingAgentDraftAttachments({ images, files, removeImage, removeFile }: {
  images: CodingAgentDraftImage[]
  files: CodingAgentFileReference[]
  removeImage: (id: string) => void
  removeFile: (file: CodingAgentFileReference) => void
}) {
  const { t } = useTranslation()
  if (!images.length && !files.length) return null
  return <div className={styles.attachments}>
    {images.map(image => <div key={image.id} className={styles['draft-attachment']}>
      {image.text !== undefined ? <InlineTextFile file={{ name: image.name, text: image.text }} /> : <CodingAgentAttachmentImage id={image.id} label={image.name} source={{ kind: 'local', blob: image.blob }} showName />}
      <button type="button" className={styles['remove-attachment']} aria-label={t('codingAgent.removeAttachment', { name: image.name })}
        onClick={() => removeImage(image.id)}><X size={12} aria-hidden="true" /></button>
    </div>)}
    {files.map(file => {
      const name = codingAgentPathName(file.path)
      return <div key={file.path} className={styles['draft-attachment']}>
        <CodingAgentPathAttachment name={name} path={file.path} kind={file.kind === 'directory' ? 'directory' : undefined} />
        <button type="button" className={styles['remove-attachment']} aria-label={t('codingAgent.removeAttachment', { name })}
          onClick={() => removeFile(file)}><X size={12} aria-hidden="true" /></button>
      </div>
    })}
  </div>
}
