import { Button } from 'antd'
import { ArrowUpRight, Check, CircleAlert, Clock3, Send } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { InboxOperation, InboxProject } from '#common/coding-workbench'
import styles from './CodingWorkbenchInbox.module.scss'

const failureStates = new Set(['failed', 'expired', 'uncertain'])

export function InboxDeliveries({ operations, receipts, deviceName, onOpen, cancelling, onCancel }: {
  operations: InboxOperation[]
  receipts: ReadonlyMap<string, InboxProject | null>
  deviceName: (host: string) => string
  onOpen: (owner: InboxProject, session: string) => void
  cancelling?: InboxOperation
  onCancel: (operation: InboxOperation) => Promise<void>
}) {
  const { t } = useTranslation()
  const cancelLabel = t('codingAgent.workbench.cancelTask')

  return <ul className={styles.deliveries}>{operations.map(operation => {
    const key = JSON.stringify([operation.host, operation.operation_id])
    const owner = operation.session ? receipts.get(JSON.stringify([operation.host, operation.session])) : undefined
    const session = owner?.sessions?.find(session => session.id === operation.session)
    const label = t(operation.kind === 'decision' ? 'codingAgent.workbench.decisionDelivery' : 'codingAgent.workbench.taskDelivery')
    const Icon = operation.state === 'completed' ? Check : failureStates.has(operation.state) ? CircleAlert : Clock3
    const status = t(`codingAgent.workbench.deliveryStates.${operation.state}`, { defaultValue: operation.state })
    const canCancel = operation.kind === 'task' && operation.state === 'waiting'
    const cancellingRow = cancelling?.operation_id === operation.operation_id && cancelling.host === operation.host
    return <li key={key} className={styles.delivery}>
      <span className={styles['record-icon']}><Send size={16} aria-hidden="true" /></span>
      <div className={styles['delivery-info']}>
        <strong>{session?.title || label}</strong>
        <span title={operation.operation_id}>{deviceName(operation.host)}{owner ? ' · ' + owner.name : ''}</span>
        {operation.code && <span className={styles['delivery-code']}>{operation.code}</span>}
      </div>
      <span className={styles['delivery-state']} data-state={operation.state}><Icon size={14} aria-hidden="true" />{status}</span>
      {(canCancel || owner && operation.session) && <div className={styles['delivery-actions']}>
        {owner && operation.session && <Button type="text" size="small" icon={<ArrowUpRight size={15} aria-hidden="true" />}
          onClick={() => onOpen(owner, operation.session!)}>{t('codingAgent.workbench.openSession')}</Button>}
        {canCancel && <Button type="text" size="small" aria-label={cancelLabel} aria-busy={cancellingRow || undefined}
          disabled={!!cancelling && !cancellingRow} loading={cancellingRow}
          onClick={() => void onCancel(operation)}>{cancelLabel}</Button>}
      </div>}
    </li>
  })}</ul>
}
