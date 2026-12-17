import { useId, useState, type ReactNode } from 'react'
import { Button, Tag, Tooltip } from 'antd'
import { ArrowUpRight, Folder, Monitor, SearchX, Server, Terminal } from 'lucide-react'
import { DisclosureIcon, WorkspaceEmptyState } from '#shared/ui'
import type { Host, RemoteHostIcons } from '#entities/remote-control'
import type { RemoteCopy } from '#features/remote-control'
import { filterDeviceConnections, searchRemoteConnections } from '../model/resources'
import { RemoteDeviceConnections } from './RemoteDeviceConnections'
import { RemoteConnectionIcon, RemoteHostIcon } from './RemoteHostIcon'
import styles from './RemoteResources.module.scss'

interface Props {
  hosts: Host[]
  localHost?: Host
  deviceName?: string
  openDesktop?: () => void
  icons?: RemoteHostIcons
  filter: string
  disabled: boolean
  copy: RemoteCopy
  clearSearchAction?: ReactNode
  create(id: string, kind: 'ssh' | 'files' | 'desktop'): void
}

export function RemoteHostList({ hosts, localHost, deviceName, openDesktop, icons, filter, disabled, copy, clearSearchAction, create }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const [deviceExpanded, setDeviceExpanded] = useState(false)
  const listId = useId()
  const query = filter.trim().toLowerCase()
  const visible = hosts.map(host => ({
    ...host,
    connections: searchRemoteConnections(host.connections, host.name, query, copy),
  })).filter(host => !query || host.connections.length > 0)
  const device = filterDeviceConnections(localHost, deviceName ?? '', query, copy, Boolean(openDesktop))
  if (!visible.length && !device.profiles.length && !device.desktop) {
    const Icon = query ? SearchX : Server
    return <WorkspaceEmptyState className={styles['sidebar-empty']} icon={<Icon size={18} strokeWidth={1.7} aria-hidden="true" />}
      title={query ? copy.noMatchingConnections : copy.noConnections}
      description={query ? undefined : copy.remoteHostsEmptyHint} action={query ? clearSearchAction : undefined} />
  }
  return <div className={styles.resources}>
    <RemoteDeviceConnections host={localHost} icons={icons} profiles={device.profiles} copy={copy}
      disclosure={{ expanded: Boolean(query) || deviceExpanded, onToggle: query ? undefined : () => setDeviceExpanded(value => !value) }}
      disabled={disabled} create={create} openDesktop={device.desktop ? openDesktop : undefined} />
    {visible.map(host => <section className={styles.profile} key={host.id} aria-label={host.name}>
      <button type="button" className={styles['profile-name']} aria-label={host.name} aria-controls={`${listId}-${host.id}`}
        aria-expanded={!!query || !collapsed.has(host.id)} disabled={Boolean(query)} onClick={() => setCollapsed(previous => {
        const next = new Set(previous)
        if (next.has(host.id)) next.delete(host.id); else next.add(host.id)
        return next
      })}><RemoteHostIcon hostId={host.id} iconId={host.iconId} icons={icons} /><strong title={host.name}>{host.name}</strong><small>{host.connections.length}</small>{!query && <DisclosureIcon expanded={!collapsed.has(host.id)} className={styles['host-arrow']} />}</button>
      <div id={`${listId}-${host.id}`} className={styles['host-connections']} hidden={!query && collapsed.has(host.id)}>{host.connections.map(profile => {
        const kind = profile.kind === 'desktop' ? 'desktop' : profile.kind === 'ssh' ? 'ssh' : 'files'
        const action = kind === 'desktop' ? copy.newDesktop : kind === 'ssh' ? copy.newTerminal : copy.newFiles
        const unavailable = profile.reason === 'remote_resource_forbidden' ? copy.profileNotAuthorized
          : profile.reason === 'desktop_capability_unsupported' ? copy.desktopUnsupported
          : profile.reason === 'remote_profile_changed' ? copy.changedProfile : copy.profileUnavailable
        return <Tooltip key={`${kind}:${profile.id}`} title={profile.available ? action : unavailable}>
          <span><Button block className={styles.connection} disabled={disabled || !profile.available}
            aria-label={`${action} · ${host.name} · ${profile.name}`}
            icon={<span className={`${styles['connection-icon']} ${kind === 'files' ? styles['files-icon'] : ''}`}>
              <RemoteConnectionIcon host={host} icons={icons}>{kind === 'desktop' ? <Monitor size={15} /> : kind === 'ssh' ? <Terminal size={15} /> : <Folder size={15} />}</RemoteConnectionIcon>
            </span>}
            onClick={() => create(profile.id, kind)}>
            <span className={styles['connection-name']}>{profile.name}</span>
            <Tag>{profile.reason === 'remote_resource_forbidden' ? copy.profileNotAuthorized : kind === 'ssh' ? 'SSH' : profile.engine.toUpperCase()}</Tag>
            <ArrowUpRight className={styles['connection-arrow']} size={12} />
          </Button></span>
        </Tooltip>
      })}</div>
    </section>)}
  </div>
}
