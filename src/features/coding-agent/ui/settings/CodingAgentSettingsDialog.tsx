import { useId, useRef } from 'react'
import { Alert, Button, Modal, Switch, theme } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentOptions, CodingAgentSession, CodingAgentSettings, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'
import { modalSurfaceStyles } from '#shared/ui'
import { CodingAgentPermissionSettings } from './CodingAgentPermissionSettings'
import { CodingAgentContextSettings } from './CodingAgentContextSettings'
import { CodingAgentPermissionAvailability } from './CodingAgentPermissionAvailability'
import { CodingAgentGoalSettings } from './CodingAgentGoalSettings'
import { CodingAgentSettingsNavigation } from './CodingAgentSettingsNavigation'
import { CodingAgentSessionSettings } from './CodingAgentSessionSettings'
import { useCodingAgentSettingsEditor } from './useCodingAgentSettingsEditor'
import type { CodingAgentSettingsTab } from './useCodingAgentSettingsEditor'
import styles from './CodingAgentSettings.module.scss'
import formStyles from './CodingAgentSettingsForms.module.scss'

export type { CodingAgentSettingsTab } from './useCodingAgentSettingsEditor'

const headings = { general: 'generalSettings', session: 'currentSession', defaults: 'newSessionDefaults', advanced: 'contextSettings', display: 'chatDisplay' } as const
const scopes = { general: 'settingsGeneralScope', session: 'currentPermissionHint', defaults: 'defaultsHint', advanced: 'contextSettingsHint' } as const

export function CodingAgentSettingsDialog(props: {
  saved: CodingAgentSettings; connection: CodingAgentConnection; context?: CodingAgentSettingsContext; contextError?: string
  loading: boolean; retry: () => void; session?: CodingAgentSession; busy: boolean; initialTab?: CodingAgentSettingsTab
  save: (patch: CodingAgentSettingsPatch) => Promise<void>; apply: (options: CodingAgentOptions) => Promise<void>; close: () => void
}) {
  const { connection, context, contextError, loading, retry, session, close } = props
  const { t } = useTranslation(), id = useId()
  const { token } = theme.useToken(), scroll = useRef<HTMLDivElement>(null)
  const editor = useCodingAgentSettingsEditor(props)
  const { tab, pending, disabled } = editor
  function selectTab(next: CodingAgentSettingsTab) {
    if (next === tab) return
    editor.setTab(next)
    if (scroll.current) scroll.current.scrollTop = 0
  }
  function dismiss() { if (!pending) close() }
  return <Modal open centered title={t('codingAgent.settingsTitle')} width={900} rootClassName={modalSurfaceStyles.root}
    className={styles.dialog} classNames={{ container: styles.container, header: styles.header, body: styles.body }}
    onCancel={dismiss} footer={null} destroyOnHidden closable={!pending} keyboard={!pending} mask={{ closable: !pending }}>
    <div className={styles.layout} data-motion={token.motion}>
      <CodingAgentSettingsNavigation id={id} tab={tab} hasSession={!!session} select={selectTab} />
      <div className={styles.content}>
        <div ref={scroll} className={styles['settings-section']} id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} tabIndex={0}>
          <div key={`${tab}-heading`} className={styles['page-heading']}>
            <h2>{t(`codingAgent.${headings[tab]}`)}</h2>
            {tab !== 'display' && <p>{t(`codingAgent.${scopes[tab]}`)}</p>}
          </div>
          {tab !== 'display' && contextError && <Alert type="warning" showIcon title={contextError} action={<Button size="small" disabled={loading} onClick={retry}>{t('codingAgent.retry')}</Button>} />}
          {tab !== 'display' && loading && !context && <span className={styles['read-status']} role="status">{t('codingAgent.loading')}</span>}
          <div key={tab} className={styles.pane}>
            {tab === 'display' && <div className={formStyles.panel}><div className={formStyles.row}>
                  <label htmlFor={`${id}-reasoning`}>{t('codingAgent.showReasoningSummaries')}</label>
                  <Switch id={`${id}-reasoning`} checked={editor.showReasoningSummaries} disabled={disabled} onChange={editor.setShowReasoningSummaries} />
                </div></div>}
            {tab === 'general' && <>
              <CodingAgentPermissionAvailability enabled={editor.fullAccessEnabled} context={context} disabled={disabled} change={editor.setFullAccessEnabled} />
              <CodingAgentGoalSettings budget={editor.budget} disabled={disabled} change={editor.setBudget} />
            </>}
            {tab === 'session' && session && <CodingAgentSessionSettings session={session} context={context} value={editor.overrides}
              disabled={disabled} canApply={editor.canApply} fullAccessEnabled={editor.fullAccessEnabled} changed={editor.hasSessionChanges} change={editor.setOverrides} />}
            {tab === 'defaults' && <>
              {!context && <p className={formStyles.hint}>{t('codingAgent.connectForPermissions')}</p>}
              <CodingAgentPermissionSettings value={editor.defaults} context={context} scope="defaults" native={context?.native_permissions}
                disabled={disabled} fullAccessEnabled={editor.fullAccessEnabled} change={editor.setDefaults} />
            </>}
            {tab === 'advanced' && <CodingAgentContextSettings connection={connection} context={context} usage={session?.usage}
              window={editor.window} limit={editor.limit} disabled={disabled} setWindow={editor.setWindow} setLimit={editor.setLimit} />}
          </div>
          {!!context?.warnings.length && <div className={styles.warnings}>{context.warnings.map(warning => <Alert key={warning} type="info" showIcon title={warning} />)}</div>}
        </div>
        <footer className={styles.footer}>
          <div className={styles.feedback}>
            {editor.error && <span role="alert" className={styles.error}>{editor.error}</span>}
            {editor.blockedDraft && <span role="alert" className={styles.error}>{t('codingAgent.fullAccessDraftBlocked')}</span>}
            {editor.unavailableSession && <span role="alert" className={styles.error}>{t('codingAgent.settingsSessionUnavailable')}</span>}
            {!editor.valid && <span role="alert" className={styles.error}>{t('codingAgent.contextInvalid')}</span>}
            <span className={styles['draft-status']} role="status">{editor.hasChanges && !pending ? t('codingAgent.settingsUnsaved') : ''}</span>
          </div>
          <div className={styles['footer-actions']}>
            <Button disabled={pending} onClick={dismiss}>{t('codingAgent.cancel')}</Button>
            <Button type="primary" loading={pending && { delay: 200 }} disabled={editor.cannotSubmit} onClick={() => void editor.submit()}>{t('codingAgent.save')}</Button>
          </div>
        </footer>
      </div>
    </div>
  </Modal>
}
