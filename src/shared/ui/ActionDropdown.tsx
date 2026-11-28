import { Dropdown, type DropdownProps } from 'antd'
import styles from './ContextActionMenu.module.scss'

type ActionDropdownProps = Omit<DropdownProps, 'classNames'> & {
  popupClassName?: string
}

export function ActionDropdown({ menu, popupClassName, trigger = ['click'], autoFocus = true, ...props }: ActionDropdownProps) {
  const rootClassName = [styles.root, popupClassName].filter(Boolean).join(' ')
  return <Dropdown {...props} trigger={trigger} autoFocus={autoFocus}
    classNames={{root: rootClassName, menu: styles['action-menu']}}
    menu={menu && {...menu, rootClassName: [rootClassName, menu.rootClassName].filter(Boolean).join(' ')}} />
}
