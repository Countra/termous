import { Button } from 'antd'
import { MonitorUp, Undo2 } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { RemoteDeviceIdentity } from '#common/contracts'
import styles from './VncHandoffState.module.scss'

export type VncHandoffPhase = 'switching' | 'viewing' | 'returning'

export function VncHandoffState({ phase, reclaimPending, onReclaim, remoteDevice }: {
  phase: VncHandoffPhase
  reclaimPending: boolean
  onReclaim?: () => void
  remoteDevice?: RemoteDeviceIdentity
}) {
  const { t } = useTranslation()
  const heading = useId()

  return <div className={styles.stage}>
    <section className={styles.panel} aria-labelledby={heading}>
      <span className={styles.icon}><MonitorUp size={22} aria-hidden="true" /></span>
      <div className={styles.copy} role="status">
        <h2 id={heading}>{t(`remoteDesktop.vncHandoff.${phase}.title`)}</h2>
        <p>{t(`remoteDesktop.vncHandoff.${phase}.description`)}</p>
        {remoteDevice && <p className={styles['remote-device']}>{[remoteDevice.name, remoteDevice.id].filter(Boolean).join(' · ')}</p>}
      </div>
      {onReclaim && <Button type="primary" className={styles.action} icon={<Undo2 size={15} aria-hidden="true" />}
        disabled={reclaimPending} aria-busy={phase === 'returning'} onClick={onReclaim}>
        {t(phase === 'switching' ? 'remoteDesktop.vncHandoff.cancel' : 'remoteDesktop.vncHandoff.reclaim')}
      </Button>}
    </section>
  </div>
}
