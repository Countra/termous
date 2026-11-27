import { useRef, useState } from 'react'
import { Button, Checkbox, Input, Tag, Tooltip, type InputRef } from 'antd'
import { Folder, ListFilter, Route, Search, SearchX, Server, Terminal, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RemoteForwardingSource, RemoteHostConnection, RemotePolicy, RemotePolicyChange } from '#common/contracts'
import { uiStyles, WorkspaceEmptyState } from '#shared/ui'
import type { RemoteCopy } from '../model/copy'
import { hostConnectionKey } from '../model/policyEditor'
import { RemoteAccessHelp } from './RemoteAccessHelp'
import accessStyles from './RemoteAccessPanels.module.scss'
import styles from './RemoteProfileAccessPanel.module.scss'

interface SelectionProps {
  copy: RemoteCopy
  disabled: boolean
  full: boolean
  pending: ReadonlySet<string>
  onChange(change: RemotePolicyChange): void
}

export function RemoteForwardingAccessPanel({ sources, grants, onChange, ...selection }: SelectionProps & {
  sources: RemoteForwardingSource[]; grants: NonNullable<RemotePolicy['forwarding_grants']>
}) {
  const { t } = useTranslation()
  const owners = new Map(grants.map(grant => [grant.ssh_profile_id, grant.host_id]))
  const selected = new Set(sources.filter(profile => owners.get(profile.id) === profile.host_id).map(profile => `forwarding:${profile.id}`))
  const help = selection.full ? t('forwards.remoteWorkbench.access.fullHint') : t('forwards.remoteWorkbench.permission')
  return <RemoteProfileAccessPanel<RemoteForwardingSource> {...selection} sources={sources} selected={selected} keyFor={profile => `forwarding:${profile.id}`}
    iconFor={() => Route}
    title={t('forwards.title')} help={help}
    search={t('forwards.remoteWorkbench.access.search')}
    empty={t('forwards.remoteWorkbench.access.empty')} emptyHint={t('forwards.remoteWorkbench.access.emptyHint')}
    emptyIcon={<Route size={18} aria-hidden="true" />} limit={t('forwards.remoteWorkbench.access.limit', { count: 256 })}
    canGrant={profiles => selected.size + profiles.length <= 256}
    toggle={(profiles, grant) => onChange({ kind: 'forwarding', [grant ? 'add' : 'remove']: profiles.map(profile => profile.id) })} />
}

export function RemoteHostConnectionsPanel({ sources, hosts, onChange, ...selection }: SelectionProps & {
  sources: RemoteHostConnection[]; hosts: RemotePolicy['hosts']
}) {
  const grants = new Map((hosts ?? []).filter(host => host.terminal_file_access !== false).map(host => [host.id, new Set(
    (host.connections ?? []).map(grant => `${grant.kind}:${grant.id}`),
  )]))
  const current = sources.filter(profile => grants.get(profile.host_id)?.has(`${profile.kind}:${profile.id}`))
  const selected = new Set(current.map(hostConnectionKey))
  const counts = new Map<string, number>()
  for (const profile of current) counts.set(profile.host_id, (counts.get(profile.host_id) ?? 0) + 1)
  const { copy } = selection
  return <RemoteProfileAccessPanel<RemoteHostConnection> {...selection} sources={sources} selected={selected} keyFor={hostConnectionKey}
    iconFor={profile => profile.kind === 'files' ? Folder : Terminal}
    title={copy.hostConnections} help={copy.hostsHint} search={copy.searchProfiles}
    empty={copy.noConnections} emptyHint={copy.noHostsHint} emptyIcon={<Server size={18} aria-hidden="true" />} limit={copy.hostConnectionLimit}
    canGrant={profiles => {
      const hostId = profiles[0]?.host_id
      const count = hostId ? counts.get(hostId) : undefined
      return (count !== undefined || counts.size < 256) && (count ?? 0) + profiles.length <= 512
    }}
    toggle={(profiles, grant) => onChange({ kind: 'host_connections', connections: {
      [grant ? 'add' : 'remove']: profiles.map(({ host_id, kind, id }) => ({ host_id, kind, id })),
    } })} />
}

interface Props<Source> extends Omit<SelectionProps, 'onChange'> {
  sources: Source[]
  selected: ReadonlySet<string>
  title: string; help: string; search: string; empty: string; emptyHint: string; limit: string
  emptyIcon: React.ReactNode
  keyFor(profile: Source): string
  iconFor(profile: Source): LucideIcon
  canGrant(profiles: Source[]): boolean
  toggle(profiles: Source[], grant: boolean): void
}

