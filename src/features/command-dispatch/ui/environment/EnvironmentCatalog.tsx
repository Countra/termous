import { Button, Input } from 'antd'
import { ChevronLeft, ChevronRight, Folders, Search, SlidersHorizontal, SquareTerminal, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FilterPopover, SelectControl } from '#shared/ui'
import { entryBindings, entryKey, initialFilters, platformLabel, type Entry, type EntryKind, type Filters, type Profile } from './catalog'
import styles from './Catalog.module.scss'

interface CatalogProps {
  items: Entry[]
  counts: Record<'all' | EntryKind, number>
  profiles: Map<string, Profile>
  filters: Filters
  selected?: Entry
  disabled: boolean
  onFilter: (filters: Filters) => void
  onSelect: (item: Entry, open: boolean) => void
}

const pageSize = 40

export function EnvironmentCatalog({ items, counts, profiles, selected, filters, disabled, onFilter, onSelect }: CatalogProps) {
  const { t } = useTranslation()
  const active = useRef<HTMLButtonElement>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const count = [filters.host, filters.profile, filters.platform, filters.binding, filters.source, filters.manager].filter(Boolean).length
  const update = (patch: Partial<Filters>) => onFilter({ ...filters, ...patch })
  const hosts = useMemo(() => [...new Map([...profiles.values()].map(profile => [profile.hostId, profile.host]))]
    .map(([value, label]) => ({ value, label })), [profiles])
  const availableProfiles = useMemo(() => [...profiles.values()]
    .filter(profile => !filters.host || profile.hostId === filters.host)
    .map(profile => ({ label: profile.label, value: profile.id })), [profiles, filters.host])
  const pageCount = Math.ceil(items.length / pageSize)
  const currentPage = Math.max(0, Math.floor(items.findIndex(item => item === selected) / pageSize))
  const selectedKey = selected && entryKey(selected)
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedKey, currentPage])

  function goToPage(page: number) {
    const first = items[page * pageSize]
    if (first) onSelect(first, false)
  }

  const options = (keys: string[]) => keys.map(value => ({ value, label: t(`commandEnvironmentManager.${value}`) }))
  const applied = [
    { key: 'host', label: hosts.find(option => option.value === filters.host)?.label ?? t('commandEnvironmentManager.host') },
    { key: 'profile', label: profiles.get(filters.profile)?.label ?? t('commandEnvironmentManager.missingProfile') },
    { key: 'platform', label: filters.platform === 'windows' ? 'Windows' : 'Linux' },
    { key: 'binding', label: filters.binding && t(`commandEnvironmentManager.${filters.binding}`) },
    { key: 'source', label: filters.source && t('commandEnvironmentManager.source') + ' · ' + t(`commandEnvironmentManager.sources.${filters.source}`) },
    { key: 'manager', label: filters.manager && t('commandEnvironmentManager.manager') + ' · ' + t(`commandEnvironmentManager.managers.${filters.manager}`) },
  ] as const
  const filterPanel = <div className={styles.filters}>
    <div className={styles.heading}>
      <strong>{t('commandEnvironmentManager.filter')}</strong>
      <Button type="text" size="small" disabled={!count} onClick={() => onFilter({
        ...initialFilters(), query: filters.query, kind: filters.kind,
      })}>{t('hosts.clearFilters')}</Button>
    </div>
    <label>{t('commandEnvironmentManager.host')}
      <SelectControl allowClear showSearch={{ optionFilterProp: 'label' }} value={filters.host || undefined}
        options={hosts} placeholder={t('commandEnvironmentManager.all')}
        onChange={value => update({ host: value ?? '', profile: '' })} />
    </label>
    <label>{t('commandEnvironmentManager.profile')}
      <SelectControl allowClear showSearch={{ optionFilterProp: 'label' }} value={filters.profile || undefined}
        options={availableProfiles} placeholder={t('commandEnvironmentManager.all')}
        onChange={value => update({ profile: value ?? '' })} />
    </label>
    <label>{t('commandEnvironmentManager.platform')}
      <SelectControl allowClear value={filters.platform || undefined} placeholder={t('commandEnvironmentManager.all')}
        options={[{ label: 'Linux', value: 'linux' }, { label: 'Windows', value: 'windows' }]}
        onChange={value => update({ platform: value ?? '' })} />
    </label>
    <label>{t('commandEnvironmentManager.binding')}
      <SelectControl allowClear value={filters.binding || undefined} placeholder={t('commandEnvironmentManager.all')}
        options={options(['bound', 'unbound', 'changed'])} onChange={value => update({ binding: value ?? '' })} />
    </label>
    <label>{t('commandEnvironmentManager.source')}
      <SelectControl allowClear value={filters.source || undefined} placeholder={t('commandEnvironmentManager.all')}
        options={['user', 'external', 'builtin_agent'].map(value => ({ value, label: t(`commandEnvironmentManager.sources.${value}`) }))}
        onChange={value => update({ source: value ?? '' })} />
    </label>
    <label>{t('commandEnvironmentManager.manager')}
      <SelectControl allowClear value={filters.manager || undefined} placeholder={t('commandEnvironmentManager.all')}
        options={['user', 'external', 'builtin_agent', 'removed'].map(value => ({ value, label: t(`commandEnvironmentManager.managers.${value}`) }))}
        onChange={value => update({ manager: value ?? '' })} />
    </label>
  </div>

  return <aside className={styles.catalog} aria-label={t('commandEnvironmentManager.title')}>
    <div className={styles.search}>
      <Input prefix={<Search size={15} />} allowClear value={filters.query} disabled={disabled}
        aria-label={t('commandEnvironmentManager.search')} placeholder={t('commandEnvironmentManager.search')}
        onChange={event => update({ query: event.target.value })} />
      <FilterPopover content={filterPanel} open={filterOpen && !disabled} onOpenChange={setFilterOpen}>
        <Button icon={<SlidersHorizontal size={15} />} aria-label={t('commandEnvironmentManager.filter')}
          title={t('commandEnvironmentManager.filter')} aria-expanded={filterOpen} disabled={disabled} data-active={!!count || filterOpen} />
      </FilterPopover>
    </div>
    {!!count && <div className={styles.applied}>
      {applied.map(({ key, label }) => filters[key] && <button key={key} type="button" disabled={disabled}
        title={label} aria-label={t('commandEnvironmentManager.clearOne', { name: label })} onClick={() => update({ [key]: '' })}>
        <span>{label}</span><X size={12} />
      </button>)}
    </div>}
    <div className={styles.kinds} role="group" aria-label={t('commandEnvironmentManager.kind')}>
      {(['all', 'template', 'preset'] as const).map(kind => (
        <button key={kind} type="button" aria-pressed={filters.kind === kind}
          disabled={disabled} onClick={() => update({ kind })}>
          {t(`commandEnvironmentManager.${kind}`)}<span aria-hidden="true">{counts[kind]}</span>
        </button>
      ))}
    </div>
    {!!items.length && <div key={currentPage} className={styles.list}>
      {items.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(item => {
        const template = 'bindings' in item
        const profile = !template && profiles.get(item.ssh_profile_id)
        const linkLabel = template ? (item.bindings.length ? t('commandEnvironmentManager.bindingCount', { count: item.bindings.length })
          : t('commandEnvironmentManager.unbound')) : profile ? [profile.host, profile.name].filter(Boolean).join(' · ')
          : t('commandEnvironmentManager.missingProfile')
        const platform = platformLabel(item.platforms, t('commandEnvironmentManager.universal'))
        const changed = entryBindings(item).some(link => link.route_changed)
        return <button type="button" key={entryKey(item)} aria-pressed={selected === item} disabled={disabled}
          ref={selected === item ? active : undefined} className={styles.item} onClick={() => onSelect(item, true)}
          title={[item.name, linkLabel, item.cwd].filter(Boolean).join('\n')}>
          <span className={styles.icon} title={t(`commandEnvironmentManager.${template ? 'template' : 'preset'}`)}>
            {template ? <Folders size={16} /> : <SquareTerminal size={16} />}
          </span>
          <span className={styles.identity}>
            <strong>{item.name}</strong>
            <small><span className={styles.source}>{t(`commandEnvironmentManager.sources.${item.ownership?.source ?? 'user'}`)}</span>{linkLabel}</small>
          </span>
          {changed ? <span className={styles.warning} title={t('commandEnvironmentManager.changed')}>
            <TriangleAlert size={15} aria-label={t('commandEnvironmentManager.changed')} />
          </span> : <span className={styles.platform}>{platform}</span>}
        </button>
      })}
    </div>}
    <footer className={styles.pager}>
      {t('commandEnvironmentManager.total', { count: items.length })}
      {pageCount > 1 && <>
        <Button size="small" type="text" icon={<ChevronLeft size={14} />} aria-label={t('commandEnvironmentManager.previous')}
          disabled={disabled || !currentPage} onClick={() => goToPage(currentPage - 1)} />
        {currentPage + 1} / {pageCount}
        <Button size="small" type="text" icon={<ChevronRight size={14} />} aria-label={t('commandEnvironmentManager.next')}
          disabled={disabled || currentPage >= pageCount - 1} onClick={() => goToPage(currentPage + 1)} />
      </>}
    </footer>
  </aside>
}
