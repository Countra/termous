import { Button, Modal, Tooltip } from 'antd'
import { ArrowDown, ArrowUp, ArrowUpDown, Laptop, Share2, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getTermousBridge } from '#shared/bridge'
import { FeedbackMessageScope, modalSurfaceStyles, termousPopupProps } from '#shared/ui'
import { shareConnectionPhase } from '../model/presentation'
import { useShareConnectionStatus } from '../model/useShareConnectionStatus'
import { DeviceSharingWorkspace } from './DeviceSharingWorkspace'
import { ShareConnectionHint } from './ShareConnections'
import styles from './DeviceSharing.module.scss'

interface Props {
  generation?: string
  signedIn: boolean
  onOpenAccount(): void
}

export function DeviceSharingControl({ generation, signedIn, onOpenAccount }: Props) {
  const { t } = useTranslation()
  const [entry, setEntry] = useState<'received' | 'transfers'>()
  const bridge = getTermousBridge()?.deviceSharing
  const status = useShareConnectionStatus(bridge, signedIn ? generation : undefined)
  const phase = shareConnectionPhase(status)
  const upload = (status?.upload_bytes_per_second ?? 0) > 0
  const download = (status?.download_bytes_per_second ?? 0) > 0
  const Direction = upload && download ? ArrowUpDown : upload ? ArrowUp : ArrowDown
  const open = entry !== undefined
  const title = t('deviceSharing.title')
  const hint = status ? <ShareConnectionHint status={status} /> : title
  return <>
    <Tooltip {...termousPopupProps} title={open ? null : hint} placement="bottom">
      <button type="button" className={styles.trigger} data-tour="device-sharing" aria-label={title} aria-haspopup="dialog" aria-expanded={open} data-phase={phase}
        aria-description={status ? t(`deviceSharing.connection.state.${phase}`) : undefined}
        onClick={() => setEntry(phase === 'transferring' ? 'transfers' : 'received')}>
        <Share2 size={16} strokeWidth={1.8} aria-hidden="true" />
        {phase === 'transferring'
          ? <span className={styles['activity-indicator']} aria-hidden="true"><Direction size={9} strokeWidth={2.4} /></span>
          : (phase === 'connecting' || phase === 'reconnecting' || phase === 'connected')
            && <span className={styles['connection-indicator']} aria-hidden="true" />}
      </button>
    </Tooltip>
    <Modal open={open} title={title} closeIcon={<X size={16} aria-hidden="true" />} footer={null} width={860}
      destroyOnHidden rootClassName={modalSurfaceStyles.root} wrapClassName={styles.overlay} className={styles.modal} classNames={{ container: styles.surface, body: styles.body }}
      onCancel={() => setEntry(undefined)}>
      {open && <div data-termous-shortcut-exclusive="true">
        <FeedbackMessageScope scope="device-sharing">
          {bridge && generation ? <DeviceSharingWorkspace key={generation} bridge={bridge} generation={generation} status={status} initialTab={entry} /> : <div className={styles['empty-state']}>
            <Laptop size={28} />
            <p>{t(!bridge ? 'deviceSharing.desktopRequired' : signedIn ? 'deviceSharing.activeDeviceRequired' : 'deviceSharing.signInRequired')}</p>
            {bridge && <Button type="primary" onClick={() => { setEntry(undefined); onOpenAccount() }}>
              {t(signedIn ? 'deviceSharing.manageDevices' : 'deviceSharing.openAccount')}
            </Button>}
          </div>}
        </FeedbackMessageScope>
      </div>}
    </Modal>
  </>
}
