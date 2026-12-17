import { useEffect, useId, useRef, useState } from 'react'
import { Alert, Button, Modal, Tooltip } from 'antd'
import { ChevronDown, Pause, Pencil, Play, Target, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentAction, CodingAgentCommand, CodingAgentGoal, CodingAgentGoalState } from '#common/coding-agent'
import { modalSurfaceStyles } from '#shared/ui'
import { formatCodingAgentTokens } from '../model/contextUsage'
import { formatWorkDuration } from '../model/turnPresentation'
import { CodingAgentGoalEditor } from './CodingAgentGoalEditor'
import { CodingAgentFeedbackNotice } from './primitives/CodingAgentFeedbackNotice'
import styles from './CodingAgentGoalPanel.module.scss'

function LiveGoalDuration({ seconds, locale }: { seconds: number; locale?: string }) {
  const [elapsedMs, setElapsedMs] = useState(0)
  useEffect(() => {
    // 计时只补齐本次原生上报后的显示值，使用单调时钟避免系统时间调整和回调延迟影响计时。
    const observedAt = performance.now()
    const timer = window.setInterval(() => setElapsedMs(performance.now() - observedAt), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return formatWorkDuration(seconds * 1000 + elapsedMs, locale)
}

export function CodingAgentGoalPanel({ state, activeTurnId, disabled, send, retry }: {
  state?: CodingAgentGoalState; activeTurnId?: string; disabled: boolean; retry: () => void
  send: (action: CodingAgentAction, body: Partial<CodingAgentCommand>) => Promise<unknown>
}) {
  const { t, i18n } = useTranslation()
  const detailId = useId()
  const objectiveId = useId()
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState<CodingAgentGoal>()
  const goal = state?.value
  const locked = disabled || busy || !state?.available || !!state.error
  const staleDelete = !!deleting && (goal?.created_at !== deleting.created_at || goal?.objective !== deleting.objective)

  async function change(action: 'goal-set' | 'goal-clear', body: Partial<CodingAgentCommand>) {
    if (pending.current || locked) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await send(action, body)
      if (action === 'goal-clear') {
        setDeleting(undefined)
        setExpanded(false)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const active = goal?.status === 'active'
  const resumable = goal && ['paused', 'blocked', 'usageLimited', 'budgetLimited'].includes(goal.status)
  const toggleLabel = t(active ? 'codingAgent.goalPause' : 'codingAgent.goalResume')
  const status = goal && t(`codingAgent.goalStatus_${goal.status}`, { defaultValue: goal.status })
  const liveDuration = active && activeTurnId && state?.available && !state.error
  const warning = state?.error || (!deleting && error)
  return <>
    {warning && <CodingAgentFeedbackNotice type="warning" feedback={{ operation: state?.error ? 'goal_read' : 'goal-set', message: warning }}
      action={<Button size="small" onClick={() => { setError(''); retry() }}>{t('codingAgent.retry')}</Button>} />}
    {goal && <section className={styles.panel} aria-label="Goal" aria-busy={busy}>
      <div className={styles.bar}>
        <button className={styles.summary} type="button"
          aria-label={t('codingAgent.goalDetails', { status })} aria-expanded={expanded} aria-controls={detailId} aria-describedby={objectiveId}
          onClick={() => setExpanded(value => !value)}>
          <Target size={15} aria-hidden="true" className={styles.target} />
          <span className={styles.status}>{active ? t('codingAgent.goalPursuing') : status}</span>
          <span id={objectiveId} className={styles.objective}>{goal.objective}</span>
          <span className={styles.duration}>
            {liveDuration ? <LiveGoalDuration
              key={JSON.stringify([activeTurnId, goal.created_at, goal.objective, goal.time_used_seconds])}
              seconds={goal.time_used_seconds} locale={i18n?.language} />
              : formatWorkDuration(goal.time_used_seconds * 1000, i18n?.language)}
          </span>
          <ChevronDown size={13} aria-hidden="true" className={styles.chevron} />
        </button>
        <div className={styles.actions}>
          {(active || resumable) && <Tooltip title={toggleLabel}>
            <Button className={styles.action} type="text" size="small" aria-label={toggleLabel}
              icon={active ? <Pause size={14} /> : <Play size={14} />} disabled={locked}
              loading={busy && !deleting} onClick={() => void change('goal-set', { goal: { status: active ? 'paused' : 'active' } })} />
          </Tooltip>}
          <Tooltip title={t('codingAgent.goalDelete')}>
            <Button className={styles.action} type="text" size="small" aria-label={t('codingAgent.goalDelete')}
              icon={<Trash2 size={14} />} disabled={locked} onClick={() => { setError(''); setDeleting(goal) }} />
          </Tooltip>
        </div>
      </div>
      <div id={detailId} hidden={!expanded} className={styles.details}>
        {expanded && <>
          <div className={styles.footer}>
            <span><span title={goal.tokens_used >= 1_000 ? goal.tokens_used.toLocaleString(i18n?.language) : undefined}>
              {t('codingAgent.goalUsage', { tokens: formatCodingAgentTokens(goal.tokens_used) })}
            </span>{goal.token_budget !== null && <> · <span title={goal.token_budget >= 1_000 ? goal.token_budget.toLocaleString(i18n?.language) : undefined}>
              {t('codingAgent.goalBudgetValue', { tokens: formatCodingAgentTokens(goal.token_budget) })}
            </span></>}</span>
            <Button type="text" size="small" icon={<Pencil size={13} />} disabled={locked} onClick={() => setEditing(true)}>{t('codingAgent.goalEdit')}</Button>
          </div>
        </>}
      </div>
    </section>}
    {editing && <CodingAgentGoalEditor goal={goal} disabled={locked}
      save={async (value) => { await send('goal-set', { goal: value }) }} close={() => setEditing(false)} />}
    {deleting && <Modal open centered rootClassName={modalSurfaceStyles.root} width={420}
      title={t('codingAgent.goalDelete')} okText={t('codingAgent.goalDelete')} cancelText={t('codingAgent.cancel')}
      confirmLoading={busy} closable={!busy} keyboard={!busy} mask={{ closable: false }}
      okButtonProps={{ danger: true, disabled: locked || staleDelete }} cancelButtonProps={{ disabled: busy }}
      onCancel={() => { if (!pending.current) { setDeleting(undefined); setError('') } }}
      onOk={() => { if (!staleDelete) void change('goal-clear', {}) }}>
      {t('codingAgent.goalDeleteConfirm')}
      {staleDelete && <Alert type="warning" title={t('codingAgent.goalDeleteStale')} />}
      {error && <CodingAgentFeedbackNotice feedback={{ operation: 'goal-clear', message: error }} dismiss={() => setError('')} />}
    </Modal>}
  </>
}
