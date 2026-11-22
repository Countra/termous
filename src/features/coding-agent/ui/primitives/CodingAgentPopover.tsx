import type { PopoverProps } from 'antd'
import { Popover } from 'antd'
import { termousPopupProps } from '#shared/ui'
import styles from './CodingAgentPopover.module.scss'

// 业务弹层复用项目投影与菜单色彩，保留各面板独立的内容和键盘交互。
export function CodingAgentPopover(props: Omit<PopoverProps, 'classNames' | 'arrow' | 'motion'>) {
  return <Popover {...props} arrow={false} classNames={{
    root: `${termousPopupProps.classNames.root} ${styles.root}`,
    container: `${termousPopupProps.classNames.container} ${styles.surface}`,
  }} />
}
