import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button, Tooltip } from 'antd'
import { Download, PackageOpen, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { SkillInstallation, SkillInstallError } from '#common/contracts'
import { SkillChangeReview, SkillOperationFeedback, useSkillChanges } from '#shared/skill-installation'
import { FeedbackMessage, FeedbackMessageScope } from '#shared/ui'
import { getSkillInstallGateway } from '../../api/skillInstallGateway'
import { McpSkillInstallDialog } from './McpSkillInstallDialog'
import { McpSkillInstallationRow } from './McpSkillInstallationRow'
import { McpSkillRemovalDialog } from './McpSkillRemovalDialog'
import settings from '../McpSettingsPanel.module.scss'
import styles from './McpSkillInstallations.module.scss'

export function McpSkillInstallations({ active = true }: { active?: boolean }) {
  const { t } = useTranslation()
  const headingId = useId()
  const bridge = getSkillInstallGateway() ?? undefined
  const management = bridge?.management
  const installButton = useRef<HTMLButtonElement | HTMLAnchorElement>(null)
  const [installer, setInstaller] = useState<'open' | 'closing' | null>(null)
  const [removal, setRemoval] = useState<{ installation: SkillInstallation; phase: 'open' | 'cancelled' | 'confirmed' }>()
  const [rows, setRows] = useState<SkillInstallation[]>()
  const [error, setError] = useState<SkillInstallError>()
  const [checking, setChecking] = useState(active && Boolean(management))
  const [revision, setRevision] = useState(0)
  const requestedRevision = useRef(0)
  const refresh = useCallback(() => {
    setError(undefined)
    setChecking(true)
    setRevision(++requestedRevision.current)
  }, [])
  const change = useSkillChanges(bridge, refresh)
  const { plan, closeReview } = change

  useEffect(() => {
    if (active) return
    if (plan) closeReview()
    setInstaller(current => current === 'open' ? 'closing' : current)
    setRemoval(current => current?.phase === 'open' ? { ...current, phase: 'cancelled' } : current)
  }, [active, plan, closeReview])

  useEffect(() => {
    if (!active || !management) {
      setChecking(false)
      setError(undefined)
      return
    }
    let mounted = true
    const isCurrent = () => mounted && revision === requestedRevision.current

    const readHistory = async () => {
      try {
        const response = await management.history()
        if (!isCurrent()) return
        if (response.ok) {
          setRows(response.value)
          setError(undefined)
        } else {
          setError(response.error)
        }
      } catch {
        if (isCurrent()) setError('io_error')
      } finally {
        if (isCurrent()) setChecking(false)
      }
    }

    setChecking(true)
    void readHistory()
    return () => { mounted = false }
  }, [active, management, revision])

  const showEmpty = !management || rows?.length === 0
  return <section className={`${settings.surface} ${styles.installations}`} aria-labelledby={headingId}>
    <header className={`${settings['section-header']} ${styles.header}`} data-empty={showEmpty}>
      <h2 id={headingId}>{t('settings.mcp.skills.manage.title')}</h2>
      {management && <span className={styles.refresh}>
        <Tooltip title={t(checking ? 'settings.mcp.skills.manage.checking' : 'settings.mcp.skills.manage.check')} trigger={['hover', 'focus']}>
          <Button icon={<RefreshCw size={15} />} loading={checking ? { delay: 150 } : false} aria-busy={checking}
            disabled={checking || Boolean(change.busy)} aria-label={t('settings.mcp.skills.manage.check')}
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
    <SkillOperationFeedback active={active} feedback={change.feedback} onDismiss={change.dismissFeedback} />
    {active && error && <FeedbackMessageScope scope={`${headingId}:history:${revision}`}>
      <FeedbackMessage type="error" placement="topRight" title={t('settings.mcp.skills.manage.historyFailed')}
        description={t(`settings.mcp.skills.errors.${error}`)} onClose={() => {
          if (revision === requestedRevision.current) setError(undefined)
        }} />
    </FeedbackMessageScope>}
    {management && rows && rows.length > 0 && <ul className={styles.rows} role="list" aria-busy={checking}>
      {rows.map(row => <McpSkillInstallationRow key={row.id} row={row} disabled={Boolean(change.busy)} busy={change.busy === row.id}
        removalAvailable={Boolean(management.remove)}
        onAction={action => {
          if (action === 'remove') setRemoval({ installation: row, phase: 'open' })
          else if (action === 'relocate') void change.relocate(row.id)
          else void change.execute(row.id, { installation_id: row.id }, action === 'review' ? 'review' : 'apply')
        }} />)}
    </ul>}
    {installer && bridge && <McpSkillInstallDialog gateway={bridge} open={active && installer === 'open'} onChanged={refresh} onFeedback={change.reportFeedback}
      onClose={() => setInstaller('closing')} afterClose={() => {
        setInstaller(null)
        if (active) installButton.current?.focus({ preventScroll: true })
      }} />}
    {active && <SkillChangeReview plan={plan} onApply={replace => void change.applyReview(replace)} onClose={closeReview} />}
    {removal && <McpSkillRemovalDialog installation={removal.installation}
      open={active && removal.phase === 'open'}
      onCancel={() => setRemoval({ ...removal, phase: 'cancelled' })}
      onConfirm={mode => {
        const { id, recorded_at } = removal.installation
        if (!active || removal.phase !== 'open' || !recorded_at) return
        setRemoval({ ...removal, phase: 'confirmed' })
        void change.remove({ installation_id: id, recorded_at, mode })
      }}
      afterClose={() => {
        setRemoval(undefined)
        if (active && removal.phase === 'confirmed') installButton.current?.focus({ preventScroll: true })
      }} />}
  </section>
}