function RemoteProfileAccessPanel<Source extends RemoteForwardingSource & { engine?: string }>(
  { copy, sources, selected, disabled, full, pending, title, help, search, empty, emptyHint, emptyIcon, limit, keyFor, iconFor, canGrant, toggle }: Props<Source>,
) {
  const { t } = useTranslation()
  const searchInput = useRef<InputRef>(null)
  const results = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [onlyGranted, setOnlyGranted] = useState(false)
  const term = query.trim().toLocaleLowerCase()
  const selectedOnly = !full && onlyGranted
  const filtered = Boolean(term) || selectedOnly
  const locked = disabled || full
  const checked = (profile: Source) => full || selected.has(keyFor(profile))
  const groups = new Map<string, { name: string; profiles: Source[] }>()
  for (const profile of sources) {
    if (selectedOnly && !checked(profile)) continue
    if (term && ![profile.name, profile.host_name, profile.engine].some(value => value?.toLocaleLowerCase().includes(term))) continue
    const group = groups.get(profile.host_id)
    if (group) group.profiles.push(profile)
    else groups.set(profile.host_id, { name: profile.host_name, profiles: [profile] })
  }

  function setFilters(nextQuery: string, nextOnlyGranted: boolean) {
    setQuery(nextQuery)
    setOnlyGranted(nextOnlyGranted)
    if (results.current) results.current.scrollTop = 0
  }

  if (sources.length === 0) {
    return <section aria-label={title}>
      <WorkspaceEmptyState className={styles.empty} icon={emptyIcon} title={empty} description={emptyHint} />
    </section>
  }

  return <section className={styles.workspace} aria-label={title}>
    <div className={styles.filters}>
      <Input className={`${uiStyles['search-input']} ${uiStyles['compact-search-input']} ${styles.search}`}
        ref={searchInput} size="small" prefix={<Search size={14} aria-hidden="true" />}
        aria-label={search} placeholder={search} allowClear value={query}
        onChange={event => setFilters(event.target.value, onlyGranted)} />
      <div className={styles['filter-actions']}>
        {!full && <Button className={styles.filter} size="small" aria-pressed={selectedOnly}
          icon={<ListFilter size={15} aria-hidden="true" />} onClick={() => setFilters(query, !selectedOnly)}>
          {t('remoteControl.profileAccess.grantedOnly')}
        </Button>}
        <div className={styles.summary}>
          <span className={styles.total} role="status">
            {t('remoteControl.profileAccess.authorized', { authorized: full ? sources.length : selected.size, total: sources.length })}
          </span>
          <RemoteAccessHelp label={`${title} · ${copy.permissionDetails}`}><p>{help}</p></RemoteAccessHelp>
        </div>
      </div>
    </div>
    <div className={styles.results} ref={results}>
      {groups.size === 0 ? <WorkspaceEmptyState className={styles.empty} icon={<SearchX size={18} aria-hidden="true" />}
        title={term ? t('remoteControl.profileAccess.noMatch') : t('remoteControl.profileAccess.noSelected')}
        action={<Button type="link" size="small" onClick={() => {
          setFilters('', false)
          searchInput.current?.focus({ preventScroll: true })
        }}>{t('remoteControl.profileAccess.clearFilter')}</Button>} /> :
        <div className={styles.groups}>
          {Array.from(groups, ([id, { name, profiles }]) => {
            const multiple = profiles.length > 1
            const canBatch = !full && !filtered && multiple
            const ungranted = profiles.filter(profile => !checked(profile))
            const allGranted = ungranted.length === 0
            const groupBusy = canBatch && profiles.some(profile => pending.has(keyFor(profile)))
            const groupAtLimit = canBatch && !allGranted && !canGrant(ungranted)
            const groupAction = allGranted ? t('remoteControl.profileAccess.removeGroup') : t('remoteControl.profileAccess.grantGroup')
            return <section key={id} className={styles.group} aria-label={name}>
              <header className={styles['group-header']}>
                <div className={styles['group-label']}>
                  <Server size={14} aria-hidden="true" />
                  <h3 className={styles['group-name']} title={name}>{name}</h3>
                  {!filtered && multiple && groups.size > 1 && <span className={styles['group-count']}>
                    {t('remoteControl.profileAccess.authorized', { authorized: profiles.length - ungranted.length, total: profiles.length })}
                  </span>}
                </div>
                {canBatch && <Tooltip title={groupAtLimit ? limit : undefined}>
                  <span className={styles['group-action']}>
                    <Button type="text" size="small" className={styles.batch} disabled={locked || groupAtLimit}
                      aria-label={`${groupAction} · ${name}`} aria-disabled={groupBusy || undefined} aria-busy={groupBusy}
                      onClick={() => { if (!groupBusy) toggle(allGranted ? profiles : ungranted, !allGranted) }}>
                      {groupAction}
                    </Button>
                  </span>
                </Tooltip>}
              </header>
              <ul className={styles.list}>
                {profiles.map(profile => {
                  const key = keyFor(profile)
                  const granted = checked(profile)
                  const busy = pending.has(key)
                  const atLimit = !granted && !canGrant([profile])
                  const Icon = iconFor(profile)
                  return <li key={key}>
                    <Checkbox className={`${accessStyles.choice} ${accessStyles['single-line-choice']}`} checked={granted} disabled={locked || atLimit}
                      title={atLimit ? limit : undefined} aria-busy={busy} aria-disabled={busy || undefined}
                      onChange={event => {
                        if (busy) return
                        if (selectedOnly && !event.target.checked) searchInput.current?.focus({ preventScroll: true })
                        toggle([profile], event.target.checked)
                      }}>
                      <span className={accessStyles['choice-name']}>
                        <span className={accessStyles['resource-icon']}><Icon size={17} aria-hidden="true" /></span>
                        <span className={accessStyles['resource-copy']}><strong title={profile.name}>{profile.name}</strong></span>
                        {profile.engine && <Tag>{profile.engine.toUpperCase()}</Tag>}
                      </span>
                    </Checkbox>
                  </li>
                })}
              </ul>
            </section>
          })}
        </div>}
    </div>
  </section>
}
