import { Button, Input } from 'antd'
import { PanelRight, TextCursorInput } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ElementSelector } from '#common/contracts'
import type { ElementNode, ElementOperation, WorkflowElementGateway } from '#entities/desktop-workflow'
import type { ElementOperationRunner } from '../../../model/elements/useElementPreview'
import { wasRequestRejected } from '../../../model/messages'
import styles from './WorkflowElements.module.scss'

export function ElementControlDetails({ node, gateway, busy, textOnly, previewOnly, pending, onApply, onOperation, perform }: {
  node?: ElementNode
  gateway: Pick<WorkflowElementGateway, 'read' | 'resolve' | 'write'>
  busy: boolean
  textOnly?: boolean
  previewOnly?: boolean
  pending?: boolean
  onApply?: (selector: ElementSelector) => Promise<void>
  onOperation: (operation: ElementOperation) => void
  perform: ElementOperationRunner
}) {
  const { t } = useTranslation()
  const [value, setValue] = useState<string | null>()
  const [input, setInput] = useState<string>()
  const [editing, setEditing] = useState(false)
  const selector = !previewOnly && node?.role && (node.name || node.native_id)
    ? { role: node.role, name: node.name, ...(node.native_id ? { native_id: node.native_id } : {}) }
    : undefined
  const writable = selector?.role === 'textfield'
  const read = () => perform(async (id, signal) => {
    if (!selector) return
    const result = await gateway.read(id, selector, signal)
    signal.throwIfAborted()
    setValue(result.value)
  })
  const write = () => perform(async (id, signal) => {
    if (!selector || !writable || input === undefined || pending) return
    const client_request_id = crypto.randomUUID()
    setValue(undefined)
    onOperation({ client_request_id, pending: true })
    try {
      const result = await gateway.write(id, { selector, value: input, client_request_id })
      signal.throwIfAborted()
      onOperation(result)
      if (result.delivery === 'confirmed') setValue(input)
    } catch (reason) {
      if (!signal.aborted && wasRequestRejected(reason)) onOperation({ client_request_id, delivery: 'not_dispatched' })
      throw reason
    }
  })
  const apply = () => perform(async (id, signal) => {
    if (!selector || !onApply || textOnly && !writable) return
    await gateway.resolve(id, selector, signal)
    signal.throwIfAborted()
    await onApply(selector)
  })

  let body: ReactNode = <p className={styles['detail-empty']}>{t('desktopWorkflow.elements.selectControl')}</p>
  if (node) {
    body = <div className={styles.fields}>
      <strong className={styles['control-name']}>{node.name || t('desktopWorkflow.elements.unnamed')}</strong>
      <div className={styles.metadata}>
        <span>{node.role}</span>
        {node.native_id && <span>{t('desktopWorkflow.elements.automationID')} <code>{node.native_id}</code></span>}
        {node.states?.map(state => <span key={state}>{state}</span>)}
      </div>
      {previewOnly ? <p className={styles['detail-empty']}>{t('desktopWorkflow.elements.previewOnly')}</p> : <div className={styles.actions}>
        <Button size="small" disabled={!selector || busy} onClick={() => void read()}>{t('desktopWorkflow.elements.readValue')}</Button>
        {writable && <Button size="small" type="text" icon={<TextCursorInput size={14} />} disabled={busy || pending}
          aria-expanded={editing} onClick={() => setEditing(!editing)}>{t('desktopWorkflow.elements.testWrite')}</Button>}
        {onApply && <Button type="primary" size="small" disabled={!selector || busy || textOnly && !writable}
          onClick={() => void apply()}>{t('desktopWorkflow.elements.apply')}</Button>}
      </div>}
      {value !== undefined && <pre className={styles.value}>{value === null ? t('desktopWorkflow.elements.noValue') : value === '' ? t('desktopWorkflow.elements.emptyValue') : value}</pre>}
      {writable && editing && <div className={styles['set-value']}>
        <label>{t('desktopWorkflow.elements.testInput')}<Input.TextArea rows={2} value={input ?? ''} disabled={busy || pending}
          onChange={event => setInput(event.target.value)} /></label>
        <Button size="small" disabled={busy || pending || input === undefined} onClick={() => void write()}>
          {t('desktopWorkflow.elements.submitValue')}
        </Button>
      </div>}
    </div>
  }
  return <section className={styles.details} aria-label={t('desktopWorkflow.elements.details')}>
    <header className={styles.heading}><PanelRight size={15} aria-hidden /><strong>{t('desktopWorkflow.elements.details')}</strong></header>
    {body}
  </section>
}
