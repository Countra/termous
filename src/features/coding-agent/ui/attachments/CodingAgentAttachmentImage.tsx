import { useState } from 'react'
import { ImagePreview, ImageThumbnail } from '#shared/ui'
import type { ImageThumbnailSource } from '#shared/ui'
import styles from './CodingAgentAttachment.module.scss'

export function CodingAgentAttachmentImage({ id, label, source, compact, showName }: {
  id: string; label: string; source: ImageThumbnailSource; compact?: boolean; showName?: boolean
}) {
  const [open, setOpen] = useState(false)
  const load = source.kind === 'local' ? async () => source.blob : source.load
  return <>
    <button type="button" className={styles.image} data-compact={compact || undefined} data-named={showName || undefined}
      aria-label={label} onClick={() => setOpen(true)}>
      <ImageThumbnail source={source} alt="" />
      {showName && <span className={styles['image-name']}>{label}</span>}
    </button>
    <ImagePreview source={open ? { id, title: label, load } : undefined} onClose={() => setOpen(false)} />
  </>
}
