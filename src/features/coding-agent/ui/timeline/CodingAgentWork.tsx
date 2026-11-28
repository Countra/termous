import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DisclosureIcon } from '#shared/ui'
import styles from './CodingAgentActivity.module.scss'

function isReading(node: HTMLElement) {
  if (node.contains(document.activeElement)) return true
  const selection = document.getSelection()
  if (!selection || selection.isCollapsed) return false
  for (let i = 0; i < selection.rangeCount; i++) {
    if (selection.getRangeAt(i).intersectsNode(node)) return true
  }
  return false
}

export function CodingAgentWork({ completed, expanded, onExpand, anchor, label, children }: {
  completed: boolean; expanded?: boolean; onExpand: (value: boolean) => void
  anchor: string; label: string; children: ReactNode
}) {
  const body = useRef<HTMLDivElement>(null), id = useId()
  const [automatic, setAutomatic] = useState(!completed)
  const [manual, setManual] = useState<boolean>()
  const preference = manual ?? expanded
  useLayoutEffect(() => {
    if (!completed) { setAutomatic(true); return }
    if (preference !== undefined || !body.current) return
    const node = body.current
    let frame = 0
    const cleanup = () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', update)
      document.removeEventListener('focusout', afterFocus)
    }
    function update() {
      const reading = isReading(node)
      setAutomatic(reading)
      if (!reading) cleanup()
      return reading
    }
    function afterFocus() { cancelAnimationFrame(frame); frame = requestAnimationFrame(update) }
    // 仅在用户正在阅读即将收起的内容时，等待焦点和选区释放。
    if (!update()) return
    document.addEventListener('selectionchange', update)
    document.addEventListener('focusout', afterFocus)
    return cleanup
  }, [completed, preference])
  const open = !completed || (preference ?? automatic)
  return <div className={styles.work} data-history-row={completed ? anchor : undefined}>
    {completed && <button type="button" className={styles.row} aria-controls={id} aria-expanded={open} onClick={() => { setManual(!open); onExpand(!open) }}>
      <span>{label}</span><DisclosureIcon className={styles.arrow} expanded={open} />
    </button>}
    <div ref={body} id={id} hidden={!open}>{open && children}</div>
  </div>
}
