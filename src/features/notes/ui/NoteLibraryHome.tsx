import { Button } from 'antd'
import { BookOpen, ChevronRight, Clock3, FileText, NotebookPen, PanelLeft, Plus } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { NoteGroup } from '#entities/note'
import type { RecentNote } from '../model/useRecentNotes'
import styles from './NoteLibraryHome.module.scss'

export function NoteLibraryHome({recent, groups, emptyLibrary, busy, create, openNote, openSidebar}: {
  recent: RecentNote[]; groups: NoteGroup[]; emptyLibrary: boolean; busy: boolean
  create: () => void; openNote: (id: string) => void; openSidebar?: () => void
}) {
  const {t, i18n} = useTranslation()
  const headingId = useId()
  const empty = emptyLibrary && recent.length === 0
  const Icon = empty ? NotebookPen : BookOpen
  const action = empty
    ? <Button size="small" disabled={busy} icon={<Plus size={15} aria-hidden="true" />} onClick={create}>{t('notes.new')}</Button>
    : openSidebar && <Button size="small" type="text" icon={<PanelLeft size={15} aria-hidden="true" />} onClick={openSidebar}>
      {t('notes.browse')}
    </Button>
  const introduction = <header className={styles.intro}>
    <span className={styles['intro-icon']}><Icon size={22} strokeWidth={1.65} aria-hidden="true" /></span>
    <h2>{t(empty ? 'notes.emptyLibrary' : 'notes.select')}</h2>
    {action}
  </header>

  if (!recent.length) return <div className={styles.home}>{introduction}</div>

  const language = i18n?.language
  const groupNames = new Map(groups.map(group => [group.id, group.name]))
  const today = new Date()
  const day = today.toDateString()
  const year = today.getFullYear()
  const clock = new Intl.DateTimeFormat(language, {hour: 'numeric', minute: '2-digit'})
  const date = new Intl.DateTimeFormat(language, {month: 'short', day: 'numeric'})
  const oldDate = new Intl.DateTimeFormat(language, {year: 'numeric', month: 'short', day: 'numeric'})
  const timestamp = new Intl.DateTimeFormat(language, {dateStyle: 'medium', timeStyle: 'short'})

  return <div className={styles.home}>
    {introduction}
    <section className={styles.recent} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles['recent-title']}><Clock3 size={16} strokeWidth={1.75} aria-hidden="true" />{t('notes.recent')}</h3>
      <ul className={styles.list}>
        {recent.map(item => {
          const openedAt = new Date(item.openedAt)
          const group = groupNames.get(item.group_id)
          const format = openedAt.toDateString() === day ? clock : openedAt.getFullYear() === year ? date : oldDate
          return <li key={item.id}>
            <button className={styles.row} type="button" disabled={busy} onClick={() => openNote(item.id)}>
              <span className={styles['file-icon']}><FileText size={16} strokeWidth={1.7} aria-hidden="true" /></span>
              <span className={styles.label}>
                <span className={styles.title} title={item.title}>{item.title}</span>
                {group && <span className={styles.group} title={group}>{group}</span>}
              </span>
              <time dateTime={openedAt.toISOString()} title={timestamp.format(openedAt)}>{format.format(openedAt)}</time>
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </li>
        })}
      </ul>
    </section>
  </div>
}
