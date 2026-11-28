import { useTranslation } from 'react-i18next'
import type { AgentModelUnavailableReason } from '../model/agentModelPicker.ts'
import styles from './AgentResponseOptionsMenu.module.scss'

export function AgentModelAvailability({ reason }: { reason: AgentModelUnavailableReason }) {
  const { t } = useTranslation()
  return (
    <div className={styles['model-availability']} role="note">
      <strong>{t(`agent.header.modelUnavailableReason.${reason}`)}</strong>
      <p>{t(`agent.header.modelUnavailableHint.${reason}`)}</p>
    </div>
  )
}
