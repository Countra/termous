import { useId, useRef, useState } from 'react'
import { Button } from 'antd'
import { ArrowUp, ChevronRight, CircleCheck, Download, Folder, FolderSearch, PackageX, RotateCcw, Terminal, Trash2, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { InstalledSkillState, SkillInstallation } from '#common/contracts'
import { CodexMark } from '#entities/coding-agent'
import styles from './McpSkillInstallations.module.scss'

type InstallationAction = 'apply' | 'review' | 'relocate' | 'remove'

const summaries = {
  current: { label: 'settings.mcp.skills.manage.state.current', icon: CircleCheck, tone: 'success' },
  update: { label: 'settings.mcp.skills.manage.state.update', icon: ArrowUp, tone: 'accent' },
  missing: { label: 'settings.mcp.skills.manage.state.missing', icon: PackageX, tone: 'neutral' },
  partial: { label: 'settings.mcp.skills.manage.summaryPartial', icon: TriangleAlert, tone: 'warning' },
  modified: { label: 'settings.mcp.skills.manage.state.modified', icon: TriangleAlert, tone: 'warning' },
  newer: { label: 'settings.mcp.skills.manage.state.newer', icon: ArrowUp, tone: 'neutral' },
  unavailable: { label: 'settings.mcp.skills.manage.state.unavailable', icon: TriangleAlert, tone: 'warning' },
  review: { label: 'settings.mcp.skills.manage.summaryReview', icon: TriangleAlert, tone: 'warning' },
  directory: { label: 'settings.mcp.skills.manage.summaryDirectory', icon: FolderSearch, tone: 'warning' },
  recovery: { label: 'settings.mcp.skills.manage.summaryRecovery', icon: RotateCcw, tone: 'warning' },
  uninstall: { label: 'settings.mcp.skills.manage.summaryUninstall', icon: RotateCcw, tone: 'warning' },
} as const

const applyActions = {
  update: { label: 'settings.mcp.skills.manage.update', icon: ArrowUp },
  reinstall: { label: 'settings.mcp.skills.manage.reinstall', icon: Download },
  fillMissing: { label: 'settings.mcp.skills.manage.fillMissing', icon: Download },
  fillAndUpdate: { label: 'settings.mcp.skills.manage.fillAndUpdate', icon: ArrowUp },
  recover: { label: 'settings.mcp.skills.manage.recover', icon: RotateCcw },
} as const

const itemTones: Partial<Record<InstalledSkillState, string>> = {
  current: 'success',
  update: 'accent',
  modified: 'warning',
  conflict: 'warning',
  retired_modified: 'warning',
  unavailable: 'warning',
}

function describeInstallation(row: SkillInstallation) {
  const states = new Set(row.items.map(item => item.state))
  const hasMissing = states.has('missing')
  const allMissing = hasMissing && states.size === 1
  const hasUpdate = states.has('update') || states.has('retired')
  const hasConflict = states.has('conflict') || states.has('modified')
  const needsDirectory = row.error === 'invalid_directory' || row.error === 'target_changed'
  const showInstalledVersion = !allMissing && (!hasMissing || Boolean(row.installed_version))
  let summary: keyof typeof summaries = 'current'

  if (needsDirectory) summary = 'directory'
  else if (row.recovery_path) summary = row.removal_pending ? 'uninstall' : 'recovery'
  else if (row.error || !row.items.length) summary = 'unavailable'
  else if (hasConflict) summary = 'review'
  else if (states.has('unavailable')) summary = 'unavailable'
  else if (hasMissing) summary = allMissing ? 'missing' : 'partial'
  else if (hasUpdate) summary = 'update'
  else if (states.has('retired_modified')) summary = 'modified'
  else if (states.has('newer')) summary = 'newer'

  let apply: keyof typeof applyActions | undefined
  if (!needsDirectory) {
    if (row.recovery_path) apply = 'recover'
    else if (allMissing) apply = 'reinstall'
    else if (hasMissing) apply = hasUpdate ? 'fillAndUpdate' : 'fillMissing'
    else if (hasUpdate) apply = 'update'
  }

  return { hasConflict, needsDirectory, showInstalledVersion, summary: summaries[summary], primaryAction: apply && applyActions[apply] }
}

export function McpSkillInstallationRow({ row, disabled, busy, removalAvailable, onAction }: {
  row: SkillInstallation
  disabled: boolean
  busy: boolean
  removalAvailable: boolean
  onAction: (action: InstallationAction) => void
}) {
  const { t, i18n } = useTranslation()
  const detailsId = useId()
  const disclosure = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [action, setAction] = useState<InstallationAction>()
  const { hasConflict, needsDirectory, showInstalledVersion, summary, primaryAction: suggestedAction } = describeInstallation(row)
  const canRemove = removalAvailable && Boolean(row.recorded_at) && (!row.recovery_path || row.removal_pending)
  const retryRemoval = canRemove && row.removal_pending
  const primaryAction = row.removal_pending ? undefined : suggestedAction
  const canReview = !row.recovery_path && !needsDirectory && hasConflict
  const client = row.client === 'codex' ? 'Codex' : row.client === 'claude-code' ? 'Claude Code' : t('settings.mcp.skills.custom')
  const ClientIcon = row.client === 'codex' ? CodexMark : row.client === 'claude-code' ? Terminal : Folder
  const StatusIcon = summary.icon
  const bundledVersion = !showInstalledVersion || row.available_version !== row.installed_version ? row.available_version : undefined
  const recordedAt = row.recorded_at && expanded
    ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.recorded_at))
    : undefined
  const perform = (next: InstallationAction) => {
    // 操作完成后按钮可能消失，焦点留在记录上，便于继续浏览。
    disclosure.current?.focus({ preventScroll: true })
    setAction(next)
    onAction(next)
  }

  return <li className={styles.row}>
    <div className={styles.line}>
      <button ref={disclosure} className={styles.disclosure} type="button" aria-expanded={expanded} aria-controls={detailsId}
        onClick={() => setExpanded(value => !value)}>
        <ChevronRight className={styles.chevron} size={14} aria-hidden="true" />
        <span className={styles['client-icon']} aria-hidden="true"><ClientIcon size={17} /></span>
        <span className={styles.identity}>
          <span className={styles['identity-heading']}>
            <strong>{client}</strong>
            <span className={styles.status} data-tone={summary.tone}>
              <StatusIcon size={13} aria-hidden="true" />{t(summary.label)}
            </span>
          </span>
          <code className={styles.path} dir={expanded ? 'ltr' : 'rtl'} title={expanded ? undefined : row.target_directory}>
            <bdi dir="ltr">{row.target_directory}</bdi>
          </code>
        </span>
        {(showInstalledVersion || bundledVersion) && <span className={styles.versions}>
          {showInstalledVersion && <span>{t('settings.mcp.skills.manage.installedVersion', { version: row.installed_version ?? t('settings.mcp.skills.manage.unknownVersion') })}</span>}
          {bundledVersion && <span>{t('settings.mcp.skills.manage.availableVersion', { version: bundledVersion })}</span>}
        </span>}
      </button>
      {(needsDirectory || primaryAction || canReview || canRemove) && <div className={styles.actions} aria-busy={busy}>
        {needsDirectory && <Button size="small" icon={<FolderSearch size={14} />} disabled={disabled}
          loading={busy && action === 'relocate'} onClick={() => perform('relocate')}>{t('settings.mcp.skills.manage.relocate')}</Button>}
        {canReview && <Button size="small" type={primaryAction ? 'text' : 'default'} disabled={disabled}
          loading={busy && action === 'review'} onClick={() => perform('review')}>{t('settings.mcp.skills.manage.review')}</Button>}
        {primaryAction && <Button size="small" icon={<primaryAction.icon size={14} />}
          disabled={disabled} loading={busy && action === 'apply'} onClick={() => perform('apply')}>
          {t(primaryAction.label)}
        </Button>}
        {canRemove && <Button size="small" type="text" danger icon={<Trash2 size={14} aria-hidden="true" />}
          disabled={disabled} loading={busy && action === 'remove'}
          aria-label={t(retryRemoval ? 'settings.mcp.skills.manage.removal.retry' : 'settings.mcp.skills.manage.removal.title')}
          onClick={() => perform('remove')}>
          {t(retryRemoval ? 'settings.mcp.skills.manage.removal.retry' : 'settings.mcp.skills.manage.remove')}
        </Button>}
      </div>}
    </div>
    <div id={detailsId} className={styles.details} hidden={!expanded}>
      {expanded && <>
        {row.error && <div className={styles.notice}>
          <TriangleAlert size={14} aria-hidden="true" />
          <div><span>{t(row.removal_pending ? 'settings.mcp.skills.manage.removal.pendingHint' : `settings.mcp.skills.errors.${row.error}`)}</span>
            {row.recovery_path && <code>{row.recovery_path}</code>}</div>
        </div>}
        <div className={styles['details-heading']}>
          <span>{t('settings.mcp.skills.manage.skillCount', { count: row.items.length })}</span>
          {recordedAt && <time dateTime={row.recorded_at}>{t('settings.mcp.skills.manage.recordedAt', { date: recordedAt })}</time>}
        </div>
        {row.items.length > 0 && <ul className={styles.skills} role="list">
          {row.items.map(item => <li key={item.name}>
            <code>{item.name}</code><span className={styles['item-version']}>{item.version ?? '—'}</span>
            <span className={styles['item-status']} data-tone={itemTones[item.state]}>{t(`settings.mcp.skills.manage.state.${item.state}`)}</span>
          </li>)}
        </ul>}
      </>}
    </div>
  </li>
}
