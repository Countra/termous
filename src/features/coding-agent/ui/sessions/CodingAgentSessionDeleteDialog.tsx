import { useRef, useState } from 'react'
import { Button, Modal } from 'antd'
import { CircleAlert, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentOperation } from '#common/coding-agent'
import { modalSurfaceStyles } from '#shared/ui'
import { codingAgentFeedback, isCodingAgentSessionMissing } from '../../model/feedback'
import { CodingAgentPendingOperation } from '../../model/operation'
import styles from './CodingAgentSessionDialogs.module.scss'

export function CodingAgentSessionDeleteDialog({ title, blocked, receipt, targetMissing, remove, check, close }: {
  title: string
  blocked?: string
  receipt?: CodingAgentOperation
  targetMissing: boolean
  remove: () => Promise<unknown>
  check: (receipt: CodingAgentOperation) => Promise<CodingAgentOperation | undefined>
  close: () => void
}) {
  const { t } = useTranslation()
  const cancelButton = useRef<HTMLButtonElement>(null)
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = receipt?.state === 'submitted' || receipt?.state === 'uncertain'

  async function submit() {
    if (inFlight.current || (!pending && blocked)) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      if (pending) {
        const result = await check(receipt)
        if (result?.state === 'completed') close()
        if (result?.state === 'failed') setError(result.error || t('codingAgent.diagnostic.operations.delete'))
      } else {
        await remove()
        close()
      }
    } catch (cause) {
      if (pending) {
        setError(t('codingAgent.diagnostic.checkFailed'))
      } else if (!(cause instanceof CodingAgentPendingOperation)) {
        const feedback = codingAgentFeedback(cause, 'delete')
        const reason = feedback.diagnostic?.reason ?? (feedback.code === 'CODING_AGENT_SESSION_IN_USE' ? 'session_in_use'
          : isCodingAgentSessionMissing(cause) ? 'session_not_found'
            : feedback.code === 'coding_workbench_unsupported' ? 'unsupported'
              : feedback.code?.replace(/^coding_/, ''))
        const fallback = feedback.message || t('codingAgent.diagnostic.operations.delete')
        setError(reason ? t(`codingAgent.diagnostic.reasons.${reason}`, { defaultValue: fallback }) : fallback)
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return <Modal open centered width={448} zIndex={3600} title={t('codingAgent.deleteSessionDialog.title')}
    rootClassName={modalSurfaceStyles.root} closable={!busy} keyboard={!busy} mask={{ closable: !busy }}
    onCancel={() => { if (!inFlight.current) close() }}
    afterOpenChange={open => { if (open) cancelButton.current?.focus() }}
    footer={<>
      <Button ref={cancelButton} disabled={busy} onClick={() => { if (!inFlight.current) close() }}>{t(pending ? 'app.close' : 'codingAgent.cancel')}</Button>
      <Button type="primary" danger={!pending} loading={busy} disabled={!pending && !!blocked}
        onClick={() => void submit()}>{t(pending ? 'codingAgent.checkOperation' : 'codingAgent.deleteSessionDialog.confirm')}</Button>
    </>}>
    <div className={styles.deletion} aria-busy={busy || undefined}>
      <div className={styles['deletion-target']}>
        <span className={styles['deletion-icon']}><Trash2 size={18} aria-hidden="true" /></span>
        <strong title={title}>{title}</strong>
      </div>
      <p>{t(pending ? (targetMissing ? 'codingAgent.deleteSessionDialog.targetMissing' : 'codingAgent.deleteSessionDialog.pending') : 'codingAgent.deleteSessionDialog.description')}</p>
      {!busy && (error || (!pending && blocked)) && <div className={styles['deletion-feedback']} role={error ? 'alert' : 'status'}>
        <CircleAlert size={15} aria-hidden="true" />
        <span>{error || blocked}</span>
      </div>}
    </div>
  </Modal>
}
