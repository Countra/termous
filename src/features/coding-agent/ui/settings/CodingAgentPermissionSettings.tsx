import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DisclosureSummary } from '#shared/ui'
import type { CodingAgentAccessSettings, CodingAgentNativePermissionDefaults, CodingAgentOptions, CodingAgentSettingsContext } from '#common/coding-agent'
import { permissionDraftPreset, replacePermissionDraft } from '../../model/permissionPresets'
import { CodingAgentPermissionPresets } from '../CodingAgentPermissionPresets'
import { CodingAgentPermissionFields } from './CodingAgentPermissionFields'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentPermissionSettings({ value, context, native, scope, disabled, fullAccessEnabled = true, change }: {
  value: CodingAgentOptions; context?: CodingAgentSettingsContext; native?: CodingAgentNativePermissionDefaults & Partial<CodingAgentAccessSettings>
  scope: 'session' | 'defaults'; disabled: boolean; fullAccessEnabled?: boolean; change: (value: CodingAgentOptions) => void
}) {
  const { t } = useTranslation()
  const presets = context?.presets ?? []
  // 继承只表示清除本地权限覆盖，不固化原生读取值或新增原生预设。
  const selected = permissionDraftPreset(value, presets, scope === 'session' ? native?.preset ?? 'unknown' : 'inherit')
  // 展开后由用户控制，匹配到预设或收到原生更新时不收起正在编辑的控件。
  const [advancedOpen, setAdvancedOpen] = useState(!presets.length || selected === 'custom' || selected === 'unknown')
  return <div className={styles.section}>
    {(scope === 'defaults' || !!presets.length) && <CodingAgentPermissionPresets presets={presets} selected={selected} disabled={disabled} fullAccessEnabled={fullAccessEnabled} variant="settings"
      onSelect={(preset) => {
        // 回到会话已确认的预设只撤销权限草稿，避免重置原生额外授权。
        const options = scope === 'session' && preset.id === native?.preset ? {} : preset.options
        change(replacePermissionDraft(value, options))
      }}
      onInherit={scope === 'defaults' ? () => change(replacePermissionDraft(value, {})) : undefined} />}
    <details className={styles.advanced} open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}>
      <DisclosureSummary>{t('codingAgent.advancedPermissions')}</DisclosureSummary>
      <div className={styles.fields}>
        <CodingAgentPermissionFields value={value} context={context} native={native} scope={scope} disabled={disabled} fullAccessEnabled={fullAccessEnabled} change={change} />
      </div>
    </details>
  </div>
}
