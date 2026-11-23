import { Alert, Button, Input, Tooltip } from 'antd'
import { ChevronRight, FolderClosed, FolderCog, FolderOpen, Inbox, LibraryBig, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { noteResourceKey, ungroupedNoteScope, type NoteGroup, type NoteResource, type NoteSummary } from '#entities/note'
import { FilterPopover, PanelToggleButton, SelectControl } from '#shared/ui'
import type { useNoteList } from '../model/useNoteLibrary'
import { useNoteSidebarDrag, type NoteDropTarget } from '../model/useNoteSidebarDrag'
import { NoteSidebarEntries } from './NoteSidebarEntries'
import styles from './NotesSidebar.module.scss'

interface NotesSidebarProps {
  id: string
  collapsed: boolean
  close?: () => void
  busy: boolean
  groups: NoteGroup[]
  group: string
  groupName: string
  groupError: string
  list: ReturnType<typeof useNoteList>
  selectedId: string
  query: string
  tag: string
  resourceKey?: string
  resources: NoteResource[]
  manual: boolean
  reorderable: boolean
  selectNote: (id: string) => void
  selectGroup: (id: string) => void
  selectResource: (key?: string) => void
  changeQuery: (value: string) => void
  changeTag: (value: string) => void
  changeSort: (manual: boolean) => void
  moveNote: (note: NoteSummary, target: NoteDropTarget) => void
  create: () => void
  refresh: () => void
  manageGroups: () => void
}

export function NotesSidebar({
  id, collapsed, close, busy, groups, group, groupName, groupError, list, selectedId,
  query, tag, resourceKey, resources, manual, reorderable, selectNote, selectGroup, selectResource,
  changeQuery, changeTag, changeSort, moveNote, create, refresh, manageGroups,
}: NotesSidebarProps) {
  const { t } = useTranslation()
  const [groupsOpen, setGroupsOpen] = useState(true)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const groupPanel = useId()
  const filterPanel = useId()
  const filterButton = useRef<HTMLButtonElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const resource = resources.find(item => noteResourceKey(item) === resourceKey)
  const tagValue = tag.trim()
  const hasFilters = Boolean(tagValue || resourceKey)
  const filtersVisible = filtersOpen && !collapsed
  const searching = Boolean(query.trim() || hasFilters)
  const drag = useNoteSidebarDrag(JSON.stringify([group, query, tag, resourceKey, manual, collapsed]), moveNote)
  const dragged = drag.active && list.items.find(item => item.id === drag.active?.id)
  const groupIds = useMemo(() => new Set(groups.map(item => item.id)), [groups])
  const destinations = [{id: ungroupedNoteScope, name: t('notes.ungrouped')}, ...groups]
  const draggedGroup = dragged && (groupIds.has(dragged.group_id) ? dragged.group_id : ungroupedNoteScope)
  const groupsExpanded = groupsOpen || Boolean(dragged)

  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [group, query, tag, resourceKey])
  useEffect(() => {
    if (collapsed) setFiltersOpen(false)
  }, [collapsed])

  function clearFilters() {
    changeQuery('')
    changeTag('')
    selectResource()
  }

  function dismissFilters(event: KeyboardEvent<HTMLElement>) {
    if (!filtersVisible || event.defaultPrevented || event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    setFiltersOpen(false)
    filterButton.current?.focus()
  }

  const resourceOptions = resources.map(item => ({
    value: noteResourceKey(item),
    label: `${t(`notes.${item.kind}`)} · ${item.label}`,
  }))
  if (resourceKey && !resource) {
    resourceOptions.unshift({ value: resourceKey, label: t('notes.missing') })
  }

  return (
    <aside id={id} className={styles.sidebar} aria-label={t('notes.sidebar')} inert={collapsed}
      onDragOver={drag.overSurface} onDrop={drag.dropSurface}>
      <header className={styles['sidebar-heading']}>
        <div className={styles['heading-label']}>
          {close && <Tooltip title={t('app.close')}>
            <PanelToggleButton side="left" expanded aria-label={t('app.close')} onClick={close} />
          </Tooltip>}
          <h2>{t('notes.title')}</h2>
        </div>
        <Button type="primary" size="small" className={styles['new-note']} icon={<Plus size={15} />} disabled={busy} onClick={create}>
          {t('notes.new')}
        </Button>
      </header>
      <div className={styles['search-bar']}>
        <Input className={styles['search-input']} allowClear prefix={<Search size={15} />}
          aria-label={t('notes.search')} placeholder={t('notes.searchShort')} value={query}
          onChange={event => changeQuery(event.target.value)} />
        <FilterPopover open={filtersVisible} onOpenChange={setFiltersOpen} destroyOnHidden content={(
          <section id={filterPanel} className={styles['filter-panel']} aria-label={t('notes.filters')} onKeyDown={dismissFilters}>
            <label className={styles['filter-field']}>
              {t('notes.tags')}
              <Input autoFocus allowClear value={tag} placeholder={t('notes.tagFilter')}
                onChange={event => changeTag(event.target.value)} />
            </label>
            <label className={styles['filter-field']}>
              {t('notes.resource')}
              <SelectControl value={resourceKey} allowClear showSearch={{ optionFilterProp: 'label' }}
                aria-label={t('notes.resources')} placeholder={t('notes.resources')}
                options={resourceOptions} onChange={selectResource} />
            </label>
          </section>
        )}>
          <Button ref={filterButton} type="text" className={styles['icon-button']} title={t('notes.filters')}
            aria-label={t('notes.filters')} aria-expanded={filtersVisible} aria-controls={filtersVisible ? filterPanel : undefined}
            data-active={filtersVisible || hasFilters} icon={<SlidersHorizontal size={16} />} onKeyDown={dismissFilters} />
        </FilterPopover>
      </div>

      <div className={styles['sidebar-body']}>
        {hasFilters && <div className={styles['filter-chips']}>
          {tagValue && <button type="button" className={styles['filter-chip']} onClick={() => changeTag('')}
            aria-label={t('notes.clearTag')} title={tagValue}>
            <span>#{tagValue}</span><X size={12} />
          </button>}
          {resourceKey && <button type="button" className={styles['filter-chip']} onClick={() => selectResource()}
            aria-label={t('notes.clearResource')} title={resource?.label ?? t('notes.missing')}>
            <span>{resource?.label ?? t('notes.missing')}</span><X size={12} />
          </button>}
        </div>}

        <nav className={styles.collections} aria-label={t('notes.collections')}>
          <div className={styles['group-heading']}>
            <button type="button" className={styles['group-toggle']} aria-expanded={groupsExpanded} aria-controls={groupPanel}
              onClick={() => setGroupsOpen(open => !open)}>
              <ChevronRight size={14} /><span>{t('notes.group')}</span>
            </button>
            <Tooltip title={t('notes.manage')}>
              <Button type="text" className={styles['section-action']} aria-label={t('notes.manage')} icon={<FolderCog size={15} />} disabled={busy}
                onClick={manageGroups} />
            </Tooltip>
          </div>
          <button type="button" className={styles['collection-item']} aria-pressed={group === ''} onClick={() => selectGroup('')}>
            <LibraryBig size={16} /><span>{t('notes.all')}</span>
          </button>
          <div id={groupPanel} className={styles['group-list']} hidden={!groupsExpanded}>
            {destinations.map(item => {
              const target = {kind: 'group' as const, id: item.id}
              const active = drag.active?.target
              const accepts = !busy && dragged && item.id !== draggedGroup
              const Icon = item.id === ungroupedNoteScope ? Inbox : item.id === group ? FolderOpen : FolderClosed
              return <button key={item.id} type="button" className={styles['collection-item']} aria-pressed={item.id === group}
                data-target={active?.kind === 'group' && active.id === item.id} onClick={() => selectGroup(item.id)} title={item.name}
                onDragOver={event => accepts && drag.hover(event, target)}
                onDragLeave={event => drag.leave(event, target)}
                onDrop={event => accepts && drag.drop(event, target)}>
                <Icon size={16} /><span>{item.name}</span>
              </button>
            })}
          </div>
          {groupError && <Alert type="warning" title={groupError} />}
        </nav>

        <NoteSidebarEntries heading={group ? groupName : t('notes.list')} list={list} scroll={scroll} groupIds={groupIds}
          destinations={destinations} selectedId={selectedId} manual={manual} reorderable={reorderable}
          busy={busy} filtered={searching || Boolean(group)} clearFilters={searching ? clearFilters : undefined}
          drag={drag} selectNote={selectNote} changeSort={changeSort} moveNote={moveNote} refresh={refresh} />
      </div>
    </aside>
  )
}
