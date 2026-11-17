import type { KeyboardEvent } from 'react'
import { Check, Hand, RotateCcw, ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentApprovalPreset } from '#common/coding-agent'
import styles from './CodingAgentPermissions.module.scss'

export function CodingAgentPermissionIcon({ preset, size = 16 }: { preset?: string; size?: number }) {
  const Icon = preset === 'ask' ? Hand : preset === 'auto' ? ShieldCheck : preset === 'full' ? ShieldAlert : ShieldQuestion
  return <Icon size={size} aria-hidden="true" />
}

export function CodingAgentPermissionPresets({ presets, selected, disabled, fullAccessEnabled = true, variant = 'menu', onSelect, onInherit }: {
  presets: CodingAgentApprovalPreset[]; selected?: string; disabled: boolean; fullAccessEnabled?: boolean; variant?: 'menu' | 'settings'; onSelect: (preset: CodingAgentApprovalPreset) => void; onInherit?: () => void
}) {
  const { t } = useTranslation()
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const index = buttons.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
  return <div className={styles.choices} data-variant={variant} role="group" aria-label={t('codingAgent.approvalMenu')} onKeyDown={navigate}>
    {onInherit && <button type="button" className={styles.choice} disabled={disabled} aria-pressed={selected === 'inherit'} aria-label={t('codingAgent.inherit')} onClick={onInherit}>
      <RotateCcw size={16} aria-hidden="true" />
      <span className={styles.description}><b>{t('codingAgent.inherit')}</b><small>{t('codingAgent.inheritPermissionsHint')}</small></span>
      {selected === 'inherit' && <Check size={16} aria-hidden="true" />}
    </button>}
    {presets.map((preset) => <button key={preset.id} type="button" className={styles.choice} data-full-access={preset.id === 'full'}
      disabled={disabled || !preset.available || preset.id === 'full' && !fullAccessEnabled} aria-pressed={selected === preset.id} aria-label={t(`codingAgent.preset_${preset.id}`, { defaultValue: preset.id })}
      onClick={() => onSelect(preset)}>
      <CodingAgentPermissionIcon preset={preset.id} />
      <span className={styles.description}><b>{t(`codingAgent.preset_${preset.id}`, { defaultValue: preset.id })}</b><small>{t(`codingAgent.preset_${preset.id}Hint`, { defaultValue: '' })}</small>
        {!preset.available && <small className={styles.reason}>{preset.reason || t('codingAgent.presetUnavailable')}</small>}
        {preset.available && preset.id === 'full' && !fullAccessEnabled && <small className={styles.reason}>{t('codingAgent.fullAccessModeDisabled')}</small>}
      </span>
      {selected === preset.id && <Check size={16} aria-hidden="true" />}
    </button>)}
  </div>
}
