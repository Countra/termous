import { useState } from 'react'
import { Button } from 'antd'
import { ArrowRight, Bot, Folder, Monitor, Search, ShieldCheck, Terminal } from 'lucide-react'
import type { RemoteHostIcons, Session } from '#entities/remote-control'
import type { RemoteCopy } from '#features/remote-control'
import { filterDeviceConnections, filterRemoteSessions, searchRemoteConnections, type RemoteResources, type RemoteConnectionKind, type RemoteResourceFilters, type RemoteResourceTab } from '../model/resources'
import { RemoteConnectionIcon } from './RemoteHostIcon'
import { RemoteDeviceConnections } from './RemoteDeviceConnections'
import styles from './RemoteOverview.module.scss'

interface Props {
  resources: RemoteResources
  icons?: RemoteHostIcons
  copy: RemoteCopy
  deviceName: string
  filters: RemoteResourceFilters
  disabled: boolean
  name(session: Session): string
  open(session: Session): void
  create(id: string, kind: 'ssh' | 'files' | 'desktop'): void
  showResources(tab: RemoteResourceTab): void
  openAgent?: () => void
  openDeviceDesktop?: () => void
}

export function RemoteOverview({ resources, icons, copy, deviceName, filters, disabled, name, open, create, showResources, openAgent, openDeviceDesktop }: Props) {
  const [selection, setSelection] = useState<RemoteConnectionKind>()
  const query = filters.hosts.trim().toLowerCase()
  const { hosts, localHost, sessionHost } = resources
  const connections = hosts.flatMap(host => (
    searchRemoteConnections(host.connections, host.name, query, copy).map(profile => ({ host, profile }))
  ))
  const device = filterDeviceConnections(localHost, deviceName, query, copy, Boolean(openDeviceDesktop))
  const count = (value: RemoteConnectionKind) => connections.filter(item => item.profile.kind === value).length
  const kinds = ['ssh', 'desktop', 'files'] as const
  const kind = selection ?? kinds.find(value => count(value) > 0) ?? 'ssh'
  const visible = connections.filter(item => item.profile.kind === kind)
  const sessions = filterRemoteSessions(resources, filters.sessions, copy, name)
  const emptyConnections = <div className={styles['empty-list']}><Search size={20} aria-hidden="true" />
    <span>{query ? copy.noMatchingConnections : copy.noConnections}</span><small>{copy.emptyHint}</small>
  </div>

  const connectionRow = ({ host, profile }: typeof connections[number]) => <button key={`${profile.kind}:${profile.id}`} className={styles.connection}
    disabled={disabled || !profile.available} title={profile.available ? undefined : profile.reason === 'remote_resource_forbidden' ? copy.profileNotAuthorized
      : profile.reason === 'desktop_capability_unsupported' ? copy.desktopUnsupported : profile.reason === 'remote_profile_changed' ? copy.changedProfile : copy.profileUnavailable}
    aria-label={`${profile.kind === 'desktop' ? copy.newDesktop : profile.kind === 'ssh' ? copy.newTerminal : copy.newFiles} · ${host.name} · ${profile.name}`}
    onClick={() => create(profile.id, profile.kind === 'desktop' ? 'desktop' : profile.kind === 'ssh' ? 'ssh' : 'files')}>
    <span className={styles['resource-icon']}><RemoteConnectionIcon host={host} icons={icons}>{profile.kind === 'desktop' ? <Monitor size={18} /> : profile.kind === 'ssh' ? <Terminal size={18} /> : <Folder size={18} />}</RemoteConnectionIcon></span>
    <span className={styles['resource-name']}><strong>{profile.name}</strong><small>{host.name}</small></span>
    <span className={styles.engine}>{profile.reason === 'remote_resource_forbidden' ? copy.profileNotAuthorized : profile.kind === 'ssh' ? 'SSH' : profile.engine.toUpperCase()}</span>
    <ArrowRight size={15} className={styles.arrow} />
  </button>

  return <div className={styles.overview}>
    <div className={styles.content}>
      <header className={styles.intro}>
        <div className={styles.device}><Monitor size={18} /><span>{copy.controlledComputer}</span><strong title={deviceName}>{deviceName}</strong></div>
        <h1>{copy.workspaceTitle}</h1>
        <p>{copy.workspaceHint}</p>
      </header>

      {sessions.length > 0 ? <section className={styles.section} aria-label={copy.existingSessions}>
        <div className={styles.heading}><h2>{copy.existingSessions}</h2><span>{sessions.length}</span></div>
        <div className={styles['session-list']}>
          {sessions.slice(0, 4).map(session => <button key={session.id} className={styles.session} disabled={disabled}
            aria-label={`${copy.openSession} · ${name(session)}`} onClick={() => open(session)}>
            <span className={styles['resource-icon']}><RemoteConnectionIcon host={sessionHost(session)} icons={icons}>{session.kind === 'desktop' ? <Monitor size={18} /> : session.kind === 'ssh' ? <Terminal size={18} /> : <Folder size={18} />}</RemoteConnectionIcon></span>
            <span className={styles['resource-name']}><strong>{name(session)}</strong><small>{session.kind === 'desktop' ? copy.desktop : session.kind === 'ssh' ? copy.terminal : copy.files}<span className={`${styles.dot} ${['connected', 'ready', 'streaming', 'reattach_wait'].includes(session.state) ? styles.online : ''}`} />{['connected', 'ready', 'streaming', 'reattach_wait'].includes(session.state) ? copy.connected : ['connecting', 'reconnecting'].includes(session.state) ? copy.connecting : copy.disconnected}</small></span>
            <ArrowRight size={15} className={styles.arrow} />
          </button>)}
        </div>
        {sessions.length > 4 && <Button type="link" className={styles.more} onClick={() => showResources('sessions')}>{copy.allSessions}<ArrowRight size={14} aria-hidden="true" /></Button>}
      </section> : null}

      <RemoteDeviceConnections host={localHost} icons={icons} profiles={device.profiles} copy={copy} disabled={disabled} create={create}
        openDesktop={device.desktop ? openDeviceDesktop : undefined} />

      {connections.length > 0 ? <section className={styles.section} aria-label={copy.hostConnections}>
        <div className={styles.heading}>
          <h2>{copy.hostConnections}</h2>
          <div className={styles.switcher} role="group" aria-label={copy.hostConnections}>
            {kinds.map(value => {
              const Icon = value === 'desktop' ? Monitor : value === 'ssh' ? Terminal : Folder
              const label = value === 'desktop' ? copy.desktop : value === 'ssh' ? copy.terminal : copy.files
              return <button key={value} type="button" aria-pressed={kind === value} onClick={() => setSelection(value)}>
                <Icon size={14} aria-hidden="true" />{label}<span aria-hidden="true">{count(value)}</span>
              </button>
            })}
          </div>
        </div>
        {visible.length > 0 ? <div className={styles['connection-list']}>{visible.slice(0, 6).map(connectionRow)}</div> : emptyConnections}
        {visible.length > 6 && <Button type="link" className={styles.more} onClick={() => showResources('hosts')}>{copy.allConnections}<ArrowRight size={14} aria-hidden="true" /></Button>}
      </section> : !device.desktop && device.profiles.length === 0 ? emptyConnections : null}

      {openAgent ? <button className={styles.agent} onClick={openAgent} disabled={disabled}>
        <Bot size={20} /><span><strong>{copy.startAgent}</strong><small>{copy.agentEntryHint}</small></span><ArrowRight size={16} />
      </button> : null}
      <p className={styles.notice}><ShieldCheck size={14} />{copy.shellNotice}</p>
    </div>
  </div>
}
