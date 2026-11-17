import { useState } from 'react'
import { Alert, Button, Modal, Tabs } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentOptions, CodingAgentSession, CodingAgentSettings, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'
import { CodingAgentPermissionSettings } from './CodingAgentPermissionSettings'
import { CodingAgentContextSettings } from './CodingAgentContextSettings'
import { CodingAgentPermissionAvailability } from './CodingAgentPermissionAvailability'
import { CodingAgentGoalSettings } from './CodingAgentGoalSettings'
import { fullAccessModeEnabled, selectsFullAccess } from '../model/permissionPresets'
import styles from './CodingAgentControls.module.scss'

export type CodingAgentSettingsTab = 'general' | 'session' | 'defaults' | 'advanced'

export function CodingAgentSettingsDialog({ saved, connection, context, contextError, loading, retry, session, busy, save, apply, close, initialTab = 'general' }: {
  saved: CodingAgentSettings; connection: CodingAgentConnection; context?: CodingAgentSettingsContext; contextError?: string; loading: boolean; retry: () => void; session?: CodingAgentSession; busy: boolean
  initialTab?: CodingAgentSettingsTab
  save: (patch: CodingAgentSettingsPatch) => Promise<void>; apply: (options: CodingAgentOptions) => Promise<void>; close: () => void
}) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<string>(initialTab === 'session' && !session ? 'general' : initialTab)
  const [window, setWindow] = useState<number | null>(saved.codex?.context.window ?? null)
  const [limit, setLimit] = useState<number | null>(saved.codex?.context.compact_limit ?? null)
  const [defaults, setDefaults] = useState<CodingAgentOptions>(saved.codex?.defaults ?? {})
  const [overrides, setOverrides] = useState<CodingAgentOptions>({})
  const [error, setError] = useState(''), [message, setMessage] = useState(''), [saving, setSaving] = useState(false)
  const valid = [window, limit].every((value) => value === null || Number.isSafeInteger(value) && value > 0)
  const access = session?.execution_settings?.access
  const fullAccessEnabled = fullAccessModeEnabled(saved)
  const canApply = session?.loaded && session.input_allowed !== false && !session.compacting && connection.state === 'connected'
  // 关闭入口后不能提交先前选中的草稿；已保存的默认权限及现有会话不被开关改写。
  const blockedDraft = !fullAccessEnabled && (tab === 'session' && selectsFullAccess(overrides) || tab === 'defaults' && selectsFullAccess(defaults) && !selectsFullAccess(saved.codex?.defaults ?? {}))
  const cannotSubmit = saving || busy || blockedDraft || (tab === 'session' ? !canApply || !Object.values(overrides).some(Boolean) : tab === 'advanced' && !valid)
  async function submit() {
    if (tab === 'general' || cannotSubmit) return
    setSaving(true); setError(''); setMessage('')
    try {
      if (tab === 'session') { await apply(overrides); setOverrides({}); setMessage(t('codingAgent.settingsSubmitted')) }
      else { await save({ codex: tab === 'defaults' ? { defaults } : { context: { window: window ?? undefined, compact_limit: limit ?? undefined } } }); setMessage(t(tab === 'advanced' ? 'codingAgent.savedNextConnection' : 'codingAgent.savedNewSessions')) }
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setSaving(false) }
  }
  return <Modal open title={t('codingAgent.settingsTitle')} width={640} onCancel={close} footer={null} destroyOnHidden>
    <Tabs activeKey={tab} onChange={(value) => { setTab(value); setMessage('') }} items={[{ key: 'general', label: t('codingAgent.generalSettings') }, { key: 'session', label: t('codingAgent.currentSession'), disabled: !session }, { key: 'defaults', label: t('codingAgent.newSessionDefaults') }, { key: 'advanced', label: t('codingAgent.contextSettings') }]} />
    <div className={styles['settings-section']}>
      {contextError && <Alert type="warning" title={contextError} action={<Button size="small" onClick={retry}>{t('codingAgent.retry')}</Button>} />}
      {loading && <small>{t('codingAgent.loading')}</small>}
      <div hidden={tab !== 'general'}><CodingAgentPermissionAvailability saved={saved} context={context} busy={busy || saving} save={save} /><CodingAgentGoalSettings saved={saved} busy={busy || saving} save={save} /></div>
      {tab === 'session' && <>
        <p>{t('codingAgent.currentPermissionHint')}</p>
        <dl><dt>{t('codingAgent.model')}</dt><dd>{session?.execution_settings?.model || session?.model || t('codingAgent.nativeValueUnavailable')}</dd><dt>{t('codingAgent.effort')}</dt><dd>{session?.execution_settings?.effort == null ? t('codingAgent.nativeValueUnavailable') : session.execution_settings.effort || t('codingAgent.nativeNoEffort')}</dd><dt>{t('codingAgent.mode')}</dt><dd>{session?.execution_settings?.mode || t('codingAgent.nativeValueUnavailable')}</dd></dl>
        <CodingAgentPermissionSettings value={overrides} context={context} scope="session" native={access ?? session?.execution_settings} disabled={!canApply || saving || busy} fullAccessEnabled={fullAccessEnabled} change={(value) => { setOverrides(value); setMessage('') }} />
        <small>{t('codingAgent.nativeNextTurn')}</small>
      </>}
      {tab === 'defaults' && <>
        <p>{t('codingAgent.defaultsHint')}</p>
        {!context && <small>{t('codingAgent.connectForPermissions')}</small>}
        <CodingAgentPermissionSettings value={defaults} context={context} scope="defaults" native={context?.native_permissions} disabled={saving || busy} fullAccessEnabled={fullAccessEnabled} change={(value) => { setDefaults(value); setMessage('') }} />
        <small>{t('codingAgent.nativeDefaultsHint')}</small>
        <Button disabled={saving || busy} onClick={() => { setDefaults({}); setMessage('') }}>{t('codingAgent.resetInherit')}</Button>
      </>}
      {tab === 'advanced' && <CodingAgentContextSettings connection={connection} context={context} usage={session?.usage} window={window} limit={limit} valid={valid} setWindow={setWindow} setLimit={setLimit} />}
      {blockedDraft && <Alert type="info" title={t('codingAgent.fullAccessModeDisabled')} />}
      {context?.warnings.map((warning) => <Alert key={warning} type="info" title={warning} />)}
      {error && <Alert type="error" title={error} />}
      {message && <Alert type="success" title={message} />}
      <div className={styles['settings-footer']}><Button onClick={close}>{t(tab === 'general' ? 'codingAgent.closeSettings' : 'codingAgent.cancel')}</Button>{tab !== 'general' && <Button type="primary" loading={saving} disabled={cannotSubmit} onClick={() => void submit()}>{t(tab === 'session' ? 'codingAgent.applySession' : 'codingAgent.save')}</Button>}</div>
    </div>
  </Modal>
}
