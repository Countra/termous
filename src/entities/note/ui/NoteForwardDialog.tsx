import { Modal } from 'antd'
import { Route, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './NoteForwardDialog.module.scss'

export function NoteForwardDialog({ title, width, action, icon: Icon, disabled, onClose, onConfirm, children }: {
  title: string
  width: number
  action: string
  icon: LucideIcon
  disabled?: boolean
  onClose: () => void
  onConfirm: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <Modal open centered width={width} rootClassName={modalSurfaceStyles.root}
      classNames={{container: styles.shell, header: styles.header, body: styles.body, footer: styles.footer, close: styles.close}}
      title={<span className={styles.title}>
        <span className={styles.icon}><Route size={18} aria-hidden="true" /></span>
        <span>{title}</span>
      </span>}
      okText={action} okButtonProps={{disabled, icon: <Icon size={15} aria-hidden="true" />}}
      cancelText={t('notes.cancel')} onCancel={onClose} onOk={onConfirm}>
      {children}
    </Modal>
  )
}
