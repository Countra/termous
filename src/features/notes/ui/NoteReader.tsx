import { App } from 'antd'
import { Terminal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteMarkdown, type Note, type NoteInputBinding } from '#entities/note'
import { getTermousBridge } from '#shared/bridge'
import { SelectControl } from '#shared/ui'
import styles from './Notes.module.scss'

export function NoteReader({ note, insert, capture, verify, terminalTargets, references, variant }: {
  note: Note; references?: ReactNode
  insert?: (text: string, sessionId: string | undefined, binding: NoteInputBinding) => boolean
  capture?: (sessionId?: string) => NoteInputBinding | undefined
  verify?: (signal: AbortSignal) => Promise<boolean>
  terminalTargets?: {value: string; label: string}[]
  variant?: 'library' | 'workbench'
}) {
  const { t, i18n } = useTranslation()
  const { message } = App.useApp()
  const [chosen, setChosen] = useState<string>()
  const sessionId = terminalTargets?.length === 1 ? terminalTargets[0].value :
    terminalTargets?.find(target => target.value === chosen)?.value
  const updatedAt = new Date(note.updated_at)
  const formattedDate = Number.isFinite(updatedAt.getTime())
    ? updatedAt.toLocaleString(i18n?.language, { dateStyle: 'medium', timeStyle: 'short' })
    : ''

  async function openUrl(url: string) {
    try {
      const result = await getTermousBridge()?.external?.openUrl(url)
      if (!result?.ok) void message.error(t('notes.linkFailed'))
    } catch (reason) {
      void message.error(String(reason))
    }
  }

  return (
    <article className={styles.reader} data-variant={variant}>
      <header className={styles['reader-heading']}>
        <h2>{note.title}</h2>
        <div className={styles['reader-meta']}>
          {formattedDate && <small>{t('notes.updated')} <time dateTime={note.updated_at}>{formattedDate}</time></small>}
          {!!note.tags?.length && <div className={styles.tags}>
            {note.tags.map(tag => <span key={tag}>#{tag}</span>)}
          </div>}
        </div>
      </header>
      {!!terminalTargets?.length && <div className={styles.targets}>
        <Terminal size={16} aria-hidden="true" />
        <SelectControl aria-label={t('notes.chooseTerminal')} placeholder={t('notes.chooseTerminal')}
          options={terminalTargets} value={sessionId} onChange={setChosen} />
      </div>}
      <div className={styles['reader-body']}>
        {!note.body && <small>{t('notes.emptyBody')}</small>}
        <NoteMarkdown body={note.body} noteId={note.id} onOpenLink={url => void openUrl(url)} revision={note.revision}
          target={insert && capture && (!terminalTargets || terminalTargets.length > 0) ? {
            id: terminalTargets ? sessionId || '' : note.id,
            capture: () => capture(sessionId),
            verify,
            insert: (text, binding) => insert(text, sessionId, binding),
          } : undefined} />
      </div>
      {references}
    </article>
  )
}
