import { Modal, type ModalProps } from 'antd'
import { useTranslation } from 'react-i18next'
import type { LucideIcon } from 'lucide-react'
import styles from './WindowDialog.module.scss'

export function WindowDialog({ heading, context, icon: Icon, ...props }: Omit<ModalProps, 'title' | 'classNames'> & {
  heading: string
  context?: string
  icon: LucideIcon
}) {
  const { t } = useTranslation()
  return <Modal centered destroyOnHidden mask={{ closable: false }} cancelText={t('desktopWorkflow.cancel')}
    classNames={{ container: styles.dialog, header: styles.header, body: styles.body, footer: styles.footer }}
    title={<div className={styles.title}>
      <span className={styles.icon}><Icon size={18} aria-hidden /></span>
      <div className={styles.heading}>
        <strong>{heading}</strong>
        {context && <small title={context}>{context}</small>}
      </div>
    </div>} {...props} />
}
