import { useTranslation } from 'react-i18next'
import type { RemoteDesktopSession } from '#entities/remote-desktop'
import type { RemoteDesktopViewerState } from '#features/remote-desktop'
import type { RemoteDeviceIdentity } from '#common/contracts'
import { RemoteDesktopConnectionQuality } from './RemoteDesktopConnectionQuality.tsx'
import { rdpSessionEnd } from '../model/sessionEnd'
import { DesktopTransferStatus } from './files/DesktopTransferStatus'
import type { VncHandoffPhase } from './VncHandoffState'
import styles from './RemoteDesktopStatusBar.module.scss'

interface Props {
  session?: RemoteDesktopSession
  viewerState?: RemoteDesktopViewerState
  vncHandoffPhase?: VncHandoffPhase
  remoteDevice?: RemoteDeviceIdentity
  filesOpen?: boolean
  onOpenTransfers?: () => void
}

export function RemoteDesktopStatusBar({ session, viewerState, vncHandoffPhase, remoteDevice, filesOpen, onOpenTransfers }: Props) {
  const { t } = useTranslation()
  const reconnectAttempt = session?.reconnect_attempt ?? 0
  const statusLabel = rdpSessionEnd(session) ? 'remoteDesktop.disconnected' : session ? `remoteDesktop.status.${session.status}` : 'app.noSessions'
  const reconnectMaxAttempts = session?.reconnect_max_attempts ?? 0
  const viewingDevice = remoteDevice && session?.remote_viewer?.phase === 'viewing' ? [remoteDevice.name, remoteDevice.id].filter(Boolean).join(' · ') : undefined
  return <footer className={styles.statusbar}>
    <div className={styles['status-context']}>
      <span className={styles.dot} data-status={vncHandoffPhase === 'switching' || vncHandoffPhase === 'returning' ? 'reconnecting' : session?.status} />
      <strong>{t(vncHandoffPhase ? `remoteDesktop.vncHandoff.${vncHandoffPhase}.status` : statusLabel)}</strong>
      {session && <span className={styles['status-host']}>{session.host_name}</span>}
      {viewingDevice && <span className={styles['status-target']} title={viewingDevice}>{t('remoteConnections.viewing')} · {viewingDevice}</span>}
      {viewerState?.targetLabel && <span className={styles['status-target']}>{viewerState.targetLabel}</span>}
      {!vncHandoffPhase && viewerState?.desktopName && <span className={styles['desktop-name']}>{viewerState.desktopName}</span>}
      {!vncHandoffPhase && session?.status === 'reconnecting' && reconnectAttempt > 0 && reconnectMaxAttempts > 0 && <span className={styles['reconnect-progress']}>{t('remoteDesktop.reconnectProgress', { current: reconnectAttempt, total: reconnectMaxAttempts })}</span>}
    </div>
    <div className={styles.actions}>
      {session?.protocol === 'rdp' && onOpenTransfers && <DesktopTransferStatus sessionId={session.id} open={filesOpen} onOpen={onOpenTransfers} />}
      {session && !vncHandoffPhase && <RemoteDesktopConnectionQuality sessionId={session.id} connected={viewerState?.connection === 'connected'} showSshLatency={session.route === 'ssh_tunnel'} />}
    </div>
  </footer>
}
