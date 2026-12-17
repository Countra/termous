import { Modal, type ModalProps } from 'antd'
import { X } from 'lucide-react'
import type { ReactNode } from 'react'
import { modalSurfaceStyles } from '#shared/ui'
import styles from './CredentialDialog.module.scss'

interface CredentialDialogProps extends Pick<
  ModalProps, 'open' | 'width' | 'title' | 'children' | 'footer' | 'onCancel' | 'afterClose' | 'afterOpenChange' | 'keyboard' | 'closable' | 'focusable' | 'mask'
> {
  icon?: ReactNode
}

const slots = {
  wrapper: styles.wrapper,
  container: styles.container,
  header: styles.header,
  body: styles.body,
  footer: styles.footer,
}

export function CredentialDialog({ title, icon, mask = { closable: false }, ...props }: CredentialDialogProps) {
  return (
    <Modal
      {...props}
      centered
      destroyOnHidden
      mask={mask}
      scrollLock={false}
      closeIcon={<X size={17} aria-hidden="true" />}
      className={styles.dialog}
      classNames={slots}
      rootClassName={`${modalSurfaceStyles.root} termous-modal-root`}
      title={icon ? (
        <div className={styles.heading}>
          <span className={styles.icon} aria-hidden="true">{icon}</span>
          <div>{title}</div>
        </div>
      ) : title}
    />
  )
}
