import { MessageSquare } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentOptions, CodingAgentSession, CodingAgentSettingsContext } from '#common/coding-agent'
import { CodingAgentPermissionSettings } from './CodingAgentPermissionSettings'
import { effortName } from '../../model/reasoning'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentSessionSummary({ session }: { session: CodingAgentSession }) {
  const { t } = useTranslation()
  const settings = session.execution_settings
  const unknown = t('codingAgent.nativeValueUnavailable')
  const effort = settings?.effort == null ? unknown : settings.effort === '' ? t('codingAgent.nativeNoEffort') : effortName(t, settings.effort)
  const mode = settings?.mode === 'plan' ? 'Plan' : settings?.mode === 'default' ? t('codingAgent.modeDefault') : settings?.mode || unknown
  return <section className={styles['session-card']} aria-label={t('codingAgent.sessionParameters')}>
    <div className={styles['session-identity']}>
      <span className={styles['session-icon']}><MessageSquare size={17} aria-hidden="true" /></span>
      <div><strong>{session.title || session.preview || t('codingAgent.untitled')}</strong><span title={session.directory}>{session.directory}</span></div>
    </div>
    <dl className={styles['session-summary']}>
      <div><dt>{t('codingAgent.model')}</dt><dd>{settings?.model || session.model || unknown}</dd></div>
      <div><dt>{t('codingAgent.effort')}</dt><dd>{effort}</dd></div>
      <div><dt>{t('codingAgent.mode')}</dt><dd>{mode}</dd></div>
    </dl>
  </section>
}

export function CodingAgentSessionPermissions({ session, context, value, disabled, canApply, fullAccessEnabled, change }: {
  session: CodingAgentSession; context?: CodingAgentSettingsContext; value: CodingAgentOptions; disabled: boolean; canApply: boolean
  fullAccessEnabled: boolean; change: (value: CodingAgentOptions) => void
}) {
  const { t } = useTranslation()
  const settings = session.execution_settings
  return <section className={styles.section}>
    <h2>{t('codingAgent.sessionPermissions')}</h2>
    <CodingAgentPermissionSettings value={value} context={context} scope="session" native={settings?.access ?? settings}
      disabled={disabled || !canApply} fullAccessEnabled={fullAccessEnabled} change={change} />
    <p className={styles.hint}>{t('codingAgent.nativeNextTurn')}</p>
  </section>
}
