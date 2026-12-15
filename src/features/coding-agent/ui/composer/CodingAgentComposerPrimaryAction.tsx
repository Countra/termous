import { Button, Tooltip } from 'antd'
import { ArrowUp, Check, Square } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './CodingAgentComposer.module.scss'

export function CodingAgentComposerPrimaryAction({
  running, hasContent, steering, submitting, stopping, editing, onSubmit, onStop,
}: {
  running: boolean
  hasContent: boolean
  steering: boolean
  submitting: boolean
  stopping: boolean
  editing: boolean
  onSubmit?: () => void
  onStop?: () => void
}) {
  const { t } = useTranslation()
  // 受限协作者不能插入消息时，仍按原授权提供停止操作，入队始终需要显式选择。
  const showStop = stopping || running && (!hasContent || editing || !steering && !onSubmit && !submitting)
  const state = stopping ? 'stopping' : showStop ? 'running' : submitting ? 'submitting' : 'idle'
  const canStop = state === 'running' && !!onStop
  const action = state === 'running' ? onStop : state === 'idle' ? onSubmit : undefined
  const SubmitIcon = editing ? Check : ArrowUp
  const submitLabel = editing ? 'codingAgent.save' : submitting ? 'codingAgent.sending' : 'codingAgent.send'
  const label = t(state === 'stopping' ? 'codingAgent.stopping'
    : showStop ? canStop ? 'codingAgent.stop' : 'codingAgent.inProgress' : submitLabel)
  const shortcut = state === 'idle' && !!onSubmit
  const hint = steering && shortcut ? t('codingAgent.steerCurrent') : label

  return <Tooltip title={shortcut ? <>{hint}<kbd className={styles['action-shortcut']}>Enter</kbd></> : label} trigger={['hover', 'focus']}>
    <Button type="primary" shape="circle" className={styles.send} aria-label={label}
      aria-keyshortcuts={shortcut ? 'Enter' : undefined}
      aria-busy={state === 'stopping' || state === 'submitting' || undefined}
      data-state={state} disabled={!action}
      icon={showStop ? <Square size={12} fill="currentColor" aria-hidden="true" /> : <SubmitIcon size={18} aria-hidden="true" />}
      // 主按钮会随轮次改变动作，长按回车或连击只响应第一次。
      onKeyDown={event => { if (event.repeat && event.key === 'Enter') event.preventDefault() }}
      onClick={event => { if (event.detail <= 1) action?.() }} />
  </Tooltip>
}
