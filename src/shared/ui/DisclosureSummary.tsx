import type { ComponentPropsWithoutRef } from 'react'
import { DisclosureIcon } from './ExpansionIcons'
import styles from './ExpansionIcons.module.scss'

export function DisclosureSummary({ className, children, ...props }: ComponentPropsWithoutRef<'summary'>) {
  return <summary {...props} className={[styles.summary, className].filter(Boolean).join(' ')}>
    <DisclosureIcon />{children}
  </summary>
}
