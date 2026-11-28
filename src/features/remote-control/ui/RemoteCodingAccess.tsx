import { useRef, useState, type ReactNode } from 'react'
import { Button, Checkbox, Input, Popconfirm, type InputRef } from 'antd'
import { Folder, LaptopMinimal, Search, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RemoteCodingScopeSelection, RemoteCodingScopeView, RemotePolicyEditor } from '#common/contracts'
import { termousPopconfirmProps, uiStyles, WorkspaceEmptyState } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import { codingScopeItemKey, toggleCodingScope, type PolicyEditorChange } from '../model/policyEditor'
import { RemoteAccessHelp } from './RemoteAccessHelp'
import { RemoteAccessFilterEmpty, RemoteAccessSelectedFilter } from './RemoteAccessListFilter'
import accessStyles from './RemoteAccessPanels.module.scss'
import listStyles from './RemoteProfileAccessPanel.module.scss'
import styles from './RemoteCodingAccess.module.scss'

interface Props {
  view: RemotePolicyEditor
  scope: RemoteCodingScopeView
  copy: RemoteCopy
  disabled: boolean
  pending: ReadonlySet<string>
  reset?: number
  change(value: PolicyEditorChange): void
  onRefresh(): void
}

type Toggle = Extract<PolicyEditorChange, { kind: 'coding_scope_item' }>

export function RemoteCodingAccess(props: Props) {
  const { view, scope, copy, reset, change } = props
  if (view.policy.access_mode === 'full') return <section className={accessStyles.panel} aria-label={copy.coding}>
    <div className={accessStyles['permission-row']}>
      <span className={accessStyles['resource-icon']}><ShieldCheck size={19} aria-hidden="true" /></span>
      <div><h4>{copy.fullControl}</h4><p>{copy.codingFull}</p></div>
    </div>
  </section>
  if (scope.legacy && !scope.device_ids.length && !scope.project_ids.length) {
    return <LegacyCodingScope key={JSON.stringify([view.policy.revision, scope.device_version, reset])} {...props} />
  }
  return <CodingScopeLists {...props} selection={scope} onToggle={change} />
}

function LegacyCodingScope(props: Props) {
  const { copy, disabled, view, scope, change } = props
  const [selection, setSelection] = useState<RemoteCodingScopeSelection>(scope)
  const devices = new Set(view.coding_devices?.map(item => item.id))
  const projects = new Set(view.coding_projects?.map(item => item.id))
  const deviceIDs = selection.device_ids.filter(id => devices.has(id))
  const projectIDs = selection.project_ids.filter(id => projects.has(id))
  const hasDevices = deviceIDs.length > 0
  const hasProjects = projectIDs.length > 0
  const replacing = hasDevices && hasProjects
  const blocked = disabled || (hasDevices !== hasProjects) || (replacing && !scope.device_version)
  const label = hasDevices || hasProjects ? copy.codingReplaceLegacy : copy.codingClearLegacy
  const confirm = () => change({ kind: 'coding_scope', coding_scope: {
    device_ids: deviceIDs, project_ids: projectIDs,
    ...(scope.device_version ? { device_version: scope.device_version } : {}),
  } })
  return <CodingScopeLists {...props} selection={selection} onToggle={toggle => setSelection(value => toggleCodingScope(value, toggle))}>
    <div className={styles.notice}>
      <p>{copy.codingLegacyHint}</p>
      <Popconfirm {...termousPopconfirmProps} title={label}
        description={replacing ? copy.codingScopeHint : copy.codingClearLegacyHint}
        okText={label} cancelText={copy.cancel} disabled={blocked} onConfirm={confirm}
        okButtonProps={{ danger: !replacing }}>
        <Button size="small" disabled={blocked}>{label}</Button>
      </Popconfirm>
    </div>
  </CodingScopeLists>
}

interface Choice {
  id: string
  name: string
  status?: 'online' | 'offline' | 'unknown'
}

