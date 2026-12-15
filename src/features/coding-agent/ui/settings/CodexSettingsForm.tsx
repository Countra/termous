import { useId, useState, type KeyboardEvent } from 'react'
import { Alert, Button, Switch, Tabs } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentSettings, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { useSettingsEditor } from '#entities/settings'
import { FeedbackMessage, uiStyles } from '#shared/ui'
import { CodingAgentContextSettings } from './CodingAgentContextSettings'
import { CodingAgentGoalSettings } from './CodingAgentGoalSettings'
import { CodingAgentInstallationSettings } from './CodingAgentInstallationSettings'
import { CodingAgentPermissionAvailability } from './CodingAgentPermissionAvailability'
import { CodingAgentPermissionSettings } from './CodingAgentPermissionSettings'
import type { useCodingAgentInstallations } from '../../model/useCodingAgentInstallations'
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
  const editor = useCodingAgentSettingsEditor({ saved, save })
  const [tab, setTab] = useState<CodexSettingsTab>('installation')
  const { pending, disabled } = editor
  useSettingsEditor({ dirty: editor.hasChanges, busy: pending, saving: pending,
    invalid: !editor.valid || editor.invalidExecutable || editor.blockedDraft, save: () => void editor.submit(), reset: editor.reset })
  const showContext = tab === 'general' || tab === 'defaults' || tab === 'advanced'

  function activateTabByKey(event: KeyboardEvent<HTMLDivElement>) {
    const { key, target } = event
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return
    if (!(target instanceof HTMLElement) || target.getAttribute('role') !== 'tab') return
    const header = target.closest(`.${styles['tab-header']}`)
    if (!header) return
    const tabs = [...header.querySelectorAll<HTMLElement>('[role="tab"]')]
    const current = tabs.indexOf(target)
    if (current < 0) return
    const step = key === 'ArrowLeft' ? -1 : 1
    const next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : (current + step + tabs.length) % tabs.length

    // 保留原有的方向键立即切换行为，其他键交由 Tabs 处理。
    event.preventDefault()
    event.stopPropagation()
    tabs[next].focus()
    tabs[next].click()
  }

  const content = <div className={styles.content}>
    <div className={styles.pane}>
      {editor.error && <FeedbackMessage type="error" title={t('codingAgent.diagnostic.operations.settings_global')} description={editor.error} />}
      {!editor.valid && <Alert type="error" showIcon title={t('codingAgent.contextInvalid')} />}
      {editor.invalidExecutable && <Alert type="error" showIcon title={t('codingAgent.invalidExecutable')} />}
      {editor.blockedDraft && <Alert type="error" showIcon title={t('codingAgent.fullAccessDraftBlocked')} />}
      {showContext && contextError && <FeedbackMessage type="warning" title={t('codingAgent.diagnostic.operations.settings_read')} description={contextError}
        action={<Button size="small" disabled={loading} onClick={retry}>{t('codingAgent.diagnostic.retryRead')}</Button>} />}
      {showContext && loading && !context && <span className={formStyles.hint} role="status">{t('codingAgent.loading')}</span>}
      {tab === 'installation' && <CodingAgentInstallationSettings api={api} savedExecutable={saved.executable} savedDetection={detection}
        executable={editor.executable} installationId={editor.installationId} disabled={disabled} change={editor.setInstallation} />}
      {tab === 'general' && <>
        <CodingAgentPermissionAvailability enabled={editor.fullAccessEnabled} context={context} disabled={disabled} change={editor.setFullAccessEnabled} />
        <CodingAgentGoalSettings budget={editor.budget} disabled={disabled} change={editor.setBudget} />
      </>}
      {tab === 'defaults' && <section className={formStyles.section}>
        <p className={formStyles.hint}>
          {t(editor.defaults === undefined ? 'codingAgent.preferAutoHint' : context ? 'codingAgent.defaultsHint' : 'codingAgent.connectForPermissions')}
          {editor.defaults !== undefined && !context?.presets.some(p => p.id === 'auto' && p.available) &&
            <Button type="link" size="small" disabled={disabled} onClick={() => editor.setDefaults(undefined)}>{t('codingAgent.restorePermissionPreference')}</Button>}
        </p>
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

  return <Tabs id={id} role="group" aria-label={t('codingAgent.settingsTitle')} className={`${styles.editor} ${uiStyles['compact-line-tabs']}`}
    classNames={{ header: styles['tab-header'], body: styles['tab-body'], content: styles['tab-panels'] }}
    activeKey={tab} onChange={key => setTab(key as CodexSettingsTab)} onKeyDownCapture={activateTabByKey}
    items={codexSettingsTabIds.map(key => {
      const { label, icon: Icon } = codexSettingsTabs[key]
      return {
        key,
        label: <span className={styles['tab-label']}><Icon size={14} aria-hidden="true" />{t(`codingAgent.${label}`)}</span>,
        forceRender: true,
        children: key === tab ? content : undefined,
      }
    })} />
}
