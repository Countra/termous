import { useId } from 'react'
import { Button, Input } from 'antd'
import { ArrowRight, ArrowUp, Lightbulb, LoaderCircle, Pencil, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './CodingAgentPlanDecision.module.scss'
import rowStyles from '../CodingAgentDecisionRow.module.scss'

export function CodingAgentPlanDecision({ disabled, submitting, canImplement, text, onTextChange, implement, refine, dismiss }: {
  disabled: boolean
  submitting?: 'implement' | 'refine'
  canImplement: boolean
  text: string
  onTextChange: (value: string) => void
  implement: () => void
  refine: () => void
  dismiss: () => void
}) {
  const { t } = useTranslation()
  const titleId = useId()
  const canRefine = !disabled && !!text.trim()
  return <section className={styles.panel} aria-labelledby={titleId} aria-busy={!!submitting}>
    <div className={styles.heading}>
      <Lightbulb size={14} aria-hidden="true" />
      <h2 id={titleId}>{t('codingAgent.planDecision')}</h2>
      <Button type="text" className={styles.dismiss} icon={<X size={14} aria-hidden="true" />}
        aria-label={t('codingAgent.close')} disabled={disabled} onClick={dismiss} />
    </div>
    <div className={styles.actions}>
      <button type="button" className={rowStyles.row + ' ' + styles.implement} disabled={disabled || !canImplement} onClick={implement}>
        <span>Yes, implement this plan</span>
        {submitting === 'implement' ? <LoaderCircle size={14} className={styles.spinner} aria-hidden="true" /> : <ArrowRight size={14} className={styles.arrow} aria-hidden="true" />}
      </button>
      <form className={styles.feedback} onSubmit={event => { event.preventDefault(); if (canRefine) refine() }}>
        <label className={rowStyles.row + ' ' + rowStyles.field}>
          <Pencil size={15} aria-hidden="true" />
          <Input.TextArea variant="borderless" className={rowStyles.input} aria-label={t('codingAgent.refinePlan')}
            placeholder={t('codingAgent.refinePlanPlaceholder')} value={text} readOnly={disabled}
            autoSize={{ minRows: 1 }} maxLength={128 * 1024} onChange={event => onTextChange(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
              event.preventDefault()
              if (canRefine && !event.ctrlKey && !event.repeat) refine()
            }} />
        </label>
        <Button type="text" htmlType="submit" className={styles.send} icon={<ArrowUp size={15} aria-hidden="true" />}
          aria-label={t('codingAgent.send')} disabled={!canRefine} loading={submitting === 'refine'} />
      </form>
    </div>
  </section>
}
