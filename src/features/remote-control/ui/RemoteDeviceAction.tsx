import { useId, useState, type ReactNode } from 'react'
import { Popover } from 'antd'
import { CircleArrowUp, CircleHelp, Monitor, MonitorCog, ShieldAlert, Smartphone, WifiOff, type LucideIcon } from 'lucide-react'
import type { CloudDevice, RemoteDevice } from '#common/contracts'
import { termousPopupProps } from '#shared/ui'
import { remoteErrorText, type RemoteCopy } from '../model/copy'
import { remoteDeviceState } from '../model/remoteDeviceState'
import styles from './RemoteAccountAccess.module.scss'

interface Props {
  device: Pick<CloudDevice, 'name' | 'status' | 'platform'>
  presence?: RemoteDevice
  trusted: boolean
  loading: boolean
  error?: unknown
  copy: RemoteCopy
  onConnect(): void
}

const helpPopup = {
  root: termousPopupProps.classNames.root,
  container: `${termousPopupProps.classNames.container} ${styles['help-surface']}`,
}

function ConnectionHelp({ label, icon: Icon, title, children }: {
  label: string; icon: LucideIcon; title: string; children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return <Popover trigger="click" destroyOnHidden placement="topRight" arrow={false} open={open} onOpenChange={setOpen}
    classNames={helpPopup} content={<div id={id} className={styles.guide}>
      <strong><Icon size={16} aria-hidden="true" />{title}</strong>
      {typeof children === 'string' ? <p>{children}</p> : children}
    </div>}>
    <button type="button" className={styles.help}
      aria-label={label} aria-expanded={open} aria-describedby={open ? id : undefined}
      onKeyDown={event => {
        if (!open) return
        if (event.key === 'Escape') event.stopPropagation()
        if (event.key === 'Escape' || event.key === 'Tab') setOpen(false)
      }}>
      <CircleHelp size={15} aria-hidden="true" />
    </button>
  </Popover>
}

export function ConnectionButton({ label, disabled, onConnect, children }: {
  label: string; disabled: boolean; onConnect(): void; children?: ReactNode
}) {
  return <span className={styles.connection}>
    <button type="button" className={styles.connect} disabled={disabled} onClick={onConnect}>
      <Monitor size={15} strokeWidth={1.8} aria-hidden="true" />{label}
    </button>
    {children}
  </span>
}

export function RemoteDeviceAction({ device, presence, trusted, loading, error, copy, onConnect }: Props) {
  const state = remoteDeviceState(presence)
  const authorized = trusted && device.status === 'active' && state !== 'untrusted'
  const available = authorized && state === 'ready'
  const online = authorized && presence?.online === 'online'
  const offline = authorized && state === 'offline'

  function guide() {
    const label = `${copy.connectionHelp} · ${device.name}`
    const help = (icon: LucideIcon, title: string, detail: ReactNode) =>
      <ConnectionHelp label={label} icon={icon} title={title}>{detail}</ConnectionHelp>
    if (device.platform === 'android' || presence?.advertisement?.platform === 'android') {
      return help(Smartphone, copy.phoneTitle, copy.phoneHelp)
    }
    if (!trusted) return help(ShieldAlert, copy.localTrustTitle, copy.localTrust)
    if (!authorized) return help(ShieldAlert, copy.targetTrustTitle, copy.targetTrust)
    if (state === 'incompatible') return help(CircleArrowUp, copy.updateTitle, copy.updateRequired)
    if (offline) return help(WifiOff, copy.targetOffline, copy.targetStart)
    if (state !== 'disabled') {
      return help(CircleHelp, copy.unknown, remoteErrorText(copy, error, copy.statusRetry))
    }
    return help(MonitorCog, copy.targetSetup, <ol>
      <li>{copy.targetPath}</li>
      <li>{copy.targetEnable}</li>
    </ol>)
  }
  return <span className={styles.actions}>
    <span className={styles.status} data-online={online}>
      {online ? copy.online : offline ? copy.offline : copy.unknown}
    </span>
    <ConnectionButton label={copy.connect} disabled={!available} onConnect={onConnect}>
      {!available && !loading && guide()}
    </ConnectionButton>
  </span>
}
