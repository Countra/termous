import { Alert, Button, Tooltip, type MenuProps } from 'antd'
import { ArrowDown, ArrowUp, Check, ChevronDown, Clock3, Ellipsis, FileSearch, FileText, FolderClosed, GripVertical, Inbox, ListOrdered, RefreshCw } from 'lucide-react'
import { useId, useRef, type DragEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { ungroupedNoteScope, type NoteGroup, type NoteSummary } from '#entities/note'
import { ActionDropdown } from '#shared/ui'
import type { useNoteList } from '../model/useNoteLibrary'
import type { NoteDropTarget, useNoteSidebarDrag } from '../model/useNoteSidebarDrag'
import styles from './NotesSidebar.module.scss'

interface NoteSidebarEntriesProps {
  heading: string
  list: ReturnType<typeof useNoteList>
  scroll: RefObject<HTMLDivElement | null>
  groupIds: ReadonlySet<string>
  destinations: Pick<NoteGroup, 'id' | 'name'>[]
  selectedId: string
  manual: boolean
  reorderable: boolean
  busy: boolean
  filtered: boolean
  clearFilters?: () => void
  drag: ReturnType<typeof useNoteSidebarDrag>
  selectNote: (id: string) => void
  changeSort: (manual: boolean) => void
  moveNote: (note: NoteSummary, target: NoteDropTarget) => void
  refresh: () => void
}

export function NoteSidebarEntries({
  heading, list, scroll, groupIds, destinations, selectedId, manual, reorderable, busy, filtered,
  clearFilters, drag, selectNote, changeSort, moveNote, refresh,
}: NoteSidebarEntriesProps) {
  const { t } = useTranslation()
  const headingId = useId()
  const headingRef = useRef<HTMLHeadingElement>(null)
  const draggedIndex = drag.active ? list.items.findIndex(item => item.id === drag.active?.id) : -1
  const targets = drag.active?.target
  const sortLabel = t(manual ? 'notes.sortManual' : 'notes.sortRecent')
  const sortItems: MenuProps['items'] = [
    {key: 'recent', label: t('notes.sortRecent'), icon: <Clock3 size={14} />, extra: !manual && <Check size={14} />},
    {key: 'manual', label: t('notes.sortManual'), icon: <ListOrdered size={14} />, extra: manual && <Check size={14} />},
  ]

  return (
    <section className={styles.entries} aria-labelledby={headingId} aria-busy={list.loading || busy}>
      <header className={styles['entries-heading']}>
        <h3 id={headingId} ref={headingRef} tabIndex={-1} title={heading}>{heading}</h3>
        <div className={styles['list-actions']}>
          <ActionDropdown placement="bottomRight"
            menu={{items: sortItems, selectable: true, selectedKeys: [manual ? 'manual' : 'recent'],
              onClick: ({key, domEvent}) => {
                if (domEvent.type === 'keydown') headingRef.current?.focus({preventScroll: true})
                changeSort(key === 'manual')
              }}}>
            <Button type="text" aria-haspopup="menu" aria-label={t('notes.sortBy', {sort: sortLabel})} disabled={busy}
              className={styles['sort-button']}>
              {sortLabel}<ChevronDown size={12} />
            </Button>
          </ActionDropdown>
          <Tooltip title={t('notes.refresh')}>
            <Button type="text" className={styles['section-action']} aria-label={t('notes.refresh')} icon={<RefreshCw size={14} />}
              disabled={list.loading || busy} onClick={refresh} />
          </Tooltip>
        </div>
      </header>

      <div className={styles['entry-scroll']} ref={scroll}>
        {!!list.items.length && <ul className={styles['note-list']}>
          {list.items.map((note, index) => {
            const selected = selectedId === note.id
            const group = groupIds.has(note.group_id) ? note.group_id : ungroupedNoteScope
            const canMove = !busy && destinations.some(item => item.id !== group)
            const canDrag = canMove || (reorderable && list.items.length > 1)
            const identity = {kind: 'note' as const, id: note.id}
            const insertion = targets?.kind === 'note' && targets.id === note.id ? (targets.after ? 'after' : 'before') : undefined
            const menu: MenuProps['items'] = []
            if (reorderable && list.items.length > 1) {
              menu.push(
                {key: 'up', icon: <ArrowUp size={14} />, label: t('notes.moveUp'), disabled: index === 0},
                {key: 'down', icon: <ArrowDown size={14} />, label: t('notes.moveDown'), disabled: index === list.items.length - 1},
              )
            }
            if (canMove) {
              menu.push({type: 'group', label: t('notes.moveToGroup'), children: destinations.filter(item => item.id !== group).map(item => ({
                key: `group:${item.id}`, label: <span title={item.name}>{item.name}</span>,
                icon: item.id === ungroupedNoteScope ? <Inbox size={14} /> : <FolderClosed size={14} />,
              }))})
            }

            function placementAt(event: DragEvent): NoteDropTarget | undefined {
              if (!reorderable || draggedIndex < 0 || draggedIndex === index) return
              const rect = event.currentTarget.getBoundingClientRect()
              const after = event.clientY >= rect.top + rect.height / 2
              const position = index + Number(after) - Number(draggedIndex < index)
              if (position !== draggedIndex) return {...identity, after}
            }

            return <li key={note.id} className={styles['entry-row']} data-selected={selected}
              data-dragging={drag.active?.id === note.id} data-insert={insertion}
              onDragOver={event => {
                const placement = placementAt(event)
                if (placement) drag.hover(event, placement)
                else drag.leave(event, identity)
              }}
              onDragLeave={event => drag.leave(event, identity)}
              onDrop={event => {
                const placement = placementAt(event)
                if (placement) drag.drop(event, placement)
              }}>
              <button type="button" className={styles.entry} aria-pressed={selected} disabled={busy}
                onClick={() => selectNote(note.id)}>
                <span className={styles['entry-icon']} aria-hidden="true" draggable={canDrag}
                  title={canDrag ? t('notes.dragNote') : undefined} onDragEnd={drag.reset}
                  onDragStart={canDrag ? event => drag.start(event, note, event.currentTarget.closest('button')) : undefined}>
                  <FileText size={16} strokeWidth={1.75} />
                  {canDrag && <GripVertical size={15} className={styles['entry-grip']} />}
                </span>
                <strong className={styles['entry-title']} title={note.title}>{note.title}</strong>
              </button>
              {!!menu.length && <ActionDropdown placement="bottomRight" destroyOnHidden openClassName={styles['row-menu-open']}
                menu={{items: menu, onClick: ({key, domEvent}) => {
                  if (domEvent.type === 'keydown') headingRef.current?.focus({preventScroll: true})
                  if (key.startsWith('group:')) {
                    moveNote(note, {kind: 'group', id: key.slice('group:'.length)})
                  } else {
                    const after = key === 'down'
                    const anchor = list.items[index + (after ? 1 : -1)]
                    if (anchor) moveNote(note, {kind: 'note', id: anchor.id, after})
                  }
                }}}>
                <button type="button" className={styles['entry-menu']} aria-haspopup="menu" aria-label={t('notes.noteActions', {name: note.title})}>
                  <Ellipsis size={16} aria-hidden="true" />
                </button>
              </ActionDropdown>}
            </li>
          })}
        </ul>}
        {list.loading && list.items.length === 0 && <div className={styles['list-skeleton']} aria-hidden="true">
          {[0, 1, 2].map(row => <div key={row}><span /><span /></div>)}
        </div>}
        {list.error && <Alert type="error" title={list.error}
          action={<Button type="text" size="small" onClick={refresh}>{t('notes.retry')}</Button>} />}
        {!list.loading && !list.items.length && !list.error && <div className={styles['list-empty']}>
          <FileSearch size={21} strokeWidth={1.5} />
          <p>{t(filtered ? 'notes.empty' : 'notes.emptyLibrary')}</p>
          {clearFilters && <Button size="small" type="text" onClick={clearFilters}>{t('notes.clearFilters')}</Button>}
        </div>}
        {list.next !== undefined && (
          <Button className={styles['load-more']} type="text" size="small" loading={list.loading} disabled={busy}
            onClick={() => void list.load(list.next)}>{t('notes.loadMore')}</Button>
        )}
      </div>
    </section>
  )
}
