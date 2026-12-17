import { Button, Skeleton, Tooltip } from 'antd'
import { Check, ChevronDown, FolderClosed, SearchX, Star } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectControl } from '#shared/ui'
import { remoteErrorText, type RemoteCopy } from '../../model/copy'
import { ungroupedSnippets } from '../../model/remoteSnippets'
import type { useRemoteSnippets } from '../../model/useRemoteSnippets'
import { RemoteFeedback } from '../RemoteFeedback'
import { LibraryRow, LibrarySearch } from '../RemoteLibraryCatalog'
import library from '../RemoteLibrary.module.scss'
import styles from './RemoteSnippets.module.scss'

interface Props {
  model: ReturnType<typeof useRemoteSnippets>
  copy: RemoteCopy
  onSelect(id: string): void
}

export function RemoteSnippetCatalog({ model, copy, onSelect }: Props) {
  const { t } = useTranslation()
  const [text, setText] = useState(model.search)
  const composing = useRef(false)
  const scroll = useRef<HTMLDivElement>(null)
  const items = model.page?.items ?? []
  const { search, groupId, favoritesOnly } = model.filters
  const filtered = Boolean(search || groupId || favoritesOnly)
  const error = model.pageError ?? model.groupsError
  const groupOptions = [
    { value: '', label: t('snippets.allGroups') },
    { value: ungroupedSnippets, label: t('snippets.ungrouped') },
    ...(model.groups ?? []).map(group => ({ value: group.id, label: group.name })),
  ]
  const groupLabel = groupOptions.find(group => group.value === groupId)?.label

  useLayoutEffect(() => { if (scroll.current) scroll.current.scrollTop = 0 }, [search, groupId, favoritesOnly])

  function changeSearch(value: string) {
    setText(value)
    if (!composing.current) model.setSearch(value)
  }

  return <aside className={library.catalog} aria-label={t('snippets.list')}>
    <div className={library.filters}>
      <LibrarySearch label={t('snippets.searchPlaceholder')} placeholder={t('remoteSnippets.search')} refreshLabel={copy.refresh}
        value={text} onChange={changeSearch} onCompositionChange={value => { composing.current = value }} onRefresh={model.refresh} />
      <div className={styles['filter-row']}>
        <SelectControl className={`${library['filter-control']} ${groupId ? library['filter-active'] : ''}`}
          size="small" variant="borderless" aria-label={t('snippets.group')} title={groupLabel} value={groupId}
          prefix={<FolderClosed size={14} className={library['filter-icon']} aria-hidden="true" />}
          options={groupOptions} popupMatchSelectWidth={232} listHeight={268} disabled={!model.groups}
          menuItemSelectedIcon={<Check size={14} aria-hidden="true" />} showSearch={{ optionFilterProp: 'label' }}
          optionRender={option => <span className={library['filter-option']}><FolderClosed size={14} aria-hidden="true" /><span>{option.label}</span></span>}
          onChange={value => model.changeFilter({ groupId: value })} />
        <Tooltip title={t('snippets.favorites')} trigger={['hover', 'focus']}>
          <Button type="text" className={styles['favorite-filter']} aria-label={t('snippets.favorites')} aria-pressed={favoritesOnly}
            icon={<Star size={15} fill={favoritesOnly ? 'currentColor' : 'none'} aria-hidden="true" />}
            onClick={() => model.changeFilter({ favoritesOnly: !favoritesOnly })} />
        </Tooltip>
      </div>
    </div>
    <div ref={scroll} className={library['catalog-scroll']} aria-busy={model.loading}>
      {Boolean(error) && <RemoteFeedback message={remoteErrorText(copy, error)} action={<Button size="small" onClick={model.refresh}>{copy.retry}</Button>} />}
      {!model.page && model.loading && <div className={library['catalog-loading']} role="status" aria-label={copy.loadingResources}>
        <Skeleton active title={false} paragraph={{ rows: 5, width: ['85%', '63%', '92%', '72%', '81%'] }} />
      </div>}
      {model.page && !items.length && !model.loading && <div className={library['catalog-empty']} role="status">
        <SearchX size={22} strokeWidth={1.6} aria-hidden="true" />
        <strong>{filtered ? t('snippets.noFilterResults') : t('snippets.empty')}</strong>
        {filtered && <Button size="small" type="link" onClick={() => { changeSearch(''); model.changeFilter({ groupId: '', favoritesOnly: false }) }}>
          {copy.clearNoteFilters}
        </Button>}
      </div>}
      {items.length > 0 && <ul className={library['item-list']}>
        {items.map(item => <LibraryRow key={item.id} kind="snippet" title={item.name} favorite={item.favorite}
          metadata={[item.shell !== 'any' ? t(`snippets.shell.${item.shell}`) : undefined,
            model.groups?.find(group => group.id === item.group_id)?.name, item.description || item.tags?.join(' · ')]}
          selected={item.id === model.selected} onSelect={() => onSelect(item.id)} />)}
      </ul>}
    </div>
    {Boolean(model.page?.nextOffset) && <div className={`${library.pagination} ${styles['load-more']}`}>
      <Button size="small" type="text" icon={<ChevronDown size={14} />} loading={model.loading} onClick={model.loadMore}>{t('remoteSnippets.loadMore')}</Button>
    </div>}
  </aside>
}
