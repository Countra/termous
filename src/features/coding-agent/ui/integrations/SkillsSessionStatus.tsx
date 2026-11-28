import { Button } from 'antd'
import { ArrowDownToLine, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SkillSessionTarget } from '#common/contracts'
import type { useCodingAgentSkillsStatus } from '../../model/useCodingAgentSkillsStatus'
import { SkillChangeFeedback } from '#shared/skill-installation'
import { SkillSessionItemStatus } from './SkillSessionItemStatus'
import styles from './CodingAgentIntegrations.module.scss'

interface Props {
  skills: ReturnType<typeof useCodingAgentSkillsStatus>
  target: SkillSessionTarget
  stateLabel: string
  tone: 'positive' | 'attention' | 'muted'
}

export function SkillsSessionStatus({ skills, target, stateLabel, tone }: Props) {
  const { t } = useTranslation()
  const { row, items, error, checking, refresh, change, canInstall, canUpdate, hasConflicts, canRemember } = skills
  const busy = Boolean(change.busy)
  const hasInstalled = items.some(item => item.state !== 'missing' && item.state !== 'unavailable')

  function execute(action: 'apply' | 'review' | 'remember') {
    if (row) void change.execute(row.id, { session: target }, action)
  }

  return <>
    <div className={styles['pane-body']}>
      <dl className={styles.fields}>
        <dt>{t('codingAgent.integrations.installationStatus')}</dt>
        <dd><span role="status" className={styles.status} data-tone={tone}>{stateLabel}</span></dd>
        {row && <>
          <dt>{t('codingAgent.integrations.installationPath')}</dt>
          <dd><code className={styles.path}>{row.target_directory}</code></dd>
          {(hasInstalled || row.available_version) && <>
            <dt>{t('codingAgent.integrations.versions')}</dt>
            <dd className={styles.versions}>
              {hasInstalled && <span>{t('settings.mcp.skills.manage.installedVersion', {
                version: row.installed_version ?? t('settings.mcp.skills.manage.unknownVersion'),
              })}</span>}
              {row.available_version && <span>{t('settings.mcp.skills.manage.availableVersion', { version: row.available_version })}</span>}
            </dd>
          </>}
        </>}
      </dl>
      {items.length > 0 && <ul className={styles.list}>
        {items.map(item => <li key={item.name}>
          <code>{item.name}</code>
          <SkillSessionItemStatus state={item.state} discovery={item.discovery} />
        </li>)}
      </ul>}
      {row?.recovery_path && <code className={styles.path}>{row.recovery_path}</code>}
      <SkillChangeFeedback result={change.result} error={change.error ?? error} />
    </div>
    <div className={styles['pane-footer']}>
      <Button type="text" size="small" icon={<RefreshCw size={14} aria-hidden="true" />}
        aria-label={t('codingAgent.integrations.skillsRefresh')} aria-busy={checking} disabled={busy}
        loading={checking} onClick={refresh}>
        {t('codingAgent.integrations.recheck')}
      </Button>
      {(canUpdate || canInstall || hasConflicts || canRemember) && <div className={styles.actions}>
        {canRemember && <Button size="small" disabled={busy} onClick={() => execute('remember')}>{t('settings.mcp.skills.manage.remember')}</Button>}
        {hasConflicts && <Button size="small" disabled={busy} onClick={() => execute('review')}>{t('settings.mcp.skills.manage.review')}</Button>}
        {(canUpdate || canInstall) && <Button size="small" type="primary" loading={busy} icon={<ArrowDownToLine size={13} aria-hidden="true" />}
          onClick={() => execute('apply')}>{t(canUpdate ? 'settings.mcp.skills.manage.update' : 'settings.mcp.skills.install')}</Button>}
      </div>}
    </div>
  </>
}
