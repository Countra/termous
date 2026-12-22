import { Alert, Button, Tooltip } from 'antd'
import { ArrowUpRight, Link2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { createNoteEdit, type Note, type NoteDraft, type NoteEditState, type NoteEditorRequest, type NoteGateway, type NoteResource } from '#entities/note'
import { EditorModeContext } from '#shared/ui'
import { useNoteSave } from '../model/useNoteSave'
import { NoteEditor } from './NoteEditor'
import { NoteExitDialog } from './NoteExitDialog'
import { NoteSaveActions } from './NoteSaveActions'
import styles from './RelatedNoteEditor.module.scss'

interface RelatedNoteEditorProps {
  api: NoteGateway
  initial: NoteEditState
  resources: NoteResource[]
  defaultSshId?: string
  scopeName: string
  active: boolean
  onClose: () => void
  onSaved: (note: Note) => void
  onOpenFullEditor?: (request: NoteEditorRequest) => void
}

export function RelatedNoteEditor({ api, initial, resources, defaultSshId, scopeName, active, onClose, onSaved, onOpenFullEditor }: RelatedNoteEditorProps) {
  const { t } = useTranslation()
  const [edit, setEdit] = useState(initial)
  const { draft, original, dirty } = edit
  const draftVersion = useRef(0)
  const noteSave = useNoteSave({ api, edit, blocked: !active,
    onSaving: () => { draftVersion.current++ }, onSaved: saved => {
      setEdit(createNoteEdit(saved))
      onSaved(saved)
    } })
  const { saving, saveAsCopy } = noteSave.controls
  const title = t(original ? 'notes.editing' : 'notes.new')
  const noteTitle = draft.title.trim() || t('notes.title')

  function change(patch: Partial<Pick<NoteDraft, 'title' | 'body'>>) {
    draftVersion.current++
    setEdit(current => ({ ...current, draft: { ...current.draft, ...patch }, dirty: true }))
  }

  function closeDraft() {
    draftVersion.current++
    onClose()
  }

  function openFullEditor() {
    if (noteSave.inFlight.current) return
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
    <section className={styles.editor} role="form" aria-label={title} {...noteSave.shortcutProps}>
      <header className={styles.header}>
        <EditorModeContext mode={original ? 'edit' : 'create'} label={t(original ? 'notes.edit' : 'notes.workbench.create')}
          title={<h3 className={styles.heading} title={noteTitle}>{noteTitle}</h3>}
          metaTrailing={!original && <span className={styles.binding} title={scopeName}>
            <Link2 size={12} aria-hidden="true" /><span>{scopeName}</span>
          </span>} />
        <NoteSaveActions {...noteSave.controls} busy={saving} onDone={() => noteSave.requestExit(closeDraft)} tools={onOpenFullEditor && (
          <Tooltip title={t('notes.workbench.fullEditor')} placement="bottomRight">
            <Button type="text" size="small" className={styles['full-editor']} disabled={saving} aria-label={t('notes.workbench.fullEditor')}
              icon={<ArrowUpRight size={15} aria-hidden="true" />} onClick={openFullEditor} />
          </Tooltip>
        )} />
      </header>
      {noteSave.feedback && <Alert className={styles.feedback} showIcon {...noteSave.feedback} />}
      <div className={styles.scroll} data-note-document-scroll>
        <NoteEditor draft={draft} defaultSshId={defaultSshId} resources={resources} busy={saving} change={change} variant="workbench" saveInput={noteSave.input} />
      </div>
    </section>
    {active && noteSave.exitDialog && <NoteExitDialog {...noteSave.exitDialog} />}
  </>
}
