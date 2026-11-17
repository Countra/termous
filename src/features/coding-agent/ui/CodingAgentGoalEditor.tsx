import { useState } from 'react'
import { Alert, Input, Modal } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentGoal, CodingAgentGoalUpdate } from '#common/coding-agent'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './CodingAgentModes.module.scss'

export function CodingAgentGoalEditor({ goal, disabled, save, close }: {
  goal?: CodingAgentGoal | null; disabled: boolean
  save: (update: CodingAgentGoalUpdate) => Promise<void>; close: () => void
}) {
  const { t } = useTranslation()
  const [objective, setObjective] = useState(goal?.objective ?? '')
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const identity = JSON.stringify(goal ? [goal.created_at, goal.objective] : null)
  const [originalIdentity] = useState(identity)
  const stale = identity !== originalIdentity
  const valid = !!goal && !!objective.trim() && [...objective.trim()].length <= 4000
  async function submit() {
    if (saving || disabled || stale || !valid) return
    setSaving(true); setError('')
    try {
      if (objective.trim() !== goal?.objective) await save({ objective: objective.trim() })
      close()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setSaving(false) }
  }
  return <Modal open rootClassName={modalSurfaceStyles.root} title={t('codingAgent.goalEdit')} onCancel={close} cancelText={t('codingAgent.cancel')} onOk={() => void submit()} confirmLoading={saving} okText={t('codingAgent.save')} okButtonProps={{ disabled: disabled || stale || !valid }} cancelButtonProps={{ disabled: saving }} closable={!saving} mask={{ closable: !saving }}>
    <div className={styles.editor}>
      {error && <Alert type="error" title={error} />}
      {stale && <Alert type="warning" title={t('codingAgent.goalChanged')} />}
      <label>{t('codingAgent.goalObjective')}<Input.TextArea autoFocus autoSize={{ minRows: 3, maxRows: 8 }} value={objective} onChange={(e) => setObjective(e.target.value)} disabled={saving} maxLength={8000} /></label>
      <small>{t('codingAgent.goalObjectiveHint')}</small>
      <small>{t('codingAgent.goalEditHint')}</small>
      <p>{t('codingAgent.goalNativeHint')}</p>
    </div>
  </Modal>
}
