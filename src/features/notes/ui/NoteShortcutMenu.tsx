import { CornerDownLeft, Route, SquareTerminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { noteSlashMatches } from '../model/commandShortcut'
import styles from './Notes.module.scss'

type Shortcut = ReturnType<typeof noteSlashMatches>[number]

export function NoteShortcutMenu({ id, items, selected, choose }: {
  id?: string
  items: readonly Shortcut[]
  selected: number
  choose: (kind: Shortcut['id']) => void
}) {
  const { t } = useTranslation()
  return <div className={styles['shortcut-anchor']}>
    <div id={id} className={styles['shortcut-menu']}>
      {items.map((item, index) => {
        const Icon = item.id === 'command' ? SquareTerminal : Route
        const active = index === selected
        return <button key={item.id} type="button" tabIndex={-1} data-active={active}
          onMouseDown={event => event.preventDefault()} onClick={() => choose(item.id)}>
          <Icon size={16} aria-hidden="true" />
          <span>{t(item.id === 'command' ? 'notes.commandBlock' : 'notes.forward.title')}</span>
          {active && <CornerDownLeft size={14} aria-hidden="true" className={styles['shortcut-enter']} />}
        </button>
      })}
    </div>
  </div>
}
