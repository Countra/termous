import type { SelectControlProps } from '#shared/ui'
import styles from './SystemMonitorPanel.module.scss'

export const monitorSelectProps = {
  size: 'small',
  placement: 'bottomRight',
  popupClassName: styles['select-menu'],
  getPopupContainer: (trigger) => trigger.ownerDocument.body,
  transitionName: '',
  listHeight: 236,
  // 设备名可能换行，菜单按选项实际高度布局。
  virtual: false,
} satisfies SelectControlProps
