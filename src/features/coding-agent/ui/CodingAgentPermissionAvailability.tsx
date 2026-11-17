import { useId, useRef, useState } from 'react'
import { Alert, Switch } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSettings, CodingAgentSettingsContext, CodingAgentSettingsPatch } from '#common/coding-agent'
import { fullAccessModeEnabled } from '../model/permissionPresets'
import styles from './CodingAgentPermissions.module.scss'

export function CodingAgentPermissionAvailability({ saved, context, busy, save }: {
  saved: CodingAgentSettings; context?: CodingAgentSettingsContext; busy: boolean; save: (patch: CodingAgentSettingsPatch) => Promise<void>
}) {
  const { t } = useTranslation(), id = useId()
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const submitting = useRef(false)
  const enabled = fullAccessModeEnabled(saved)
  const full = context?.presets.find((preset) => preset.id === 'full')
  const unavailable = full?.available === false
  async function change(checked: boolean) {
    if (submitting.current || busy || checked && unavailable) return
    submitting.current = true; setSaving(true); setError('')
    try { await save({ codex: { mode_availability: { full_access: checked } } }) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { submitting.current = false; setSaving(false) }
  }
  return <section className={styles.availability} aria-label={t('codingAgent.permissionsHeading')}>
    <h3>{t('codingAgent.permissionsHeading')}</h3>
    <div className={styles['availability-card']}>
      <div className={styles['availability-row']}>
        <div><strong>{t('codingAgent.defaultPermissions')}</strong><p id={`${id}-default`}>{t('codingAgent.defaultPermissionsHint')}</p></div>
        <Switch checked disabled aria-label={t('codingAgent.defaultPermissions')} aria-describedby={`${id}-default`} />
      </div>
      <div className={styles['availability-row']}>
        <div><strong>{t('codingAgent.fullAccess')}</strong><p id={`${id}-full`}>{t('codingAgent.fullAccessAvailabilityHint')}</p></div>
        <Switch checked={enabled} loading={saving} disabled={busy || saving || !enabled && unavailable} aria-label={t('codingAgent.fullAccess')} aria-describedby={`${id}-full`} onChange={(checked) => void change(checked)} />
      </div>
    </div>
    <p>{t('codingAgent.modeAvailabilityScope')}</p>
    {unavailable && <p>{full.reason || t('codingAgent.presetUnavailable')}</p>}
    {error && <Alert type="error" title={error} />}
  </section>
}
