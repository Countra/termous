import { useId, useRef, useState } from 'react'
import { Alert, Input, Modal, type GetRef } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentGoal, CodingAgentGoalUpdate } from '#common/coding-agent'
import { modalSurfaceStyles } from '#shared/ui'
import { CodingAgentFeedbackNotice } from './primitives/CodingAgentFeedbackNotice'
import styles from './CodingAgentGoalEditor.module.scss'

const maxObjectiveLength = 4000

export function CodingAgentGoalEditor({ goal, disabled, save, close }: {
  goal?: CodingAgentGoal | null; disabled: boolean
  save: (update: CodingAgentGoalUpdate) => Promise<void>; close: () => void
}) {
  const { t } = useTranslation()
  const countId = useId()
  const input = useRef<GetRef<typeof Input.TextArea>>(null)
  const pending = useRef(false)
  const [objective, setObjective] = useState(goal?.objective ?? '')
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const identity = JSON.stringify(goal ? [goal.created_at, goal.objective] : null)
  const [originalIdentity] = useState(identity)
  const stale = identity !== originalIdentity
  const value = objective.trim()
  const changed = !!goal && value !== goal.objective
  const characterCount = [...value].length
  const overLimit = characterCount > maxObjectiveLength
  const valid = characterCount > 0 && !overLimit
  const canSave = !disabled && !stale && changed && valid

  async function submit() {
    if (pending.current || !canSave) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      await save({ objective: value })
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <Modal open centered width={480} rootClassName={modalSurfaceStyles.root}
    title={t('codingAgent.goalEdit')} afterOpenChange={open => { if (open) input.current?.focus() }}
    onCancel={() => { if (!pending.current) close() }} cancelText={t('codingAgent.cancel')}
    onOk={() => void submit()} confirmLoading={saving} okText={t('codingAgent.save')}
    okButtonProps={{ disabled: !canSave }} cancelButtonProps={{ disabled: saving }}
    closable={!saving} keyboard={!saving} mask={{ closable: false }}
    footer={(_, { CancelBtn, OkBtn }) => <div className={styles.footer}>
      <span id={countId} className={styles.count} data-over-limit={overLimit || undefined}>{characterCount} / {maxObjectiveLength}</span>
      <div className={styles.actions}><CancelBtn /><OkBtn /></div>
    </div>}>
    <div className={styles.editor}>
      {error && !stale && <CodingAgentFeedbackNotice feedback={{ operation: 'goal-set', message: error }} dismiss={() => setError('')} />}
      {stale && <Alert type="warning" title={t('codingAgent.goalChanged')} />}
      <Input.TextArea ref={input} aria-label={t('codingAgent.goalObjective')}
        aria-describedby={countId} aria-invalid={overLimit} classNames={{ textarea: styles.input }}
        autoSize={{ minRows: 4, maxRows: 9 }} value={objective} onChange={e => setObjective(e.target.value)}
        disabled={saving || stale} maxLength={maxObjectiveLength * 2} />
    </div>
  </Modal>
}
