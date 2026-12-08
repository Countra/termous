import { Button, Dropdown, type MenuProps } from 'antd'
import { Ellipsis } from 'lucide-react'
import { useState } from 'react'
import { contextActionMenuPopupClassName } from '#shared/ui'
import styles from './ShareOverflowMenu.module.scss'

const popup = `${contextActionMenuPopupClassName} ${styles.popup}`

export function ShareOverflowMenu({ label, items, disabled }: {
  label: string
  items: NonNullable<MenuProps['items']>
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const expanded = open && !disabled
  return <Dropdown placement="bottomRight" trigger={['click']} disabled={disabled} open={expanded}
    autoFocus destroyOnHidden classNames={{ root: popup }} onOpenChange={setOpen}
    menu={{ items, rootClassName: popup, selectable: false, onClick: () => setOpen(false) }}>
    <Button type="text" className={styles.trigger} disabled={disabled} aria-haspopup="menu" aria-expanded={expanded} aria-label={label}
      icon={<Ellipsis size={18} aria-hidden="true" />} />
  </Dropdown>
}
