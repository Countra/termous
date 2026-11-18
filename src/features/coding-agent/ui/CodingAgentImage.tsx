import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImagePreview, ImageThumbnail } from '#shared/ui'
import type { CodingAgentItem } from '#common/coding-agent'
import type { CodingAgentMessageContext } from './timeline/messageContext'
import styles from './timeline/CodingAgentActivity.module.scss'

export function CodingAgentImage({ api, scope: { source_id, generation }, session, item, index, title, inline = false }: CodingAgentMessageContext & {
  item: CodingAgentItem; index: number; title?: string; inline?: boolean
}) {
  const { t } = useTranslation(), [open, setOpen] = useState(false)
  const { id, turn_id } = item
  const identity = JSON.stringify([source_id, generation, session, turn_id, id, index])
  const load = useCallback(async (signal?: AbortSignal) => {
    const image = await api.image({ source_id, generation }, session, turn_id, id, index, signal)
    signal?.throwIfAborted()
    const bytes = Uint8Array.from(atob(image.data), c => c.charCodeAt(0))
    return new Blob([bytes], { type: image.mime })
  }, [api, source_id, generation, session, turn_id, id, index])
  const label = title || t('codingAgent.viewImage')
  return <><button type="button" className={styles.image} data-inline={inline} aria-label={label} onClick={() => setOpen(true)}>
    <ImageThumbnail source={{ kind: 'remote', key: identity, load }} alt={label} />
  </button><ImagePreview source={open ? { id: identity, title: label, load } : undefined} onClose={() => setOpen(false)} /></>
}
