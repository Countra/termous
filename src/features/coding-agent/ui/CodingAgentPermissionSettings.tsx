import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentAccessSettings, CodingAgentNativePermissionDefaults, CodingAgentOptions, CodingAgentSettingsContext } from '#common/coding-agent'
import { permissionDraftPreset, replacePermissionDraft } from '../model/permissionPresets'
import { CodingAgentPermissionPresets } from './CodingAgentPermissionPresets'
import { CodingAgentPermissionFields } from './CodingAgentPermissionFields'
import styles from './CodingAgentPermissions.module.scss'

export function CodingAgentPermissionSettings({ value, context, native, scope, disabled, fullAccessEnabled = true, change }: {
  value: CodingAgentOptions; context?: CodingAgentSettingsContext; native?: CodingAgentNativePermissionDefaults & Partial<CodingAgentAccessSettings>
  scope: 'session' | 'defaults'; disabled: boolean; fullAccessEnabled?: boolean; change: (value: CodingAgentOptions) => void
}) {
  const { t } = useTranslation()
  const presets = context?.presets ?? []
  const selected = permissionDraftPreset(value, presets, scope === 'session' ? native?.preset ?? 'unknown' : undefined)
  // 展开后由用户控制，匹配到预设或收到原生更新时不收起正在编辑的控件。
  const [advancedOpen, setAdvancedOpen] = useState(!presets.length || selected === 'custom' || selected === 'unknown')
  return <div className={styles.settings}>
    {!!presets.length && <CodingAgentPermissionPresets presets={presets} selected={selected} disabled={disabled} fullAccessEnabled={fullAccessEnabled} variant="settings" onSelect={(preset) => change(replacePermissionDraft(value, preset.options))} />}
    {selected === 'custom' && <p>{t('codingAgent.customPermissionHint')}</p>}
    <details className={styles.advanced} open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
      <summary>{t('codingAgent.advancedPermissions')}</summary>
      <div className={styles.fields}>
        <p>{t('codingAgent.permissionFieldsHint')}</p>
        <CodingAgentPermissionFields value={value} context={context} native={native} scope={scope} disabled={disabled} fullAccessEnabled={fullAccessEnabled} change={change} />
      </div>
    </details>
  </div>
}
