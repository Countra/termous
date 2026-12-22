import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { NoteDraft, NoteResource } from '#entities/note'
import type { NoteSaveInput } from '../model/useNoteSave'
import styles from './Notes.module.scss'
import { NoteDocumentEditor } from './NoteDocumentEditor'

export function NoteEditor({ draft, resources, defaultSshId, busy, change, variant, saveInput }: {
  draft: Pick<NoteDraft, 'title' | 'body'>; resources: NoteResource[]; busy: boolean
  change: (patch: Partial<Pick<NoteDraft, 'title' | 'body'>>) => void
  variant?: 'workbench'
  defaultSshId?: string
  saveInput: NoteSaveInput
}) {
  const { t } = useTranslation()
  const titleErrorId = useId()

  return (
    <div className={styles.editor} data-variant={variant}>
      <div className={styles['title-field']}>
        <input ref={saveInput.title} type="text" className={styles['editor-title']} autoFocus disabled={busy}
          aria-label={t('notes.name')} placeholder={t('notes.titlePlaceholder')} aria-required="true"
          aria-invalid={saveInput.titleRequired || undefined} aria-describedby={saveInput.titleRequired ? titleErrorId : undefined}
          value={draft.title} onChange={event => change({ title: event.target.value })} />
        {saveInput.titleRequired && <p id={titleErrorId} className={styles['title-error']} role="status">{t('notes.titleRequired')}</p>}
      </div>
      <NoteDocumentEditor value={draft.body} defaultSshId={defaultSshId} resources={resources} disabled={busy} variant={variant}
        checkSave={saveInput.checkBody} onChange={body => change({ body })} />
    </div>
  )
}
