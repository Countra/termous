import { ArrowRight, Computer, Folder, Monitor, Terminal } from 'lucide-react'
import { useId } from 'react'
import { RemoteConnectionIcon } from './RemoteHostIcon'
import type { Host, RemoteHostIcons } from '#entities/remote-control'
import type { RemoteCopy } from '#features/remote-control'
import { DisclosureIcon } from '#shared/ui'
import type { RemoteConnectionKind } from '../model/resources'
import styles from './RemoteDeviceConnections.module.scss'

interface Props {
  host?: Host
  icons?: RemoteHostIcons
  profiles: Host['connections']
  copy: RemoteCopy
  disclosure?: { expanded: boolean; onToggle?: () => void }
  disabled: boolean
  openDesktop?: () => void
  create(id: string, kind: RemoteConnectionKind): void
}

export function RemoteDeviceConnections({ host, icons, profiles, copy, disclosure, disabled, openDesktop, create }: Props) {
  const listId = useId()
  const showRows = disclosure?.expanded ?? true
  if (!openDesktop && profiles.length === 0) return null

  return <section className={styles.group} data-compact={Boolean(disclosure) || undefined} aria-label={copy.localConnections}>
    {disclosure ? <button type="button" className={styles.disclosure} aria-controls={listId} aria-expanded={showRows}
      disabled={!disclosure.onToggle} onClick={disclosure.onToggle}>
      <Computer size={16} aria-hidden="true" /><span>{copy.localConnections}</span><DisclosureIcon expanded={showRows} />
    </button> : <h2 className={styles.heading}>{copy.localConnections}</h2>}
    <div id={listId} className={styles.rows} hidden={!showRows}>
      {openDesktop && <button className={`${styles.row} ${styles.desktop}`} type="button" disabled={disabled}
        aria-label={copy.deviceDesktop} onClick={openDesktop}>
        <span className={styles.icon}><Monitor size={19} aria-hidden="true" /></span>
        <span className={styles.label}><strong>{copy.deviceDesktop}</strong><small>{copy.deviceDesktopHint}</small></span>
        <ArrowRight className={styles.arrow} size={15} aria-hidden="true" />
      </button>}
      {profiles.map(profile => {
        const target = profile.kind === 'ssh' ? 'ssh' : profile.kind === 'desktop' ? 'desktop' : 'files'
        const Icon = target === 'ssh' ? Terminal : target === 'desktop' ? Monitor : Folder
        const action = target === 'ssh' ? copy.newTerminal : target === 'desktop' ? copy.newDesktop : copy.newFiles
        const protocol = target === 'ssh' ? 'SSH' : profile.engine.toUpperCase()
        const reason = profile.available ? undefined : profile.reason === 'desktop_capability_unsupported' ? copy.deviceConnectionUnsupported
          : profile.reason === 'remote_profile_changed' ? copy.changedProfile : profile.reason === 'remote_resource_forbidden'
            ? copy.profileNotAuthorized : copy.profileUnavailable
        return <button key={`${target}:${profile.id}`} className={styles.row} type="button" disabled={disabled || !profile.available}
          aria-label={`${action} · ${copy.localConnections} · ${profile.name}`} title={reason ?? profile.name}
          onClick={() => create(profile.id, target)}>
          <span className={styles.icon}><RemoteConnectionIcon host={host} icons={icons}><Icon size={16} aria-hidden="true" /></RemoteConnectionIcon></span>
          <span className={styles.label}><strong>{profile.name}</strong>{reason && <small>{reason}</small>}</span>
          {protocol && <span className={styles.protocol}>{protocol}</span>}
          {profile.available && <ArrowRight className={styles.arrow} size={15} aria-hidden="true" />}
        </button>
      })}
    </div>
  </section>
}
