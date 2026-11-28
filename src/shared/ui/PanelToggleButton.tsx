import { forwardRef } from 'react'
import { Button, type ButtonProps, type GetRef } from 'antd'
import { PanelToggleIcon } from './ExpansionIcons'
import styles from './PanelToggleButton.module.scss'

interface PanelToggleButtonProps extends Omit<ButtonProps, 'type' | 'icon' | 'aria-expanded'> {
  side: 'left' | 'right'
  expanded: boolean
  iconSize?: number
}

export const PanelToggleButton = forwardRef<GetRef<typeof Button>, PanelToggleButtonProps>(function PanelToggleButton({
  side, expanded, iconSize = 18, className, ...props
}, ref) {
  return <Button {...props} ref={ref} type="text" aria-expanded={expanded}
    className={[styles.button, className].filter(Boolean).join(' ')}
    icon={<PanelToggleIcon side={side} expanded={expanded} size={iconSize} />} />
})
