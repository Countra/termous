import { useId, useRef, useState } from 'react'
import { Alert, Button, InputNumber } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSettings, CodingAgentSettingsPatch } from '#common/coding-agent'
import styles from './CodingAgentModes.module.scss'

export function CodingAgentGoalSettings({ saved, busy, save }: {
  saved: CodingAgentSettings; busy: boolean; save: (patch: CodingAgentSettingsPatch) => Promise<void>
}) {
  const { t } = useTranslation(), id = useId()
  const [budget, setBudget] = useState<number | null>(saved.codex?.goal?.token_budget ?? null)
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const pending = useRef(false)
  const valid = budget === null || Number.isSafeInteger(budget) && budget > 0
  const changed = budget !== (saved.codex?.goal?.token_budget ?? null)
  async function commit() {
    if (pending.current || busy || !valid || !changed) return
    pending.current = true; setSaving(true); setError('')
    try { await save({ codex: { goal: { token_budget: budget ?? undefined } } }) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { pending.current = false; setSaving(false) }
  }
  return <section className={styles.settings} aria-label="Goal">
    <h3>Goal</h3>
    <label htmlFor={id}>{t('codingAgent.goalBudget')}</label>
    <div className={styles.budget}>
      <InputNumber id={id} className={styles['budget-input']} value={budget} min={1} max={Number.MAX_SAFE_INTEGER} precision={0} placeholder={t('codingAgent.goalBudgetDefault')} aria-describedby={`${id}-hint`} disabled={busy || saving} onChange={(value) => { setBudget(value); setError('') }} onPressEnter={() => void commit()} />
      <Button loading={saving} disabled={busy || saving || !valid || !changed} onClick={() => void commit()}>{t('codingAgent.saveGoalBudget')}</Button>
    </div>
    <small id={`${id}-hint`}>{t('codingAgent.goalBudgetSettingsHint')}</small>
    {error && <Alert type="error" title={error} />}
  </section>
}
