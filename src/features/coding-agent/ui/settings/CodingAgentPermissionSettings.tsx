import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DisclosureSummary } from '#shared/ui'
import type { CodingAgentAccessSettings, CodingAgentNativePermissionDefaults, CodingAgentOptions, CodingAgentSettingsContext } from '#common/coding-agent'
import { permissionDraftPreset, replacePermissionDraft } from '../../model/permissionPresets'
import { CodingAgentPermissionPresets } from '../CodingAgentPermissionPresets'
import { CodingAgentPermissionFields } from './CodingAgentPermissionFields'
import styles from './CodingAgentSettingsForms.module.scss'

type Props = {
  context?: CodingAgentSettingsContext; native?: CodingAgentNativePermissionDefaults & Partial<CodingAgentAccessSettings>
  disabled: boolean; fullAccessEnabled?: boolean
} & (
  | { scope: 'session'; value: CodingAgentOptions; change: (value: CodingAgentOptions) => void }
  | { scope: 'defaults'; value?: CodingAgentOptions; change: (value: CodingAgentOptions | undefined) => void }
)

export function CodingAgentPermissionSettings({ value: draft, context, native, scope, disabled, fullAccessEnabled = true, change }: Props) {
  const { t } = useTranslation()
  const presets = context?.presets ?? []
  // 自动策略仅预览当前能力，创建时由 Core 按实际工作目录确定可用预设。
  const value = draft ?? presets.find(p => p.id === 'auto' && p.available)?.options
    ?? presets.find(p => p.id === 'ask' && p.available)?.options ?? {}
  const selected = draft === undefined ? 'auto' : permissionDraftPreset(draft, presets, scope === 'session' ? native?.preset ?? 'unknown' : 'inherit')
  // 展开后由用户控制，匹配到预设或收到原生更新时不收起正在编辑的控件。
  const [advancedOpen, setAdvancedOpen] = useState(!presets.length || selected === 'custom' || selected === 'unknown')
  return <div className={styles.section}>
    {(scope === 'defaults' || !!presets.length) && <CodingAgentPermissionPresets presets={presets} selected={selected} disabled={disabled} fullAccessEnabled={fullAccessEnabled} variant="settings"
      onSelect={(preset) => {
        if (scope === 'defaults' && preset.id === 'auto') {
          if (selected !== 'auto') change(undefined)
          return
        }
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
