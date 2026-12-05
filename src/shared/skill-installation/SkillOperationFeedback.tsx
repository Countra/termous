import { memo, useEffect, useId, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'
import { FeedbackMessage, FeedbackMessageScope } from '#shared/ui'
import type { SkillFeedbackNotice } from './useSkillChanges'
import styles from './SkillOperationFeedback.module.scss'

export const SkillOperationFeedback = memo(function SkillOperationFeedback({ feedback, active, onDismiss }: {
  feedback?: SkillFeedbackNotice
  active: boolean
  onDismiss: (feedback: SkillFeedbackNotice) => void
}) {
  const { t } = useTranslation()
  const scope = useId()
  useEffect(() => {
    // 读取结果仍留在安装记录中，离开面板后释放这次操作的临时提示。
    if (!active && feedback) onDismiss(feedback)
  }, [active, feedback, onDismiss])
  if (!active || !feedback) return null

  const outcome = feedback.outcome
  let notice: ComponentProps<typeof FeedbackMessage>
  if (outcome.kind === 'error') {
    const title = {
      directory: 'directoryFailed',
      install: 'failed',
      remove: 'manage.removal.failed',
      default: 'manage.operationFailed',
    }[outcome.operation ?? 'default']
    notice = { type: 'error', title: t(`settings.mcp.skills.${title}`),
      description: t(`settings.mcp.skills.errors.${outcome.error}`) }
  } else if ('result' in outcome) {
    const { items } = outcome.result
    const installed = items.filter(item => item.status === 'installed').length
    const removed = items.filter(item => item.status === 'removed').length
    const changed = installed + removed
    const skipped = items.filter(item => item.status === 'skipped').length
    const issues = items.filter(item => item.status === 'failed' || item.error || item.recovery_path)
    const initialInstall = outcome.kind === 'install'
    const removal = outcome.kind === 'remove' ? outcome.result : undefined
    const count = { install: installed, change: changed, remove: removed }[outcome.kind]
    const countKey = { install: 'installed', change: 'changed', remove: 'removed' }[outcome.kind]
    const summary = [
      count > 0 && t(`settings.mcp.skills.summary.${countKey}`, { count }),
      skipped > 0 && t(removal ? 'settings.mcp.skills.summary.retained' : 'settings.mcp.skills.summary.skipped', { count: skipped }),
      issues.length > 0 && t('settings.mcp.skills.summary.attention', { count: issues.length }),
    ].filter(Boolean).join(' · ')
    const needsAttention = issues.length > 0 || removal?.record_removed === false
    const type = needsAttention ? (changed ? 'warning' : 'error') : changed || removal?.record_removed ? 'success' : 'info'
    const changeTitle = {
      error: initialInstall ? 'failed' : 'manage.operationFailed',
      warning: 'partial',
      info: 'manage.noChanges',
      success: initialInstall ? 'finished' : 'manage.finished',
    }[type]
    const removalTitle = removal?.record_removed
      ? removed > 0 && !skipped ? 'manage.removal.uninstalled' : 'manage.removal.done'
      : 'manage.removal.incomplete'
    const hint = outcome.kind === 'remove' && outcome.mode === 'keep_files' ? t('settings.mcp.skills.manage.removal.keepHint') : undefined
    notice = {
      type,
      title: t(`settings.mcp.skills.${removal ? removalTitle : changeTitle}`),
      description: issues.length && !initialInstall ? (
        <div className={styles.content}>
          <span>{summary}</span>
          <ul className={styles.issues} role="list" tabIndex={0} aria-label={t('settings.mcp.skills.issueDetails')}>
            {issues.map(item => <li key={item.name}>
              <code>{item.name}</code>
              <small>{t(`settings.mcp.skills.errors.${item.error ?? 'io_error'}`)}</small>
              {item.recovery_path && <small>{t('settings.mcp.skills.recovery')}<code className={styles.path}>{item.recovery_path}</code></small>}
            </li>)}
          </ul>
        </div>
      ) : summary || hint,
    }
  } else {
    notice = { type: 'success', title: t(`settings.mcp.skills.manage.${outcome.kind}`) }
  }

  return <FeedbackMessageScope scope={`${scope}:${feedback.revision}`}>
    <FeedbackMessage {...notice} placement="topRight" onClose={() => onDismiss(feedback)} />
  </FeedbackMessageScope>
})
