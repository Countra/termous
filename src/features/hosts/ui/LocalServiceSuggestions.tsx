import { Button } from 'antd'
import { Monitor, Terminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { LocalServiceCandidate } from '../model/localConnections'
import styles from './LocalConnectionsSettings.module.scss'

export function LocalServiceSuggestions({ titleId, candidates, detecting, pending, disabled, onSelect }: {
  titleId: string
  candidates: LocalServiceCandidate[]
  detecting: boolean
  pending?: string
  disabled: boolean
  onSelect(candidate: LocalServiceCandidate, configure: boolean): void
}) {
  const { t } = useTranslation()
  return <section className={styles.suggestions} aria-labelledby={titleId}>
    <ul className={styles.list} aria-busy={detecting}>
    {candidates.map(candidate => {
      const canAdd = candidate.protocol === 'vnc' || (candidate.protocol === 'rdp' && Boolean(candidate.username))
      const address = candidate.address.includes(':') && !candidate.address.startsWith('[') ? `[${candidate.address}]` : candidate.address
      const endpoint = `${address}:${candidate.port}`
      const Icon = candidate.protocol === 'ssh' ? Terminal : Monitor
      return <li className={styles.service} key={candidate.id}>
        <span className={styles.icon}><Icon size={16} aria-hidden="true" /></span>
        <div className={styles.details}>
          <strong>{candidate.protocol.toUpperCase()}</strong>
          <code title={endpoint}>{endpoint}</code>
        </div>
        <div className={`${styles.actions} ${styles['service-actions']}`}>
          <Button size="small" type={canAdd ? 'text' : 'default'} disabled={disabled || detecting}
            aria-label={t('localConnections.configureService', { protocol: candidate.protocol.toUpperCase(), endpoint })}
            onClick={() => onSelect(candidate, true)}>
            {t('localConnections.configure')}
          </Button>
          {canAdd && <Button size="small" loading={pending === candidate.id} disabled={disabled || detecting}
            aria-label={t('localConnections.addService', { protocol: candidate.protocol.toUpperCase(), endpoint })}
            onClick={() => onSelect(candidate, false)}>
            {t('localConnections.quickAdd')}
          </Button>}
        </div>
      </li>
    })}
    </ul>
  </section>
}
