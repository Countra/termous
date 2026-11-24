import { useId, useState, type ReactNode } from 'react'
import { DisclosureIcon } from '#shared/ui'
import styles from './CodingAgentActivity.module.scss'

export function CodingAgentDisclosure({ label, anchor, className, detailClass, expanded = false, onExpand, children }: {
  label: ReactNode; anchor?: string; className?: string; detailClass?: string
  expanded?: boolean; onExpand?: (open: boolean) => void; children: ReactNode
}) {
  const id = useId(), [open, setOpen] = useState(expanded)
  function toggle() { setOpen(!open); onExpand?.(!open) }
  return <div className={className} data-history-row={anchor}>
    <button type="button" className={styles.row} aria-controls={id} aria-expanded={open} onClick={toggle}>
      {label}<DisclosureIcon className={styles.arrow} expanded={open} />
    </button>
    <div id={id} className={detailClass} hidden={!open}>{open && children}</div>
  </div>
}
