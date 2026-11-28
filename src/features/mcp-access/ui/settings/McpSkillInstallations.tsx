import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Tooltip } from 'antd'
import { Braces, ChevronRight, FolderSearch, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SkillInstallation, SkillInstallError } from '#common/contracts'
import { SkillChangeFeedback, SkillChangeReview, useSkillChanges } from '#shared/skill-installation'
import { getSkillInstallGateway } from '../../api/skillInstallGateway'
import { McpSkillInstallButton } from './McpSkillInstallButton'
import settings from '../McpSettingsPanel.module.scss'
import styles from './McpSkillInstallations.module.scss'

export function McpSkillInstallations() {
  const { t } = useTranslation()
  const bridge = getSkillInstallGateway() ?? undefined
  const management = bridge?.management
  const [rows, setRows] = useState<SkillInstallation[]>()
  const [error, setError] = useState<SkillInstallError>()
  const [checking, setChecking] = useState(Boolean(management))
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])
  const change = useSkillChanges(bridge, refresh)

  useEffect(() => {
    if (!management) return
    let active = true
    setChecking(true)
    void management.history().then(response => {
      if (!active) return
      if (response.ok) { setRows(response.value); setError(undefined) }
      else setError(response.error)
    }, () => { if (active) setError('io_error') }).finally(() => { if (active) setChecking(false) })
    return () => { active = false }
  }, [management, revision])

  return <section className={settings.surface}>
    <header className={settings['section-header']}>
      <div><h2>{t('settings.mcp.skills.manage.title')}</h2><p>{t('settings.mcp.skills.manage.subtitle')}</p></div>
      <div className={settings['section-actions']}>
        {management && <Tooltip title={t('settings.mcp.skills.manage.check')} trigger={['hover', 'focus']}>
          <Button icon={<RefreshCw size={15} />} loading={checking} disabled={Boolean(change.busy)}
            aria-label={t('settings.mcp.skills.manage.check')} onClick={refresh} />
        </Tooltip>}
        <McpSkillInstallButton onChanged={refresh} />
      </div>
    </header>
    {management && <div className={styles.content} aria-busy={checking}>
      <SkillChangeFeedback result={change.result} error={change.error} />
      {error && <Alert type="error" showIcon title={t(`settings.mcp.skills.errors.${error}`)} />}
      {rows?.length ? <ul className={styles.rows}>{rows.map(row => <InstallationRow key={row.id} row={row} disabled={Boolean(change.busy)} busy={change.busy === row.id}
        onUpdate={review => { void change.execute(row.id, { installation_id: row.id }, review ? 'review' : 'apply') }}
        onRelocate={() => void change.relocate(row.id)} />)}</ul> : !error && <div className={styles.empty}>
        <Braces size={18} aria-hidden="true" />
        <span>{t(checking ? 'settings.mcp.skills.manage.checking' : 'settings.mcp.skills.manage.empty')}</span>
      </div>}
    </div>}
    <SkillChangeReview plan={change.plan} onApply={replace => void change.applyReview(replace)} onClose={change.closeReview} />
  </section>
}

function InstallationRow({ row, disabled, busy, onUpdate, onRelocate }: {
  row: SkillInstallation; disabled: boolean; busy: boolean; onUpdate: (review: boolean) => void; onRelocate: () => void
}) {
  const { t, i18n } = useTranslation()
  const hasUpdate = row.items.some(item => ['missing', 'update', 'retired'].includes(item.state))
  const conflict = row.items.some(item => item.state === 'conflict' || item.state === 'modified')
  const missing = row.error === 'invalid_directory' || row.error === 'target_changed'
  const installed = row.items.filter(item => !['missing', 'unavailable', 'retired'].includes(item.state)).length
  const client = row.client === 'codex' ? 'Codex' : row.client === 'claude-code' ? 'Claude Code' : t('settings.mcp.skills.custom')
  const date = row.recorded_at ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(row.recorded_at)) : undefined
  return <li className={styles.row}>
    <div className={styles.line}>
      <span className={styles.icon}><Braces size={16} aria-hidden="true" /></span>
      <div className={styles.identity}><strong>{client}</strong><code title={row.target_directory}>{row.target_directory}</code></div>
      <div className={styles.actions}>
        {missing && <Button size="small" icon={<FolderSearch size={14} />} disabled={disabled} loading={busy} onClick={onRelocate}>{t('settings.mcp.skills.manage.relocate')}</Button>}
        {!missing && (hasUpdate || row.recovery_path) && <Button size="small" disabled={disabled} loading={busy} onClick={() => onUpdate(false)}>{t(row.recovery_path ? 'settings.mcp.skills.manage.recover' : 'settings.mcp.skills.manage.update')}</Button>}
        {!missing && conflict && <Button size="small" type="text" disabled={disabled} onClick={() => onUpdate(true)}>{t('settings.mcp.skills.manage.review')}</Button>}
      </div>
    </div>
    <div className={styles.metadata}>
      <span>{t('settings.mcp.skills.manage.installedVersion', { version: row.installed_version ?? t('settings.mcp.skills.manage.unknownVersion') })}</span>
      <span>{t('settings.mcp.skills.manage.availableVersion', { version: row.available_version ?? t('settings.mcp.skills.manage.unknownVersion') })}</span>
      {date && <time dateTime={row.recorded_at}>{date}</time>}
    </div>
    {row.error && <div className={styles.notice}>{t(`settings.mcp.skills.errors.${row.error}`)}{row.recovery_path && <code>{row.recovery_path}</code>}</div>}
    {row.items.length > 0 && <details className={styles.details}>
      <summary><ChevronRight size={13} aria-hidden="true" />{t('settings.mcp.skills.manage.checkedCount', { installed, count: row.items.length })}</summary>
      <ul>{row.items.map(item => <li key={item.name}>
        <code>{item.name}</code><span>{item.version ?? '—'}</span><span>{t(`settings.mcp.skills.manage.state.${item.state}`)}</span>
      </li>)}</ul>
    </details>}
  </li>
}
