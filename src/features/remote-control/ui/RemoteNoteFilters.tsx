import { Button, Input, Spin, Tooltip } from 'antd'
import { Check, FolderClosed, RefreshCw, Search, Tag, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { NoteGroupEntry } from '@termous/remote-protocol'
import type { RemoteClient } from '#entities/remote-control'
import { SelectControl, uiStyles } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import { ungroupedNotes, type NoteFilters } from '../model/remoteNotes'
import { useRemoteNoteTagOptions } from '../model/useRemoteNoteTagOptions'
import styles from './RemoteLibrary.module.scss'

interface Props {
  client: RemoteClient
  copy: RemoteCopy
  filters: NoteFilters
  filterRevision: number
  groups?: NoteGroupEntry[]
  tagsSupported: boolean
  text: string
  onTextChange(text: string): void
  onCompositionChange(composing: boolean): void
  onSearchSubmit(): void
  onFiltersChange(change: Partial<NoteFilters>): void
  onRefresh(): void
}

const searchClass = `${uiStyles['search-input']} ${uiStyles['compact-search-input']} ${styles.search} termous-search-input`

function FilterOption({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return <span className={styles['filter-option']}>
    <Icon size={14} strokeWidth={1.65} aria-hidden="true" />
    <span>{label}</span>
  </span>
}

export function RemoteNoteFilters({ client, copy, filters, filterRevision, groups, tagsSupported, text,
  onTextChange, onCompositionChange, onSearchSubmit, onFiltersChange, onRefresh }: Props) {
  const { groupId, tag } = filters
  const groupLabel = groupId === ungroupedNotes ? copy.ungroupedNotes : groups?.find(group => group.id === groupId)?.name
  return <div className={styles.filters}>
    <div className={styles['search-row']}>
      <Input className={searchClass} prefix={<Search size={15} aria-hidden="true" />} value={text} maxLength={128} allowClear
        placeholder={copy.searchNotes} aria-label={copy.searchNotes} title={copy.noteSearchScope} onChange={event => onTextChange(event.target.value)}
        onCompositionStart={() => onCompositionChange(true)} onCompositionEnd={event => {
          onCompositionChange(false)
          onTextChange(event.currentTarget.value)
        }}
        onPressEnter={event => { if (!event.nativeEvent.isComposing) onSearchSubmit() }} />
      <Tooltip title={copy.reloadNotes} trigger={['hover', 'focus']}>
        <Button type="text" className={styles['toolbar-button']} aria-label={copy.reloadNotes} icon={<RefreshCw size={14} />} onClick={onRefresh} />
      </Tooltip>
    </div>
    {(groups || tagsSupported) && <div className={styles['filter-row']}>
      {groups && <SelectControl className={groupLabel ? `${styles['filter-control']} ${styles['filter-active']}` : styles['filter-control']}
        size="small" variant="borderless" aria-label={copy.noteGroup} value={groupLabel ? groupId : ''} title={groupLabel ?? copy.noteGroup}
        allowClear={Boolean(groupLabel)} prefix={<FolderClosed className={styles['filter-icon']} size={14} aria-hidden="true" />}
        popupMatchSelectWidth={232} listHeight={268} showSearch={{ optionFilterProp: 'label' }}
        menuItemSelectedIcon={<Check size={14} aria-hidden="true" />}
        options={[{ value: '', label: copy.allNoteGroups }, { value: ungroupedNotes, label: copy.ungroupedNotes },
          ...groups.map(group => ({ value: group.id, label: group.name }))]}
        labelRender={item => item.value ? item.label : copy.noteGroups}
        optionRender={option => <FilterOption icon={FolderClosed} label={String(option.label)} />}
        onChange={id => onFiltersChange({ groupId: id ?? '' })} />}
      {tagsSupported && <RemoteNoteTagFilter client={client} copy={copy} groupId={groupId} tag={tag} revision={filterRevision}
        onChange={tag => onFiltersChange({ tag })} />}
    </div>}
  </div>
}

function RemoteNoteTagFilter({ client, copy, groupId, tag, revision, onChange }: {
  client: RemoteClient; copy: RemoteCopy; groupId: string; tag: string; revision: number; onChange(tag: string): void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const state = useRemoteNoteTagOptions(client, open, groupId, search, revision)
  const options = state.items.map(label => ({ value: label, label }))
  if (!search.trim() && options.length) options.unshift({ value: '', label: copy.allNoteTags })

  const error = Boolean(state.error)
  const status = <div className={styles['filter-status']}>
    <span role="status">{error ? copy.noteTagsUnavailable : state.loading ? <Spin size="small" /> : copy.noNoteTags}</span>
    {error && <Button type="link" size="small" onMouseDown={event => event.preventDefault()} onClick={state.retry}>{copy.retry}</Button>}
  </div>
  return <SelectControl<string> className={tag ? `${styles['filter-control']} ${styles['filter-active']}` : styles['filter-control']}
    size="small" variant="borderless" aria-label={copy.noteTag} value={tag} title={tag || copy.noteTag}
    allowClear={Boolean(tag)} prefix={<Tag className={styles['filter-icon']} size={14} aria-hidden="true" />}
    popupMatchSelectWidth={232} listHeight={268} menuItemSelectedIcon={<Check size={14} aria-hidden="true" />}
    open={open} onOpenChange={visible => { setOpen(visible); if (!visible) setSearch('') }}
    showSearch={{ searchValue: search, onSearch: value => setSearch(value.slice(0, 128)), filterOption: false }}
    options={options} optionRender={option => <FilterOption icon={Tag} label={String(option.label)} />}
    labelRender={() => tag || copy.noteTags}
    notFoundContent={status}
    popupRender={menu => <>{menu}{options.length > 0 && (state.loading || error) && status}</>}
    onPopupScroll={event => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
      if (scrollHeight - scrollTop - clientHeight < 48) state.more()
    }}
    onChange={value => onChange(value ?? '')} />
}
