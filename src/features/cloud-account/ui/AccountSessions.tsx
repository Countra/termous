import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from 'antd'
import { Check, ChevronLeft, ChevronRight, Clock3, Monitor, Network, RefreshCw, ShieldMinus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CloudSessionEntry } from '#common/contracts'
import { DevicePlatformIcon, type CloudGateway } from '#entities/cloud'
import { FeedbackMessage, WorkspaceEmptyState } from '#shared/ui'
import { useCloudMFA } from '../model/useCloudMFA'
import { useCloudSessionPage } from '../model/useCloudSessionPage'
import { AccountLoading, AccountSection } from './AccountSection'
import { AccountStepUpDialog } from './AccountStepUpDialog'
import styles from './AccountSessions.module.scss'
import accountStyles from './CloudAccount.module.scss'

interface Props {
  api: CloudGateway
  generation: string
  busy: boolean
  mfa: ReturnType<typeof useCloudMFA>
  refreshRevision: number
  run: <T>(action: () => Promise<T>) => Promise<T | undefined>
}

export function AccountSessions({ api, generation, busy, mfa, refreshRevision, run }: Props) {
  const { t, i18n } = useTranslation()
  const sessions = useCloudSessionPage(api, generation, refreshRevision)
  const viewport = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState<{ api: CloudGateway; id: string }>()
  const [acknowledged, setAcknowledged] = useState<CloudGateway>()
  const selectedId = selection?.api === api ? selection.id : undefined
  const target = sessions.entries.find(({ entry }) => entry.id === selectedId)
  const loading = sessions.phase === 'loading'
  const mfaUnavailable = mfa.error || !mfa.value
  const targetAvailable = sessions.phase === 'ready' && target?.entry.state === 'active' && !target.entry.current && !target.verifying
  const formatTime = useMemo(() => ({
    full: new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium', timeStyle: 'short' }),
    compact: new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
  }), [i18n.resolvedLanguage])
  const timeLabel = t('cloud.sessionList.signedInAt')
  const ipLabel = t('cloud.sessionList.ip')
  const revokeLabel = t('cloud.revoke')
  const sessionName = (entry: CloudSessionEntry) => entry.device_name || (entry.kind === 'browser'
    ? t('cloud.sessionList.browser') : entry.device_id || t('cloud.unboundSession'))

  useEffect(() => {
    if (viewport.current) viewport.current.scrollTop = 0
  }, [sessions.pageNumber])

  return <AccountSection title={t('cloud.sessions')} icon={<Monitor size={18} />} description={t('cloud.sessionsHint')}
    extra={<Button icon={<RefreshCw size={15} aria-hidden="true" />} loading={loading} disabled={busy || loading} onClick={sessions.refresh}>{t('cloud.refreshSessions')}</Button>}>
    {acknowledged === api && <FeedbackMessage type="success" title={t('cloud.sessionList.revoked')} onClose={() => setAcknowledged(undefined)} />}
    <div className={styles.panel} data-tour="account-sessions" aria-busy={loading || undefined}>
      {sessions.phase === 'error' && <p className={styles.message} role="alert">{t('cloud.sessionsLoadFailed')}</p>}
      <div className={styles.viewport} ref={viewport} tabIndex={sessions.entries.length ? 0 : undefined} role="region" aria-label={t('cloud.sessionList.records')}>
        {sessions.entries.length > 0
          ? <ul className={styles.list} aria-label={t('cloud.sessions')}>{sessions.entries.map(({ entry, verifying }) => {
            const name = sessionName(entry)
            const created = new Date(entry.created_at)
            const date = formatTime.full.format(created)
            const address = entry.login_ip || t('cloud.sessionList.noIP')
            const currentLabel = t('cloud.currentSession')
            const state = verifying ? 'verifying' : entry.state
            const active = entry.state === 'active'
            return <li key={entry.id} className={styles.row}>
              <span className={`${accountStyles['list-icon']} ${styles.platform}`}><DevicePlatformIcon platform={entry.platform} /></span>
              <div className={styles.identity}>
                <div className={styles.heading}>
                  <strong className={styles.name} title={name}>{name}</strong>
                  {entry.current && <span className={styles.current} title={currentLabel}>
                    <Check size={12} aria-hidden="true" />
                    <span className={styles['current-label']}>{t('cloud.sessionList.currentBadge')}</span>
                  </span>}
                  {entry.client_version && <span className={styles.version} title={t('cloud.sessionList.clientVersion', { version: entry.client_version })}>
                    <span className={styles['version-text']} dir="ltr">v{entry.client_version}</span>
                  </span>}
                </div>
              </div>
              <div className={styles.metadata}>
                <span className={styles['meta-field']} title={`${timeLabel} ${date}`}>
                  <Clock3 className={styles['meta-icon']} size={12} aria-hidden="true" />
                  <span className={styles['meta-label']}>{timeLabel}</span>
                  <time className={styles['meta-value']} dateTime={entry.created_at} aria-label={date}>
                    <span className={styles['full-time']}>{date}</span>
                    <span className={styles['compact-time']}>{formatTime.compact.format(created)}</span>
                  </time>
                </span>
                <span className={styles['meta-field']} title={`${ipLabel} ${address}`}>
                  <Network className={styles['meta-icon']} size={12} aria-hidden="true" />
                  <span className={styles['meta-label']}>{ipLabel}</span>
                  <bdi className={`${styles['meta-value']} ${styles.address}`}>{address}</bdi>
                </span>
              </div>
              <div className={styles.status}>
                <span className={styles.state} data-state={state}>{t(`cloud.sessionList.states.${state}`)}</span>
                {active && !entry.current && <Button size="small" autoInsertSpace={false}
                  className={styles.revoke} classNames={{ icon: styles['revoke-icon'], content: styles['revoke-label'] }}
                  icon={<ShieldMinus size={14} aria-hidden="true" />}
                  aria-label={revokeLabel} title={revokeLabel}
                  disabled={busy || mfa.loading || mfaUnavailable || sessions.phase !== 'ready' || verifying}
                  onClick={() => { setAcknowledged(undefined); setSelection({ api, id: entry.id }) }}>{revokeLabel}</Button>}
              </div>
            </li>
          })}</ul>
          : loading ? <div className={styles.message}><AccountLoading /></div>
            : sessions.phase === 'unavailable' ? <p className={styles.message}>{t('cloud.sessionList.unavailable')}</p>
              : sessions.phase === 'ready' && <WorkspaceEmptyState className={styles.empty} icon={<Monitor size={20} />} title={t('cloud.noSessions')} />}
      </div>
      {(sessions.hasPrevious || sessions.hasNext) && <nav className={styles.pager} aria-label={t('cloud.sessionList.pagination')}>
        <span role="status">{t('cloud.sessionList.page', { page: sessions.pageNumber })}</span>
        <div className={styles['page-actions']}>
          <Button size="small" icon={<ChevronLeft size={14} aria-hidden="true" />} disabled={busy || !sessions.hasPrevious} onClick={() => sessions.move('previous')}>{t('cloud.devicePrevious')}</Button>
          <Button size="small" icon={<ChevronRight size={14} aria-hidden="true" />} iconPlacement="end" disabled={busy || !sessions.hasNext} onClick={() => sessions.move('next')}>{t('cloud.deviceNext')}</Button>
        </div>
      </nav>}
    </div>
    {selectedId && <AccountStepUpDialog key={selectedId} api={api} generation={generation} mfa={mfa.value}
      loading={mfa.loading || loading} unavailable={mfaUnavailable || !targetAvailable} busy={busy} run={run} accept={mfa.accept} reload={mfa.reload}
      onUncertain={sessions.refresh} onClose={() => setSelection(undefined)} title={t('cloud.revokeSession')}
      description={t(targetAvailable || loading ? 'cloud.revokeSessionHint' : 'cloud.errors.session_state_changed')} danger
      confirmation={{
        icon: <ShieldMinus size={18} />,
        subject: target && <div className={styles.subject}>
          <DevicePlatformIcon platform={target.entry.platform} size={16} decorative />
          <strong>{sessionName(target.entry)}</strong>
        </div>,
        label: t('cloud.revoke'),
        verifyLabel: t('cloud.sessionList.verifyToRevoke'),
      }}
      action={async () => {
        if (!sessions.canRevoke(selectedId)) throw new Error('session_state_changed')
        await api.revokeSession(generation, selectedId)
        if (sessions.acknowledgeRevocation(selectedId)) setAcknowledged(api)
      }} />}
  </AccountSection>
}
