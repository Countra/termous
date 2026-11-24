import { App } from 'antd'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteMarkdown, type Note, type NoteInputBinding } from '#entities/note'
import { getTermousBridge } from '#shared/bridge'
import styles from './Notes.module.scss'

export function NoteReader({ note, insert, capture, verify, references, variant }: {
  note: Note; references?: ReactNode
  insert?: (text: string, binding: NoteInputBinding) => boolean
  capture?: () => NoteInputBinding | undefined
  verify?: (signal: AbortSignal) => Promise<boolean>
  variant?: 'library' | 'workbench'
}) {
  const { t, i18n } = useTranslation()
  const { message } = App.useApp()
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
      <div className={styles['reader-body']}>
        {!note.body && <small>{t('notes.emptyBody')}</small>}
        <NoteMarkdown body={note.body} noteId={note.id} onOpenLink={url => void openUrl(url)} revision={note.revision}
          target={insert && capture ? {id: note.id, capture, verify, insert} : undefined} />
      </div>
      {references}
    </article>
  )
}
