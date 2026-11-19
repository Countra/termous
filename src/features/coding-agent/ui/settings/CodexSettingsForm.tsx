import { useId, useRef, useState } from 'react'
import { Alert, Button, Switch, theme } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSettings, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { useSettingsEditor } from '#entities/settings'
import { CodingAgentContextSettings } from './CodingAgentContextSettings'
import { CodingAgentGoalSettings } from './CodingAgentGoalSettings'
import { CodingAgentInstallationSettings } from './CodingAgentInstallationSettings'
import { CodingAgentPermissionAvailability } from './CodingAgentPermissionAvailability'
import { CodingAgentPermissionSettings } from './CodingAgentPermissionSettings'
import type { useCodingAgentInstallations } from '../../model/useCodingAgentInstallations'
import { CodingAgentSettingsNavigation } from './CodingAgentSettingsNavigation'
import { codexSettingsTabIds, codexSettingsTabs, type CodexSettingsTab } from './settingsTabs'
import { useCodingAgentSettingsEditor } from './useCodingAgentSettingsEditor'
import styles from './CodingAgentSettings.module.scss'
import formStyles from './CodingAgentSettingsForms.module.scss'

export function CodexSettingsForm({ api, saved, connection, detection, context, contextError, loading, retry, save }: {
  api: CodingAgentGateway
  saved: CodingAgentSettings
  connection: CodingAgentConnection
  detection: ReturnType<typeof useCodingAgentInstallations>
  context?: CodingAgentSettingsContext
  contextError?: string
  loading: boolean
  retry: () => void
  save: (patch: CodingAgentSettingsPatch) => Promise<CodingAgentSettings>
}) {
  const { t } = useTranslation()
  const id = useId()
  const scroll = useRef<HTMLDivElement>(null)
  const { token } = theme.useToken()
  const editor = useCodingAgentSettingsEditor({ saved, save })
  const [tab, setTab] = useState<CodexSettingsTab>('installation')
  const { pending, disabled } = editor
  useSettingsEditor({ dirty: editor.hasChanges, busy: pending, saving: pending,
    invalid: !editor.valid || editor.invalidExecutable || editor.blockedDraft, save: () => void editor.submit(), reset: editor.reset })
  const showContext = tab === 'general' || tab === 'defaults' || tab === 'advanced'

  function select(next: CodexSettingsTab) {
    if (tab === next) return
    setTab(next)
    if (scroll.current) scroll.current.scrollTop = 0
  }

  return <div className={styles.editor} data-motion={token.motion}>
    <CodingAgentSettingsNavigation id={id} tabs={codexSettingsTabIds} definitions={codexSettingsTabs} tab={tab} select={select} />
    <div ref={scroll} className={styles.content}>
      {codexSettingsTabIds.filter(key => key !== tab).map(key => <div key={key} hidden role="tabpanel"
        id={`${id}-${key}-panel`} aria-labelledby={`${id}-${key}`} />)}
      <div key={tab} className={styles.pane} id={`${id}-${tab}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} tabIndex={0}>
        {editor.error && <Alert type="error" showIcon title={editor.error} />}
        {!editor.valid && <Alert type="error" showIcon title={t('codingAgent.contextInvalid')} />}
        {editor.invalidExecutable && <Alert type="error" showIcon title={t('codingAgent.invalidExecutable')} />}
        {editor.blockedDraft && <Alert type="error" showIcon title={t('codingAgent.fullAccessDraftBlocked')} />}
        {showContext && contextError && <Alert type="warning" showIcon title={contextError} action={<Button size="small" disabled={loading} onClick={retry}>{t('codingAgent.retry')}</Button>} />}
        {showContext && loading && !context && <span className={formStyles.hint} role="status">{t('codingAgent.loading')}</span>}
        {tab === 'installation' && <CodingAgentInstallationSettings api={api} savedExecutable={saved.executable} savedDetection={detection}
          executable={editor.executable} installationId={editor.installationId} disabled={disabled} change={editor.setInstallation} />}
        {tab === 'general' && <>
          <CodingAgentPermissionAvailability enabled={editor.fullAccessEnabled} context={context} disabled={disabled} change={editor.setFullAccessEnabled} />
          <CodingAgentGoalSettings budget={editor.budget} disabled={disabled} change={editor.setBudget} />
        </>}
        {tab === 'defaults' && <section className={formStyles.section}>
          <p className={formStyles.hint}>{t(context ? 'codingAgent.defaultsHint' : 'codingAgent.connectForPermissions')}</p>
          <CodingAgentPermissionSettings value={editor.defaults} context={context} scope="defaults" native={context?.native_permissions}
            disabled={disabled} fullAccessEnabled={editor.fullAccessEnabled} change={editor.setDefaults} />
        </section>}
        {tab === 'advanced' && <CodingAgentContextSettings connection={connection} context={context} window={editor.window}
          limit={editor.limit} disabled={disabled} setWindow={editor.setWindow} setLimit={editor.setLimit} />}
        {tab === 'display' && <div className={formStyles.panel}><div className={formStyles.row}>
          <label htmlFor={`${id}-reasoning`}>{t('codingAgent.showReasoningSummaries')}</label>
          <Switch id={`${id}-reasoning`} checked={editor.showReasoningSummaries} disabled={disabled} onChange={editor.setShowReasoningSummaries} />
        </div></div>}
        {showContext && context?.warnings.map(warning => <Alert key={warning} type="info" showIcon title={warning} />)}
      </div>
    </div>
  </div>
}
