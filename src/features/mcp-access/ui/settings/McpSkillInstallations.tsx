import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Alert, Button, Spin, Tooltip } from 'antd'
import { Download, PackageOpen, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SkillInstallation, SkillInstallError } from '#common/contracts'
import { SkillChangeFeedback, SkillChangeReview, useSkillChanges } from '#shared/skill-installation'
import { getSkillInstallGateway } from '../../api/skillInstallGateway'
import { McpSkillInstallDialog } from './McpSkillInstallDialog'
import { McpSkillInstallationRow } from './McpSkillInstallationRow'
import settings from '../McpSettingsPanel.module.scss'
import styles from './McpSkillInstallations.module.scss'

export function McpSkillInstallations() {
  const { t } = useTranslation()
  const headingId = useId()
  const bridge = getSkillInstallGateway() ?? undefined
  const management = bridge?.management
  const installButton = useRef<HTMLButtonElement | HTMLAnchorElement>(null)
  const [installer, setInstaller] = useState<'open' | 'closing' | null>(null)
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
      if (response.ok) {
        setRows(response.value)
        setError(undefined)
      } else {
        setError(response.error)
      }
    }, () => {
      if (active) setError('io_error')
    }).finally(() => {
      if (active) setChecking(false)
    })
    return () => { active = false }
  }, [management, revision])

  const showEmpty = !management || (rows?.length === 0 && !error)
  const initialCheck = Boolean(management && !rows && checking && !error)
  return <section className={`${settings.surface} ${styles.installations}`} aria-labelledby={headingId}>
    <header className={`${settings['section-header']} ${styles.header}`} data-empty={showEmpty}>
      <h2 id={headingId}>{t('settings.mcp.skills.manage.title')}</h2>
      {management && <span className={styles.refresh}>
        <Tooltip title={t('settings.mcp.skills.manage.check')} trigger={['hover', 'focus']}>
          <Button icon={<RefreshCw size={15} />} loading={checking && !initialCheck}
            disabled={initialCheck || Boolean(change.busy)} aria-label={t('settings.mcp.skills.manage.check')}
            onClick={refresh} />
        </Tooltip>
      </span>}
      <div className={styles['install-control']} data-empty={showEmpty}>
        {showEmpty && <div className={styles['empty-intro']}>
          <span className={styles['empty-icon']} aria-hidden="true"><PackageOpen size={22} /></span>
          <div>
            <strong>{t(management ? 'settings.mcp.skills.manage.empty' : 'settings.mcp.skills.manage.historyUnavailable')}</strong>
            <p>{t(!bridge ? 'settings.mcp.skills.desktopOnly' : management ? 'settings.mcp.skills.manage.emptyHint' : 'settings.mcp.skills.manage.historyUnsupported')}</p>
          </div>
        </div>}
        <Tooltip title={bridge ? undefined : t('settings.mcp.skills.desktopOnly')}>
          <span className={styles['install-trigger']} data-tour="settings-skills-install">
            <Button ref={installButton} type="primary" icon={<Download size={15} />} disabled={!bridge || Boolean(change.busy)}
              onClick={() => setInstaller('open')}>
              {t('settings.mcp.skills.install')}
            </Button>
          </span>
        </Tooltip>
      </div>
    </header>
    <SkillChangeFeedback result={change.result} error={change.error} />
    {error && <Alert type="error" showIcon title={t('settings.mcp.skills.manage.historyFailed')}
      description={t(`settings.mcp.skills.errors.${error}`)} />}
    {initialCheck && <div className={styles.loading} role="status">
      <span aria-hidden="true"><Spin size="small" /></span>
      {t('settings.mcp.skills.manage.checking')}
    </div>}
    {management && rows && rows.length > 0 && <ul className={styles.rows} role="list" aria-busy={checking}>
      {rows.map(row => <McpSkillInstallationRow key={row.id} row={row} disabled={Boolean(change.busy)} busy={change.busy === row.id}
        onAction={action => {
          if (action === 'relocate') void change.relocate(row.id)
          else void change.execute(row.id, { installation_id: row.id }, action === 'review' ? 'review' : 'apply')
        }} />)}
    </ul>}
    {installer && bridge && <McpSkillInstallDialog gateway={bridge} open={installer === 'open'} onChanged={refresh}
      onClose={() => setInstaller('closing')} afterClose={() => {
        setInstaller(null)
        installButton.current?.focus()
      }} />}
    <SkillChangeReview plan={change.plan} onApply={replace => void change.applyReview(replace)} onClose={change.closeReview} />
  </section>
}
