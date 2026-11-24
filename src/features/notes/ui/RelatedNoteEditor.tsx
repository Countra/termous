import { Alert, Button } from 'antd'
import { ArrowUpRight, Check, Link2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Note, NoteDraft, NoteEditState, NoteEditorRequest, NoteGateway, NoteResource } from '#entities/note'
import { TermousApiError } from '#shared/api'
import { ConfirmDialog, EditorModeContext } from '#shared/ui'
import { NoteEditor } from './NoteEditor'
import styles from './RelatedNoteEditor.module.scss'

interface RelatedNoteEditorProps {
  api: NoteGateway
  initial: NoteEditState
  resources: NoteResource[]
  scopeName: string
  active: boolean
  onClose: () => void
  onSaved: (note: Note) => void
  onOpenFullEditor?: (request: NoteEditorRequest) => void
}

export function RelatedNoteEditor({ api, initial, resources, scopeName, active, onClose, onSaved, onOpenFullEditor }: RelatedNoteEditorProps) {
  const { t } = useTranslation()
  const { original } = initial
  const [draft, setDraft] = useState(initial.draft)
  const [dirty, setDirty] = useState(initial.dirty)
  const [discard, setDiscard] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<{ message: string; type: 'warning' | 'error' }>()
  const [saveAsCopy, setSaveAsCopy] = useState(false)
  const inFlight = useRef(false)
  const draftVersion = useRef(0)
  const title = t(original ? 'notes.editing' : 'notes.new')
  const noteTitle = draft.title.trim() || t('notes.title')

  function change(patch: Partial<Pick<NoteDraft, 'title' | 'body'>>) {
    draftVersion.current++
    setDraft(current => ({ ...current, ...patch }))
    setDirty(true)
  }

  function closeDraft() {
    draftVersion.current++
    onClose()
  }

  function close() {
    if (inFlight.current) return
    if (dirty) setDiscard(true)
    else closeDraft()
  }

  async function save() {
    if (inFlight.current || !draft.title.trim()) return
    draftVersion.current++
    inFlight.current = true
    setSaving(true)
    setFailure(undefined)
    try {
      const saved = await api.save(draft, saveAsCopy ? undefined : original)
      onSaved(saved)
    } catch (reason) {
      if (original && !saveAsCopy && reason instanceof TermousApiError && [404, 409, 410].includes(reason.status)) {
        setSaveAsCopy(true)
        setFailure({ message: t('notes.conflict'), type: 'warning' })
      } else {
        setFailure({ message: String(reason), type: 'error' })
      }
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  function openFullEditor() {
    if (inFlight.current) return
    const version = draftVersion.current
    onOpenFullEditor?.({
      draft, original, dirty, saveAsCopy,
      settle: accepted => {
        if (!accepted) return true
        if (draftVersion.current !== version) return false
        closeDraft()
        return true
      },
    })
  }

  return <>
    <section className={styles.editor} role="form" aria-label={title}>
      <header className={styles.header}>
        <EditorModeContext mode={original ? 'edit' : 'create'} label={t(original ? 'notes.edit' : 'notes.workbench.create')}
          title={<h3 className={styles.heading} title={noteTitle}>{noteTitle}</h3>}
          metaTrailing={!original && <span className={styles.binding} title={scopeName}>
            <Link2 size={12} aria-hidden="true" /><span>{scopeName}</span>
          </span>} />
        {onOpenFullEditor && <Button size="small" disabled={saving} iconPlacement="end"
          icon={<ArrowUpRight size={14} aria-hidden="true" />} onClick={openFullEditor}>{t('notes.workbench.fullEditor')}</Button>}
      </header>
      {failure && <Alert className={styles.feedback} showIcon type={failure.type} title={failure.message} />}
      <div className={styles.scroll} data-note-document-scroll>
        <NoteEditor draft={draft} isNew={!original} resources={resources} busy={saving} change={change} variant="workbench" />
      </div>
      <footer className={styles.actions}>
        <Button size="small" disabled={saving} onClick={close}>{t('notes.cancel')}</Button>
        <Button size="small" type="primary" loading={saving} disabled={!draft.title.trim()}
          icon={<Check size={14} aria-hidden="true" />} onClick={() => void save()}>{t(saveAsCopy ? 'notes.saveCopy' : 'notes.save')}</Button>
      </footer>
    </section>
    <ConfirmDialog open={active && discard} title={t('notes.discard')} description={t('notes.workbench.discardDescription')}
      danger confirmLabel={t('notes.discardAction')} cancelLabel={t('notes.cancel')}
      onCancel={() => setDiscard(false)} onConfirm={() => { setDiscard(false); closeDraft() }} />
  </>
}
