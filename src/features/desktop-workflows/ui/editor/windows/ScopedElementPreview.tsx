import { Alert, Button } from 'antd'
import { AppWindow, ListTree, ScanLine } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ElementSelector, HostDesktopTarget } from '#common/contracts'
import type { Step, WorkflowElementGateway } from '#entities/desktop-workflow'
import { elementStepRequiresText, isElementStep } from '../../../model/elements/steps'
import { selectorForControl } from '../../../model/elements/controlTree'
import { useElementPreview } from '../../../model/elements/useElementPreview'
import { workflowError } from '../../../model/messages'
import { ElementControlDetails } from '../../analysis/elements/ElementControlDetails'
import { ElementControlTree } from '../../analysis/elements/ElementControlTree'
import { ElementPreviewCanvas } from '../../analysis/elements/ElementPreviewCanvas'
import { WindowDialog } from './WindowDialog'
import styles from './ScopedElementPreview.module.scss'

type Selection = { revision: number; index?: number; step?: string }

export function ScopedElementPreview({ gateway, target, step, refresh, onApply, renderScreenshot }: {
  gateway: WorkflowElementGateway; target: HostDesktopTarget; step?: Step; refresh?: number
  onApply?: (selector: ElementSelector, enable?: boolean) => void | Promise<void>
  renderScreenshot?: (headerActions: ReactNode) => ReactNode
}) {
  const { t } = useTranslation()
  // 由父组件用窗口身份作为 key。标题变化仅更新显示，不重建同一窗口的预览。
  const initialTarget = useRef(target).current
  const autoAnalyze = !!step && isElementStep(step.kind)
  const preview = useElementPreview(gateway, initialTarget, { autoAnalyze, refresh })
  const [modal, setModal] = useState(false)
  const modalSession = useRef<symbol>(undefined)
  const detailsButton = useRef<HTMLButtonElement>(null)
  const [selection, setSelection] = useState<Selection>()
  const { result, analyzing, operating, reload, perform, clearOperationError } = preview
  const busy = analyzing || operating
  const selected = selection && selection.revision === result?.revision && selection.step === step?.id
    ? selection.index : selectedFromStep(result?.inspection.nodes, step)
  const node = selected === undefined ? undefined : result?.inspection.nodes[selected]
  const selector = selectorForControl(node, result?.inspection.preview_only)
  const textOnly = !!step && elementStepRequiresText(step)
  const canApply = !!onApply && !!selector && (!textOnly || selector.role === 'textfield')
  const treeReveal = useMemo(() => !result || selected === undefined ? undefined : { index: selected, source: 'image' as const },
    [result, selected])
  const closeDetails = () => {
    modalSession.current = undefined
    setModal(false)
  }
  const select = (index?: number) => {
    if (!result || busy) return
    setSelection({ revision: result.revision, index, step: step?.id })
    clearOperationError()
  }
  const apply = (index: number | undefined, enable: boolean, fromDetails: boolean) => {
    if (!onApply || !result || index === undefined || busy) return
    const candidate = selectorForControl(result.inspection.nodes[index], result.inspection.preview_only)
    if (!candidate || textOnly && candidate.role !== 'textfield') return
    const dialog = modalSession.current
    void perform(async (id, signal) => {
      await gateway.resolve(id, candidate, signal)
      signal.throwIfAborted()
      if (fromDetails && modalSession.current !== dialog) return
      await onApply(candidate, enable)
      if (fromDetails) closeDetails()
    })
  }
  const canvas = {
    snapshot: result?.snapshot, inspection: result?.inspection, selected, busy, analyzing, onReload: reload, onSelect: select,
    initialAnalysisLabel: t(preview.analysisError ? 'app.retry' : 'desktopWorkflow.windows.analyzeControls'),
  }
  const error = preview.analysisError ?? preview.operationError
  const title = target.host.title || t('desktopWorkflow.elements.untitledWindow')
  const selectedName = node ? node.name || t('desktopWorkflow.elements.unnamed') : t('desktopWorkflow.elements.selectControl')
  const selectionHint = node && (selector && textOnly && selector.role !== 'textfield'
    ? t('desktopWorkflow.windows.textControlRequired') : !selector && t('desktopWorkflow.windows.controlUnavailable'))
  const activate = onApply && step ? { key: step.id, onActivate: (index: number) => apply(index, true, false) } : undefined
  const errorNotice = error && <Alert showIcon type="error" title={workflowError(error, t)} />
  const needsAnalysis = !!renderScreenshot && !result && !analyzing
  const details = <Button ref={detailsButton} size="small" type={renderScreenshot ? 'default' : 'text'}
    icon={needsAnalysis ? <ScanLine size={15} /> : <ListTree size={15} />} aria-haspopup="dialog" aria-expanded={modal}
    onClick={() => {
      modalSession.current = Symbol()
      setModal(true)
      if (needsAnalysis && !busy) reload()
    }}>
    {t(!renderScreenshot ? 'desktopWorkflow.windows.details' : needsAnalysis
      ? 'desktopWorkflow.windows.analyzeControls' : 'desktopWorkflow.windows.viewControls')}
  </Button>
  return <>
    {renderScreenshot ? renderScreenshot(details) : <section className={styles.editor} aria-label={t('desktopWorkflow.elements.preview')}>
      <div className={styles.identity}><AppWindow size={15} aria-hidden /><strong title={title}>{title}</strong></div>
      {!modal && errorNotice}
      <ElementPreviewCanvas {...canvas} activation={activate} headerActions={(autoAnalyze || result || analyzing) && details} />
      {onApply && <div className={styles.selection}>
        <span title={selectionHint || selectedName}>{selectionHint || selectedName}</span>
        <Button size="small" type="primary" disabled={busy || !canApply} loading={!modal && operating}
          onClick={() => apply(selected, false, false)}>
          {t('desktopWorkflow.windows.useControl')}
        </Button>
      </div>}
    </section>}
    <WindowDialog open={modal} heading={t('desktopWorkflow.windows.controlDetails')} context={title} icon={ListTree} width={1180}
      onCancel={closeDetails} focusable={{ focusTriggerAfterClose: false }}
      afterClose={() => { if (!detailsButton.current?.closest('[inert]')) detailsButton.current?.focus() }}
      onOk={() => apply(selected, false, true)} okText={t('desktopWorkflow.windows.useControl')}
      okButtonProps={{ disabled: busy || !canApply }}
      footer={(_, { CancelBtn, OkBtn }) => <div className={styles['detail-footer']}>
        {selectionHint && <span>{selectionHint}</span>}
        <div>{onApply ? <><CancelBtn /><OkBtn /></> : <Button onClick={closeDetails}>{t('desktopWorkflow.exchange.close')}</Button>}</div>
      </div>}>
      {errorNotice && <div className={styles.notice}>{errorNotice}</div>}
      <div className={styles.workspace}>
        <aside className={styles.tree}>
          {result ? <ElementControlTree inspection={result.inspection} selected={selected} reveal={treeReveal} onSelect={select} busy={busy} />
            : <div className={styles['tree-empty']} role="status">{t(analyzing ? 'desktopWorkflow.elements.analyzing' : 'desktopWorkflow.elements.noControls')}</div>}
        </aside>
        <div className={styles.preview}><ElementPreviewCanvas {...canvas}
          activation={activate && { ...activate, onActivate: index => apply(index, true, true) }} /></div>
        <div className={styles.details}><ElementControlDetails key={`${result?.revision}:${selected}`}
          node={node} gateway={gateway} busy={busy} previewOnly={result?.inspection.preview_only} perform={perform} /></div>
      </div>
    </WindowDialog>
  </>
}

function selectedFromStep(nodes: { role: string; name: string; native_id?: string }[] | undefined, step?: Step) {
  const assigned = step?.element?.selector
  if (!assigned || !nodes?.length) return undefined
  const candidates = nodes.flatMap((node, index) => node.role === assigned.role &&
    (assigned.native_id ? node.native_id === assigned.native_id && (!assigned.name || node.name === assigned.name) : node.name === assigned.name)
    ? [index] : [])
  return candidates.length === 1 ? candidates[0] : undefined
}
