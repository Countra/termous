import { useId, useRef, type KeyboardEvent } from 'react'
import { Popconfirm, Tooltip } from 'antd'
import { LoaderCircle, Unplug, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { termousPopconfirmProps } from '#shared/ui'
import styles from './RemoteConnectionRow.module.scss'

const confirmClasses = {
  ...termousPopconfirmProps.classNames,
  root: `${termousPopconfirmProps.classNames.root} ${styles.confirmation}`,
}

interface Props {
  name: string
  connecting: boolean
  disabled: boolean
  busy: boolean
  open: boolean
  showTooltip: boolean
  onOpenChange(open: boolean): void
  onStop(): void
}

export function RemoteConnectionStopAction({
  name, connecting, disabled, busy, open, showTooltip, onOpenChange, onStop,
}: Props) {
  const { t } = useTranslation()
  const anchor = useRef<HTMLButtonElement>(null)
  const confirmationId = useId()
  const cancelId = useId()
  const label = t(connecting ? 'remoteConnections.cancelConnection' : 'remoteConnections.disconnect')
  const Icon = connecting ? X : Unplug
  const restoreFocus = () => anchor.current?.focus({ preventScroll: true })

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>, cancelButton: boolean) => {
    if (event.key !== 'Escape' && event.key !== 'Tab') return
    // Portal 里的按键由当前确认卡处理，避免外层下拉先收起。
    event.stopPropagation()
    if (event.key === 'Tab' && event.shiftKey !== cancelButton) return
    event.preventDefault()
    onOpenChange(false)
    restoreFocus()
  }

  const button = <button type="button" ref={anchor} className={styles.action} aria-label={`${label} · ${name}`}
    aria-expanded={connecting ? undefined : open} aria-controls={open ? confirmationId : undefined}
    disabled={disabled} data-stop-action="" data-danger aria-busy={busy || undefined} onClick={connecting ? onStop : undefined}>
    {busy ? <LoaderCircle size={15} className={styles.spinner} aria-hidden="true" /> : <Icon size={15} strokeWidth={1.85} aria-hidden="true" />}
  </button>

  return <Tooltip title={!disabled && showTooltip ? label : null} placement="top">
    {connecting ? button : <Popconfirm id={confirmationId} classNames={confirmClasses}
      open={open} disabled={disabled} trigger="click" placement="topRight" destroyOnHidden
      align={{ overflow: { shiftX: true, adjustY: true } }}
      title={t('remoteConnections.confirmDisconnect', { name })} description={t('remoteConnections.confirmText')}
      icon={<Unplug size={16} strokeWidth={1.8} className={styles['confirmation-icon']} aria-hidden="true" />}
      okText={label} cancelText={t('app.cancel')}
      cancelButtonProps={{ id: cancelId, onKeyDown: event => handleKeyDown(event, true) }}
      okButtonProps={{ danger: true, disabled, onKeyDown: event => handleKeyDown(event, false) }}
      onOpenChange={onOpenChange}
      afterOpenChange={visible => {
        if (visible && open) document.getElementById(cancelId)?.focus({ preventScroll: true })
      }}
      onCancel={restoreFocus} onConfirm={onStop}>
      {button}
    </Popconfirm>}
  </Tooltip>
}
