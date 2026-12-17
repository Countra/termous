import { Button, Tooltip, type ButtonProps } from 'antd'
import { Plus } from 'lucide-react'
import { forwardRef } from 'react'
import uiStyles from './Primitives.module.scss'
import styles from './SessionTabs.module.scss'

interface SessionToolbarButtonProps extends Omit<ButtonProps, 'children' | 'title' | 'type'> {
  label: string
  active?: boolean
  busy?: boolean
}

export const SessionToolbarButton = forwardRef<HTMLButtonElement, SessionToolbarButtonProps>(
  ({
    label,
    active = false,
    busy = false,
    className,
    ...props
  }, ref) => (
    <Tooltip
      title={active ? null : label}
      placement="bottom"
      arrow={false}
      mouseEnterDelay={0.35}
      mouseLeaveDelay={0}
      classNames={{ root: `${uiStyles.tooltip} termous-tooltip ${styles['session-tab-tooltip']}` }}
      destroyOnHidden
    >
      <Button
        {...props}
        ref={ref}
        type="text"
        className={[styles['session-toolbar-button'], active ? styles['is-open'] : '', className].filter(Boolean).join(' ')}
        aria-label={label}
        aria-busy={busy}
      />
    </Tooltip>
  ),
)

SessionToolbarButton.displayName = 'SessionToolbarButton'

export const SessionNewTabButton = forwardRef<HTMLButtonElement, Omit<SessionToolbarButtonProps, 'icon'>>(
  (props, ref) => (
    <SessionToolbarButton
      {...props}
      ref={ref}
      icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
    />
  ),
)

SessionNewTabButton.displayName = 'SessionNewTabButton'
