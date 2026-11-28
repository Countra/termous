import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { CodingAgentTokenInput } from './CodingAgentTokenInput'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentGoalSettings({ budget, disabled, change }: {
  budget: number | null; disabled: boolean; change: (value: number | null) => void
}) {
  const { t } = useTranslation(), id = useId()
  return <section className={styles.section} aria-label="Goal">
    <h3>Goal</h3>
    <div className={styles.panel}>
      <div className={styles['numeric-row']}>
        <div className={styles['field-heading']}><label htmlFor={id}>{t('codingAgent.goalBudget')}</label><p id={`${id}-hint`}>{t('codingAgent.goalBudgetSettingsHint')}</p></div>
        <div className={styles['field-control']}>
          <CodingAgentTokenInput id={id} kind="goal" value={budget} aria-label={t('codingAgent.goalBudget')} aria-describedby={`${id}-hint`} disabled={disabled} onChange={change} />
        </div>
      </div>
    </div>
  </section>
}
