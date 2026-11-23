import { useTranslation } from 'react-i18next'
import type { NoteDraft, NoteResource } from '#entities/note'
import styles from './Notes.module.scss'
import { NoteDocumentEditor } from './NoteDocumentEditor'

export function NoteEditor({ draft, isNew, resources, busy, change }: {
  draft: Pick<NoteDraft, 'title' | 'body'>; isNew: boolean; resources: NoteResource[]; busy: boolean
  change: (patch: Partial<Pick<NoteDraft, 'title' | 'body'>>) => void
}) {
  const { t } = useTranslation()

  return (
    <div className={styles.editor}>
      <input type="text" className={styles['editor-title']} autoFocus={isNew} disabled={busy}
        aria-label={t('notes.name')} placeholder={t('notes.titlePlaceholder')}
        value={draft.title} onChange={event => change({ title: event.target.value })} />
      <NoteDocumentEditor value={draft.body} resources={resources} disabled={busy} onChange={body => change({ body })} />
    </div>
  )
}
