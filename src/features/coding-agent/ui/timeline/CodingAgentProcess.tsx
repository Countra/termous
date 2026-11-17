import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, FileCode2, LoaderCircle, Terminal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentItem } from '#common/coding-agent'
import { CodingAgentMessage, MessageImage, type CodingAgentMessageContext } from './CodingAgentMessage'
import { CodingAgentFileChanges } from './CodingAgentFileChanges'
import styles from './CodingAgentTimeline.module.scss'

export function CodingAgentProcess({ items, collapsible, active, filesOutside = false, expanded, onExpand, ...context }: CodingAgentMessageContext & { items: CodingAgentItem[]; collapsible: boolean; active: boolean; filesOutside?: boolean; expanded?: boolean; onExpand?: (expanded: boolean) => void }) {
  const { t } = useTranslation(), id = useId(), root = useRef<HTMLDivElement>(null)
  const [manual, setManual] = useState(expanded), [automatic, setAutomatic] = useState(!collapsible)
  useEffect(() => {
    if (!collapsible || manual !== undefined) { setAutomatic(!collapsible); return }
    let frame = 0
    const cleanup = () => { cancelAnimationFrame(frame); document.removeEventListener('selectionchange', update); document.removeEventListener('focusout', afterFocus) }
    const update = () => {
      const node = root.current, selection = document.getSelection()
      // 选区起止点可能都在区域外，仍需保护被整个跨越的过程正文。
      const selected = !!node && !!selection && !selection.isCollapsed && Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index)).some(range => range.intersectsNode(node))
      const protectedContent = node?.contains(document.activeElement) || selected
      setAutomatic(!!protectedContent)
      if (!protectedContent) cleanup()
      return !!protectedContent
    }
    const afterFocus = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update) }
    // 只在自动收起被选区或焦点推迟时监听文档，避免历史过程各自常驻全局监听。
    if (!update()) return
    document.addEventListener('selectionchange', update)
    document.addEventListener('focusout', afterFocus)
    return cleanup
  }, [collapsible, manual])
  const open = active || (manual ?? automatic)
  return <section className={styles.process}>
    <button type="button" className={styles['process-toggle']} aria-expanded={open} aria-controls={id} aria-disabled={active} onClick={() => { if (!active) { setManual(!open); onExpand?.(!open) } }}>
      {active ? <LoaderCircle className={styles.spinner} size={14} /> : <ChevronDown className={styles.chevron} data-open={open} size={14} />}<span>{t(active ? 'codingAgent.working' : 'codingAgent.worked')}</span>
    </button>
    <div ref={root} id={id} hidden={!open} className={styles['process-body']}>
      {items.map(item => item.kind === 'agentMessage' ? <CodingAgentMessage key={item.id} item={item} {...context} /> : <details key={item.id} className={styles.step} open={item.status === 'inProgress'}>
        <summary>{item.kind === 'commandExecution' ? <Terminal size={14} /> : <FileCode2 size={14} />}<span>{t(`codingAgent.${item.title || item.kind}`, { defaultValue: item.title || item.kind })}</span><small>{t(`codingAgent.${item.status}`, { defaultValue: item.status ?? '' })}</small><ChevronDown size={12} className={styles['step-chevron']} aria-hidden="true" /></summary>
        {item.text && <pre>{item.text}</pre>}
        {!filesOutside && !!item.files?.length && <CodingAgentFileChanges files={item.files} truncated={item.truncated} />}
        {item.images?.map(index => <MessageImage key={index} item={item} index={index} {...context} />)}
        {item.truncated && (!item.files?.length || filesOutside) && <small className={styles.notice}>{t('codingAgent.trimmed')}</small>}
      </details>)}
    </div>
  </section>
}