function CodingScopeLists({ view, copy, scope, disabled, pending, onRefresh, selection, onToggle, children }: Omit<Props, 'change' | 'reset'> & {
  selection: RemoteCodingScopeSelection
  onToggle(toggle: Toggle): void
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const searchInput = useRef<InputRef>(null)
  const results = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const term = search.trim().toLocaleLowerCase()
  const filtered = Boolean(term) || onlySelected
  const ready = Boolean(scope.device_version)
  const groups = [
    { list: 'device_ids' as const, title: copy.codingDevices, empty: copy.codingNoDevices, icon: LaptopMinimal, items: view.coding_devices ?? [] },
    { list: 'project_ids' as const, title: copy.codingProjects, empty: copy.codingNoProjects, icon: Folder, items: view.coding_projects ?? [] },
  ].map(group => {
    const selected = new Set(selection[group.list])
    const selectedCount = group.items.filter(item => selected.has(item.id)).length
    const rows: Choice[] = group.items.filter(item =>
      (!onlySelected || selected.has(item.id)) && (!term || (item.name || item.id).toLocaleLowerCase().includes(term)),
    )
    return { ...group, selected, selectedCount, rows }
  })
  const selectionEmpty = onlySelected && groups.every(group => group.selectedCount === 0)
  const visibleGroups = term ? groups.filter(group => group.rows.length) : groups

  function setFilters(value: string, selected: boolean) {
    setSearch(value)
    setOnlySelected(selected)
    if (results.current) results.current.scrollTop = 0
  }

  return <section className={listStyles.workspace} aria-label={copy.coding}>
    <div className={listStyles.filters}>
      <Input ref={searchInput} size="small" prefix={<Search size={14} aria-hidden="true" />} allowClear
        className={`${uiStyles['search-input']} ${uiStyles['compact-search-input']} ${listStyles.search}`}
        aria-label={copy.codingSearch} placeholder={copy.codingSearch} value={search}
        onChange={event => setFilters(event.target.value, onlySelected)} />
      <div className={listStyles['filter-actions']}>
        <RemoteAccessSelectedFilter pressed={onlySelected} onToggle={() => setFilters(search, !onlySelected)} />
        <RemoteAccessHelp label={`${copy.coding} · ${copy.permissionDetails}`}><p>{copy.codingScopeHint}</p></RemoteAccessHelp>
      </div>
    </div>
    {children}
    {!ready && <div className={styles.notice} role="status">
      <p>{copy.codingRosterUnavailable}</p>
      <Button type="link" size="small" disabled={disabled} onClick={onRefresh}>{copy.refresh}</Button>
    </div>}
    <div className={listStyles.results} ref={results}>
      {filtered && groups.every(group => !group.rows.length) ?
        <RemoteAccessFilterEmpty selectionEmpty={selectionEmpty} onReset={() => {
          setFilters('', !selectionEmpty && onlySelected)
          searchInput.current?.focus({ preventScroll: true })
        }} /> :
        <div className={`${listStyles.groups} ${styles.groups}`}>
          {visibleGroups.map(({ list, title, empty, icon: Icon, items, selected, selectedCount, rows }) => (
            <section key={list} className={listStyles.group} aria-label={title}>
              <header className={listStyles['group-header']}>
                <div className={listStyles['group-label']}>
                  <h3 className={listStyles['group-name']}>{title}</h3>
                  <span className={listStyles['group-count']}>{copy.codingSelectionCount
                    .replace('{selected}', String(selectedCount)).replace('{total}', String(items.length))}</span>
                </div>
              </header>
              {rows.length === 0 ? (
                onlySelected && items.length ? <p className={styles['empty-group']}>{t('remoteControl.profileAccess.noSelected')}</p> :
                  <WorkspaceEmptyState className={`${listStyles.empty} ${styles['group-empty']}`} icon={<Icon size={18} aria-hidden="true" />} title={empty} />
              ) :
                <ul className={listStyles.list}>
                  {rows.map(item => {
                    const checked = selected.has(item.id)
                    const busy = pending.has(codingScopeItemKey(list, item.id))
                    const name = item.name || item.id
                    return <li key={item.id}>
                      <Checkbox className={`${accessStyles.choice} ${accessStyles['single-line-choice']}`} checked={checked}
                        disabled={disabled || (!ready && !checked)} aria-busy={busy} aria-disabled={busy || undefined}
                        onChange={event => {
                          if (busy) return
                          if (onlySelected && !event.target.checked) searchInput.current?.focus({ preventScroll: true })
                          onToggle({ kind: 'coding_scope_item', list, id: item.id, checked: event.target.checked })
                        }}>
                        <span className={accessStyles['choice-name']}>
                          <span className={accessStyles['resource-icon']}><Icon size={17} aria-hidden="true" /></span>
                          <span className={accessStyles['resource-copy']}><strong title={name}>{name}</strong></span>
                          {item.status && <small className={styles.status} data-status={item.status}>{copy[item.status]}</small>}
                        </span>
                      </Checkbox>
                    </li>
                  })}
                </ul>}
            </section>
          ))}
        </div>}
    </div>
  </section>
}
