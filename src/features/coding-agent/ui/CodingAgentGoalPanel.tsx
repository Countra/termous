import { useRef, useState } from 'react'
import { Alert, Button, Tag } from 'antd'
import { Pause, Play, Target } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentGoalState } from '#common/coding-agent'
import styles from './CodingAgentModes.module.scss'

export function CodingAgentGoalPanel({ state, disabled, send, edit, retry }: {
  state?: CodingAgentGoalState; disabled: boolean; send: (action: CodingAgentAction, body: Partial<CodingAgentCommand>) => Promise<unknown>; edit: () => void; retry: () => void
}) {
  const { t } = useTranslation()
  const pending = useRef(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const goal = state?.value
  async function change(action: 'goal-set' | 'goal-clear', status?: 'active' | 'paused') {
    if (pending.current || disabled) return
    pending.current = true; setBusy(true); setError('')
    try { await send(action, status ? { goal: { status } } : {}) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { pending.current = false; setBusy(false) }
  }
  const locked = disabled || busy || !state?.available || !!state.error
  const resume = goal && ['paused', 'blocked', 'usageLimited', 'budgetLimited'].includes(goal.status)
  return <>
    {(state?.error || error) && <Alert type="warning" title={state?.error || error} action={<Button size="small" onClick={() => { setError(''); retry() }}>{t('codingAgent.retry')}</Button>} />}
    {goal && <section className={styles.panel} aria-label="Goal">
      <div className={styles.heading}><Target size={16} /><strong>Goal</strong><Tag>{t(`codingAgent.goalStatus_${goal.status}`, { defaultValue: goal.status })}</Tag></div>
      <p className={styles.objective}>{goal.objective}</p>
      <div className={styles.footer}>
        <small>{t('codingAgent.goalUsage', { tokens: goal.tokens_used.toLocaleString(), seconds: goal.time_used_seconds.toLocaleString() })}{goal.token_budget !== null && ` · ${t('codingAgent.goalBudgetValue', { tokens: goal.token_budget.toLocaleString() })}`}</small>
        <div className={styles.actions}>
          {goal.status === 'active' && <Button size="small" icon={<Pause size={13} />} disabled={locked} onClick={() => void change('goal-set', 'paused')}>{t('codingAgent.goalPause')}</Button>}
          {resume && <Button size="small" icon={<Play size={13} />} disabled={locked} onClick={() => void change('goal-set', 'active')}>{t('codingAgent.goalResume')}</Button>}
          <Button size="small" disabled={locked} onClick={edit}>{t('codingAgent.goalEdit')}</Button>
          <Button size="small" disabled={locked} onClick={() => void change('goal-clear')}>{t('codingAgent.goalClear')}</Button>
        </div>
      </div>
    </section>}
  </>
}
