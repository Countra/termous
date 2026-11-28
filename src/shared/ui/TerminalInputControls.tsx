import { Button, type ButtonProps } from 'antd'
import type { LucideIcon } from 'lucide-react'
import styles from './TerminalInputControls.module.scss'

interface TerminalInputStatusProps {
  icon: LucideIcon
  label: string
  description?: string
  title?: string
  tone?: 'active' | 'attention'
}

export function TerminalInputStatus({ icon: Icon, label, description, title, tone }: TerminalInputStatusProps) {
  return (
    <div className={styles.status} data-tone={tone} role="status" title={title}>
      <span className={styles.icon} aria-hidden="true"><Icon size={15} /></span>
      <div className={styles.copy}>
        <strong>{label}</strong>
        {description && <span>{description}</span>}
      </div>
    </div>
  )
}

interface TerminalInputControlButtonProps extends Pick<ButtonProps, 'children' | 'disabled' | 'icon' | 'loading' | 'onClick'> {
  emphasized?: boolean
}

export function TerminalInputControlButton({ emphasized, ...props }: TerminalInputControlButtonProps) {
  return <Button {...props} htmlType="button" size="small" className={styles.action} data-emphasized={emphasized || undefined} />
}
