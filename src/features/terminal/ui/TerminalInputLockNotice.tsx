import { App as AntdApp } from 'antd'
import { LockKeyhole, MonitorUp, Undo2 } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { TerminalInputControlButton, TerminalInputStatus } from '#shared/ui'
import type { TerminalInputLock } from '../model/terminalProtocol'
import styles from './TerminalInputLockNotice.module.scss'

interface TerminalInputLockNoticeProps {
  lock: TerminalInputLock
  onTakeBack: () => boolean
  onRestoreFocus?: () => void
}

export function TerminalInputLockNotice({ lock, onTakeBack, onRestoreFocus }: TerminalInputLockNoticeProps) {
  const { t } = useTranslation()
  const { message } = AntdApp.useApp()
  const restoreFocus = useRef(false)
  const canTakeBack = lock.locked && lock.owner === 'remote_control'

  useLayoutEffect(() => {
    if (canTakeBack && onRestoreFocus) return
    const shouldRestore = restoreFocus.current
    restoreFocus.current = false
    if (shouldRestore && !lock.locked && document.activeElement === document.body) {
      onRestoreFocus?.()
    }
  }, [canTakeBack, lock.locked, onRestoreFocus])

  if (!lock.locked) return null

  return (
    <div className={styles.notice} data-terminal-input-notice="" onBlur={event => {
      if (event.relatedTarget) restoreFocus.current = false
    }}>
      <TerminalInputStatus
        icon={canTakeBack ? MonitorUp : LockKeyhole}
        tone={canTakeBack ? 'attention' : undefined}
        label={t(canTakeBack ? 'remoteControl.controlled' : 'commandDispatch.terminalInputLocked')}
        description={canTakeBack ? t('remoteControl.localInputPaused') : undefined}
        title={canTakeBack && lock.device_id ? t('remoteControl.controlDeviceId', { id: lock.device_id }) : undefined}
      />
      {canTakeBack && (
        <TerminalInputControlButton emphasized icon={<Undo2 size={14} aria-hidden="true" />} onClick={event => {
          if (!onTakeBack()) {
            void message.error(t('remoteControl.takeoverFailed'))
            return
          }
          // 请求发送后继续聚焦按钮。Core 确认解锁并移除按钮后才把焦点交回终端。
          restoreFocus.current = Boolean(onRestoreFocus && document.activeElement === event.currentTarget)
        }}>
          {t('remoteControl.takeover')}
        </TerminalInputControlButton>
      )}
    </div>
  )
}
