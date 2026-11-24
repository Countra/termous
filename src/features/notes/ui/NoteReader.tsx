import { App } from 'antd'
import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteMarkdown, type Note, type NoteInputBinding } from '#entities/note'
import { getTermousBridge } from '#shared/bridge'
import type { NoteSearchLocation } from '#common/contracts'
import { revealNoteSearch } from '../model/highlightNoteSearch'
import styles from './Notes.module.scss'

export function NoteReader({ note, insert, capture, verify, references, variant, search }: {
  note: Note; references?: ReactNode
  insert?: (text: string, binding: NoteInputBinding) => boolean
  capture?: () => NoteInputBinding | undefined
  verify?: (signal: AbortSignal) => Promise<boolean>
  variant?: 'library' | 'workbench'
  search?: NoteSearchLocation | null
}) {
  const { t, i18n } = useTranslation()
  const { message } = App.useApp()
  const article = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (search === undefined || !article.current) return
    const cleanup = search && revealNoteSearch(article.current, search)
    if (cleanup) return cleanup
    const scroll = article.current.closest<HTMLElement>('[data-note-document-scroll]')
    if (scroll) scroll.scrollTop = 0
    void message.info(t('appSearch.outdated'))
  }, [search, t, message])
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
    <article ref={article} className={styles.reader} data-variant={variant}>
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
          searchPositions={!!search}
          target={insert && capture ? {id: note.id, capture, verify, insert} : undefined} />
      </div>
      {references}
    </article>
  )
}
