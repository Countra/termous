import { Button, Input, Tooltip } from 'antd'
import { Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { noteResourceKey, ungroupedNoteScope, type NoteGroup, type NoteResource, type NoteSummary } from '#entities/note'
import { FilterPopover, PanelToggleButton, SelectControl } from '#shared/ui'
import type { MoveNoteGroup } from '../model/useNoteGroupOrder'
import type { useNoteList } from '../model/useNoteLibrary'
import { useNoteSidebarDrag, type NoteDropTarget } from '../model/useNoteSidebarDrag'
import { NoteSidebarCollections } from './NoteSidebarCollections'
import { NoteSidebarEntries } from './NoteSidebarEntries'
import styles from './NotesSidebar.module.scss'

interface NotesSidebarProps {
  id: string
  collapsed: boolean
  close?: () => void
  busy: boolean
  groups: NoteGroup[]
  groupsOpen: boolean
  toggleGroups: () => void
  moveGroup: MoveNoteGroup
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
  id, collapsed, close, busy, groups, groupsOpen, toggleGroups, moveGroup, group, groupName, groupError, list, selectedId,
  query, tag, resourceKey, resources, manual, reorderable, selectNote, selectGroup, selectResource,
  changeQuery, changeTag, changeSort, moveNote, create, refresh, manageGroups,
}: NotesSidebarProps) {
  const { t } = useTranslation()
  const [filtersOpen, setFiltersOpen] = useState(false)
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
    <aside id={id} className={styles.sidebar} data-tour="notes-sidebar" aria-label={t('notes.sidebar')} inert={collapsed}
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

        <NoteSidebarCollections groups={groups} open={groupsOpen} toggle={toggleGroups} selected={group}
          disabled={busy || collapsed} error={groupError} noteDrag={drag} draggedGroup={draggedGroup}
          select={selectGroup} manage={manageGroups} moveGroup={moveGroup} />

        <NoteSidebarEntries heading={group ? groupName : t('notes.list')} list={list} scroll={scroll} groupIds={groupIds}
          destinations={destinations} selectedId={selectedId} manual={manual} reorderable={reorderable}
          busy={busy} filtered={searching || Boolean(group)} clearFilters={searching ? clearFilters : undefined}
          drag={drag} selectNote={selectNote} changeSort={changeSort} moveNote={moveNote} refresh={refresh} />
      </div>
    </aside>
  )
}
