import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AppExitDecision, AppExitPromptData, WindowCloseBehavior } from '#common/contracts'
import { getTermousBridge } from '#shared/bridge'
import { ConfirmDialog } from '#shared/ui'
import styles from './AppExitDialog.module.scss'

export function AppExitDialog({ closeBehavior }: { closeBehavior?: WindowCloseBehavior }) {
  const { t } = useTranslation()
  const bridge = getTermousBridge()?.appExit
  const [presentation, setPresentation] = useState<{ id: string; prompt: AppExitPromptData; open: boolean } | null>(null)
  const [decision, setDecision] = useState<AppExitDecision | null>(null)
  const replied = useRef<string | null>(null)

  useEffect(() => bridge?.onPrompt(next => {
    if (next.prompt) {
      setPresentation({ id: next.id, prompt: next.prompt, open: true })
      setDecision(null)
    } else {
      setPresentation(current => current?.id === next.id ? { ...current, open: false } : current)
    }
  }), [bridge])

  useEffect(() => {
    if (closeBehavior) bridge?.setCloseBehavior(closeBehavior)
  }, [bridge, closeBehavior])

  useEffect(() => {
    if (presentation?.open) bridge?.reply(presentation.id, 'presented')
  }, [bridge, presentation])

  if (!bridge || !presentation) return null

  const { id, prompt, open } = presentation
  const update = prompt.reason === 'application_update'
  const shutdownFailed = prompt.kind === 'shutdown_failed'
  const respond = (next: AppExitDecision) => {
    if (replied.current === id) return
    replied.current = id
    setDecision(next)
    bridge.reply(id, next)
  }
  const title = t({
    confirm: update ? 'app.updateExitTitle' : 'app.closeConfirmTitle',
    check_failed: 'app.exitCheckFailedTitle',
    shutdown_failed: 'app.exitShutdownFailedTitle',
  }[prompt.kind])
  const confirmLabel = t({
    confirm: update ? 'app.continueUpdate' : 'app.exitAndDisconnect',
    check_failed: 'app.retry',
    shutdown_failed: 'app.exitDiscardChanges',
  }[prompt.kind])
  const primaryAction = shutdownFailed ? 'discard' : 'confirm'
  const secondaryAction = shutdownFailed ? 'confirm' : 'minimize_to_tray'
  let activitySummary = ''
  if (prompt.kind === 'confirm') {
    const { active, pending } = prompt.activity
    const parts = [
      active > 0 && t('app.exitActiveTasks', { count: active }),
      pending > 0 && t('app.exitPendingRequests', { count: pending }),
    ].filter(Boolean)
    if (parts.length > 0) {
      activitySummary = t(prompt.activityChanged ? 'app.exitActivityChanged' : 'app.exitActivity', {
        activity: parts.join(t('app.exitActivitySeparator')),
      })
    }
  }

  return (
    <ConfirmDialog
      open={open}
      zIndex={3800}
      danger={prompt.kind !== 'check_failed'}
      title={title}
      description={prompt.kind === 'confirm' ? (
        <>
          <p className={styles.copy}>{t('app.closeConfirmDescription')}</p>
          {activitySummary && <p className={styles.activity} role={prompt.activityChanged ? 'status' : undefined}>{activitySummary}</p>}
        </>
      ) : (
        <>
          <p className={styles.copy}>{t(shutdownFailed ? 'app.exitShutdownFailedDescription' : 'app.exitCheckFailedDescription')}</p>
          {shutdownFailed && prompt.detail && <p className={styles.detail}>{prompt.detail}</p>}
        </>
      )}
      confirmLabel={confirmLabel}
      showCancelButton={false}
      showCloseButton
      secondaryLabel={shutdownFailed ? t('app.retry') : prompt.allowMinimizeToTray ? t('app.minimizeToTray') : undefined}
      confirmLoading={decision === primaryAction}
      secondaryLoading={decision === secondaryAction}
      onConfirm={() => respond(primaryAction)}
      onCancel={() => respond('cancel')}
      onSecondary={() => respond(secondaryAction)}
      onAfterClose={() => setPresentation(current => current?.id === id && !current.open ? null : current)}
    />
  )
}
