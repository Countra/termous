import { Alert, Button } from 'antd'
import { ListTree } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ElementSelector, HostDesktopTarget } from '#common/contracts'
import type { ElementOperation, WorkflowElementGateway } from '#entities/desktop-workflow'
import { useElementPreview } from '../../../model/elements/useElementPreview'
import { workflowFailure } from '../../../model/failure'
import { workflowError } from '../../../model/messages'
import { ElementControlDetails } from './ElementControlDetails'
import { ElementControlTree } from './ElementControlTree'
import { ElementPreviewCanvas } from './ElementPreviewCanvas'
import styles from './WorkflowElements.module.scss'

type Selection = { revision: number; index: number; source?: 'image' | 'search' }

export function ElementPreviewSession({ gateway, target, textOnly, onApply }: {
  gateway: WorkflowElementGateway; target: HostDesktopTarget; textOnly?: boolean
  onApply?: (selector: ElementSelector) => Promise<void>
}) {
  const { t } = useTranslation()
  const { result, analysisError, operationError, clearOperationError, analyzing, operating, reload, perform } = useElementPreview(gateway, target)
  const [selection, setSelection] = useState<Selection>()
  const [write, setWrite] = useState<{ previewID: string; operation: ElementOperation }>()
  const active = selection && selection.revision === result?.revision ? selection : undefined
  const operation = result && write?.operation.pending && write.previewID !== result.previewID
    ? { ...write.operation, pending: false, delivery: 'uncertain' as const }
    : write?.operation
  const busy = analyzing || operating
  const select = (index: number | undefined, source?: Selection['source']) => {
    if (!result || busy) return
    setSelection(index === undefined ? undefined : { revision: result.revision, index, source })
    clearOperationError()
  }
  const checkReceipt = () => perform(async (id, signal) => {
    if (!operation?.pending || write?.previewID !== id) return
    let receipt: ElementOperation
    try {
      receipt = await gateway.receipt(id, operation.client_request_id, signal)
    } catch (reason) {
      const { code } = workflowFailure(reason)
      if (code !== 'desktop_not_found' && code !== 'desktop_workflow_not_found') throw reason
      // 原记录缺失无法证明未派发，保留输入结果待核对的状态。
      receipt = { client_request_id: operation.client_request_id, delivery: 'uncertain' }
    }
    signal.throwIfAborted()
    setWrite({ previewID: id, operation: receipt })
  })

  const error = analysisError ?? operationError
  const receiptReason = operation?.delivery === 'not_dispatched' && operation.reason
    ? t(`desktopWorkflow.errors.${operation.reason}`, { defaultValue: '' }) : ''
  return <>
    {error && <Alert className={styles.error} showIcon type="error" title={workflowError(error, t)} />}
    <div className={styles.workspace}>
      <aside className={styles.inspector}>
        {result ? <ElementControlTree key={result.revision} inspection={result.inspection} busy={busy}
          selected={active?.index} onSelect={select} reveal={active?.source ? active : undefined} />
          : <header className={styles.heading}><ListTree size={16} aria-hidden /><strong>{t('desktopWorkflow.elements.tree')}</strong></header>}
      </aside>
      <div className={styles.preview}>
        <ElementPreviewCanvas snapshot={result?.snapshot} inspection={result?.inspection} selected={active?.index}
          busy={busy} analyzing={analyzing} onReload={reload} onSelect={index => select(index, 'image')} />
      </div>
      {(result || operation) && <div className={styles['inspector-details']}>
        {result && <ElementControlDetails key={`${result.revision}:${active?.index}`} node={active && result.inspection.nodes[active.index]}
          gateway={gateway} busy={busy} textOnly={textOnly} previewOnly={result.inspection.preview_only} pending={operation?.pending} onApply={onApply}
          onOperation={receipt => setWrite({ previewID: result.previewID, operation: receipt })} perform={perform} />}
        {operation && <div className={styles.receipt} role="status">
          <span>{t(`desktopWorkflow.elements.delivery.${operation.pending ? 'pending' : operation.delivery ?? 'uncertain'}`)}</span>
          {receiptReason && <span>{receiptReason}</span>}
          {operation.pending && <Button size="small" disabled={busy} onClick={() => void checkReceipt()}>{t('desktopWorkflow.elements.checkReceipt')}</Button>}
        </div>}
      </div>}
    </div>
  </>
}
