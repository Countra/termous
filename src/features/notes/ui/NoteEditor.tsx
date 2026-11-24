import { useTranslation } from 'react-i18next'
import type { NoteDraft, NoteResource } from '#entities/note'
import styles from './Notes.module.scss'
import { NoteDocumentEditor } from './NoteDocumentEditor'

export function NoteEditor({ draft, isNew, resources, busy, change, variant }: {
  draft: Pick<NoteDraft, 'title' | 'body'>; isNew: boolean; resources: NoteResource[]; busy: boolean
  change: (patch: Partial<Pick<NoteDraft, 'title' | 'body'>>) => void
  variant?: 'workbench'
}) {
  const { t } = useTranslation()

  return (
    <div className={styles.editor} data-variant={variant}>
      <input type="text" className={styles['editor-title']} autoFocus={isNew || variant === 'workbench'} disabled={busy}
        aria-label={t('notes.name')} placeholder={t('notes.titlePlaceholder')}
        value={draft.title} onChange={event => change({ title: event.target.value })} />
      <NoteDocumentEditor value={draft.body} resources={resources} disabled={busy} variant={variant} onChange={body => change({ body })} />
    </div>
  )
}
