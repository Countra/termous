import { Drawer, type DrawerProps } from 'antd'
import type { LucideIcon } from 'lucide-react'
import { useLayoutEffect } from 'react'
import styles from './RemoteForwardingPanel.module.scss'

export function RemoteForwardingPanel({ title, icon: Icon, closeLabel, busy, ...props }: Pick<DrawerProps, 'children' | 'footer' | 'onClose'> & {
  title: string; icon: LucideIcon; closeLabel: string; busy?: boolean
}) {
  useLayoutEffect(() => {
    const opener = document.activeElement
    return () => {
      // 业务完成后会直接卸载抽屉，等焦点陷阱释放后把焦点交回入口。
      queueMicrotask(() => {
        if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected) {
          opener.focus({ preventScroll: true })
        }
      })
    }
  }, [])

  return <Drawer
    {...props}
    open
    size="min(530px, 100vw)"
    title={<div className={styles['panel-title']}><Icon size={17} aria-hidden="true" /><span>{title}</span></div>}
    closable={!busy && { placement: 'end', 'aria-label': closeLabel }}
    mask={{ closable: !busy }}
    keyboard={!busy}
    classNames={{
      wrapper: styles['panel-wrapper'],
      section: styles['panel-section'],
      header: styles['panel-header'],
      body: styles['panel-body'],
      footer: styles['panel-footer'],
    }}
  />
}
