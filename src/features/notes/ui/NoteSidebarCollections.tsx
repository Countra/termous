import { Alert, Button, Tooltip } from 'antd'
import { ChevronRight, FolderClosed, FolderCog, FolderOpen, GripVertical, Inbox, LibraryBig } from 'lucide-react'
import { useId, type DragEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ungroupedNoteScope, type NoteGroup } from '#entities/note'
import { useNoteGroupDrag } from '../model/useNoteGroupDrag'
import type { MoveNoteGroup } from '../model/useNoteGroupOrder'
import type { useNoteSidebarDrag } from '../model/useNoteSidebarDrag'
import styles from './NoteSidebarCollections.module.scss'

interface NoteSidebarCollectionsProps {
  groups: NoteGroup[]
  open: boolean
  toggle: () => void
  selected: string
  disabled: boolean
  error: string
  noteDrag: ReturnType<typeof useNoteSidebarDrag>
  draggedGroup?: string
  select: (id: string) => void
  manage: () => void
  moveGroup: MoveNoteGroup
}

export function NoteSidebarCollections({
  groups, open, toggle, selected, disabled, error, noteDrag, draggedGroup, select, manage, moveGroup,
}: NoteSidebarCollectionsProps) {
  const { t } = useTranslation()
  const groupsId = useId()
  const expanded = open || draggedGroup !== undefined
  const groupDrag = useNoteGroupDrag(groups, disabled || !expanded || draggedGroup !== undefined, moveGroup)

  function noteDestination(id: string) {
    const target = {kind: 'group' as const, id}
    const active = noteDrag.active?.target
    const accepts = !disabled && draggedGroup !== undefined && draggedGroup !== id
    return {
      'data-target': active?.kind === 'group' && active.id === id,
      onDragOver: (event: DragEvent<HTMLElement>) => { if (accepts) noteDrag.hover(event, target) },
      onDragLeave: (event: DragEvent<HTMLElement>) => noteDrag.leave(event, target),
      onDrop: (event: DragEvent<HTMLElement>) => { if (accepts) noteDrag.drop(event, target) },
    }
  }

  return <nav className={styles.collections} aria-label={t('notes.collections')}>
    <div className={styles['fixed-collections']}>
      <button type="button" className={styles['collection-item']} aria-pressed={selected === ''} disabled={disabled}
        onClick={() => select('')}>
        <LibraryBig size={16} aria-hidden="true" /><span>{t('notes.all')}</span>
      </button>
      <button type="button" className={styles['collection-item']} aria-pressed={selected === ungroupedNoteScope}
        disabled={disabled} onClick={() => select(ungroupedNoteScope)} {...noteDestination(ungroupedNoteScope)}>
        <Inbox size={16} aria-hidden="true" /><span>{t('notes.ungrouped')}</span>
      </button>
    </div>
    <div className={styles['group-heading']}>
      {groups.length ? <button type="button" className={styles['group-toggle']} aria-expanded={expanded}
        aria-controls={groupsId} onClick={toggle}>
        <ChevronRight size={14} aria-hidden="true" /><span>{t('notes.group')}</span>
      </button> : <span className={styles['group-label']}>{t('notes.group')}</span>}
      <Tooltip title={t('notes.manage')}>
        <Button type="text" className={styles.manage} aria-label={t('notes.manage')} aria-haspopup="dialog"
          icon={<FolderCog size={15} aria-hidden="true" />} disabled={disabled} onClick={manage} />
      </Tooltip>
    </div>
    {groups.length > 0 && <ul id={groupsId} className={styles['group-list']} hidden={!expanded}>
      {groups.map(group => {
        const current = selected === group.id
        const Icon = current ? FolderOpen : FolderClosed
        const sortable = groupDrag.rowProps(group.id)
        const destination = noteDestination(group.id)
        return <li key={group.id} className={styles['group-item']} data-selected={current} {...sortable}
          data-target={destination['data-target']}
          onDragOver={event => { sortable.onDragOver(event); destination.onDragOver(event) }}
          onDragLeave={event => { sortable.onDragLeave(event); destination.onDragLeave(event) }}
          onDrop={event => { sortable.onDrop(event); destination.onDrop(event) }}>
          <button type="button" className={styles['group-select']} aria-pressed={current} disabled={disabled}
            title={group.name} onClick={() => select(group.id)}>
            <Icon size={16} className={styles['group-icon']} aria-hidden="true" />
            <span>{group.name}</span>
          </button>
          {groupDrag.enabled && <button type="button" className={styles['group-grip']}
            aria-label={t('notes.reorderGroup', {name: group.name})} title={t('notes.groupOrderKeys')}
            {...groupDrag.gripProps(group.id)}>
            <GripVertical size={15} aria-hidden="true" />
          </button>}
        </li>
      })}
    </ul>}
    {error && <Alert type="warning" title={error} />}
  </nav>
}
