import { Button, Modal, Tooltip } from 'antd'
import { Laptop, Share2, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getTermousBridge } from '#shared/bridge'
import { FeedbackMessageScope, modalSurfaceStyles } from '#shared/ui'
import { DeviceSharingWorkspace } from './DeviceSharingWorkspace'
import styles from './DeviceSharing.module.scss'

interface Props {
  generation?: string
  signedIn: boolean
  onOpenAccount(): void
}

export function DeviceSharingControl({ generation, signedIn, onOpenAccount }: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const bridge = getTermousBridge()?.deviceSharing
  const title = t('deviceSharing.title')
  return <>
    <Tooltip title={open ? null : title} placement="bottom">
      <button type="button" className={styles.trigger} aria-label={title} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <Share2 size={16} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </Tooltip>
    <Modal open={open} title={title} closeIcon={<X size={16} aria-hidden="true" />} footer={null} width={860}
      destroyOnHidden rootClassName={modalSurfaceStyles.root} wrapClassName={styles.overlay} className={styles.modal} classNames={{ container: styles.surface, body: styles.body }}
      onCancel={() => setOpen(false)}>
      {open && <div data-termous-shortcut-exclusive="true">
        <FeedbackMessageScope scope="device-sharing">
          {bridge && generation ? <DeviceSharingWorkspace key={generation} bridge={bridge} generation={generation} /> : <div className={styles['empty-state']}>
            <Laptop size={28} />
            <p>{t(!bridge ? 'deviceSharing.desktopRequired' : signedIn ? 'deviceSharing.activeDeviceRequired' : 'deviceSharing.signInRequired')}</p>
            {bridge && <Button type="primary" onClick={() => { setOpen(false); onOpenAccount() }}>
              {t(signedIn ? 'deviceSharing.manageDevices' : 'deviceSharing.openAccount')}
            </Button>}
          </div>}
        </FeedbackMessageScope>
      </div>}
    </Modal>
  </>
}
