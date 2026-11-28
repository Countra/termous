import { Button, Tooltip } from 'antd'
import { FileText, Pencil } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { NoteSummary } from '#entities/note'
import styles from './RelatedNotes.module.scss'

export function RelatedNotesList({ items, query, onOpen }: {
  items: NoteSummary[]
  query: string
  onOpen: (id: string, quickEdit?: boolean) => void
}) {
  const { t, i18n } = useTranslation()
  const dateFormat = new Intl.DateTimeFormat(i18n?.resolvedLanguage ?? i18n?.language, { month: 'short', day: 'numeric' })
  const pattern = query ? new RegExp(query.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), 'iu') : undefined

  return <ul className={styles.list} role="list" aria-label={t('notes.list')}>
    {items.map(item => {
      const updated = new Date(item.updated_at)
      const date = Number.isFinite(updated.getTime()) ? dateFormat.format(updated) : ''
      const tags = item.tags ?? []
      const matchedTag = pattern && tags.find(tag => pattern.test(tag))
      const displayedTags = matchedTag ? [matchedTag, ...tags.filter(tag => tag !== matchedTag)].slice(0, 2) : tags.slice(0, 2)
      return <li key={item.id} className={styles.item}>
        <button type="button" className={styles.row} data-note-id={item.id} aria-label={item.title} onClick={() => onOpen(item.id)}>
          <span className={styles['row-icon']} aria-hidden="true"><FileText size={16} strokeWidth={1.7} /></span>
          <span className={styles['row-copy']}>
            <strong title={item.title}>{highlightMatch(item.title, pattern)}</strong>
            {(date || displayedTags.length > 0) && <span className={styles.meta}>
              {displayedTags.length > 0 && <span className={styles.tags} title={tags.join(' · ')}>
                {displayedTags.map(tag => <span key={tag} className={styles.tag}>{highlightMatch(tag, pattern)}</span>)}
              </span>}
              {date && <time dateTime={item.updated_at}>{date}</time>}
            </span>}
          </span>
        </button>
        <Tooltip title={t('notes.edit')} placement="left">
          <Button className={styles['edit-button']} size="small" type="text" aria-label={t('notes.workbench.editItem', { name: item.title })}
            icon={<Pencil size={14} aria-hidden="true" />} onClick={() => onOpen(item.id, true)} />
        </Tooltip>
      </li>
    })}
  </ul>
}

function highlightMatch(text: string, pattern?: RegExp) {
  const match = pattern?.exec(text)
  if (!match) return text
  return <>{text.slice(0, match.index)}<mark className={styles.match}>{match[0]}</mark>{text.slice(match.index + match[0].length)}</>
}
