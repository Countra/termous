import styles from './ExpansionIcons.module.scss'

interface ExpansionIconProps {
  size?: number
  className?: string
}

interface DisclosureIconProps extends ExpansionIconProps {
  expanded?: boolean
  direction?: 'right' | 'down' | 'up'
}

/** 未传展开状态时由所属原生 details 驱动，避免为装饰图标另建状态。 */
export function DisclosureIcon({ expanded, direction = 'right', size = 14, className }: DisclosureIconProps) {
  return <svg className={[styles.disclosure, className].filter(Boolean).join(' ')} data-expanded={expanded} data-direction={direction}
    width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path className={styles.chevron} d="m7.5 5.5 4.5 4.5-4.5 4.5" />
  </svg>
}

interface PanelToggleIconProps extends ExpansionIconProps {
  side: 'left' | 'right'
  expanded: boolean
}

export function PanelToggleIcon({ side, expanded, size = 18, className }: PanelToggleIconProps) {
  return <svg className={[styles.panel, className].filter(Boolean).join(' ')} data-expanded={expanded}
    width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <g transform={side === 'right' ? 'translate(24 0) scale(-1 1)' : undefined}>
      <rect x="3.25" y="4.25" width="17.5" height="15.5" rx="3.25" />
      <path className={styles['panel-divider']} d="M10.25 7.5v9" />
      <path className={styles['panel-lines']} d="M5.75 9h2M5.75 13h2" strokeWidth="1.4" />
    </g>
  </svg>
}
