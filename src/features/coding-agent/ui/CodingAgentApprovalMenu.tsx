import { useRef, useState } from 'react'
import { Button, Popover } from 'antd'
import type { GetRef } from 'antd'
import { ChevronDown, Settings2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentAccessSettings, CodingAgentOptions, CodingAgentSettingsContext } from '#common/coding-agent'
import { CodingAgentPermissionIcon, CodingAgentPermissionPresets } from './CodingAgentPermissionPresets'
import styles from './CodingAgentPermissions.module.scss'

export function CodingAgentApprovalMenu({ access, context, disabled, fullAccessEnabled = true, apply, settings }: { access?: CodingAgentAccessSettings; context?: CodingAgentSettingsContext; disabled: boolean; fullAccessEnabled?: boolean; apply: (options: CodingAgentOptions) => Promise<void>; settings: () => void }) {
  const { t } = useTranslation(), [open, setOpen] = useState(false), [saving, setSaving] = useState(false)
  const trigger = useRef<GetRef<typeof Button>>(null), content = useRef<HTMLDivElement>(null), submitting = useRef(false)
  const selected = access?.preset || 'unknown'
  async function select(options: CodingAgentOptions) {
    if (submitting.current || disabled) return
    submitting.current = true
    setSaving(true)
    try {
      await apply(options)
      const restoreFocus = content.current?.contains(document.activeElement)
      setOpen(false)
      if (restoreFocus) trigger.current?.focus()
    }
    catch { /* 保留原生拒绝信息，不自动降级权限。 */ }
    finally { submitting.current = false; setSaving(false) }
  }
  return <Popover trigger="click" placement="topLeft" open={open} onOpenChange={setOpen} afterOpenChange={(visible) => {
    if (visible) (content.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:not(:disabled)') ?? content.current?.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus()
  }} content={<div ref={content} className={styles.menu} role="dialog" aria-label={t('codingAgent.approvalMenu')} onKeyDown={(event) => {
    if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); trigger.current?.focus() }
  }}>
    <h3 className={styles.heading}>{t('codingAgent.approvalQuestion')}</h3>
    {context && <CodingAgentPermissionPresets presets={context.presets} selected={selected} disabled={disabled || saving} fullAccessEnabled={fullAccessEnabled} onSelect={(preset) => {
      if (selected === preset.id) { setOpen(false); trigger.current?.focus() }
      else void select(preset.options)
    }} />}
    {selected === 'custom' && <p className={styles.notice}>{t('codingAgent.customPermissionHint')}</p>}
    {selected === 'full' && !fullAccessEnabled && <p className={styles.notice}>{t('codingAgent.fullAccessStillActive')}</p>}
    {(!context || !context.presets.length) && <p className={styles.notice}>{t('codingAgent.permissionsUnavailable')}</p>}
    <div className={styles.footer}><span>{t('codingAgent.presetScope')}</span><Button type="text" size="small" icon={<Settings2 size={14} aria-hidden="true" />} onClick={() => { setOpen(false); settings() }}>{t('codingAgent.permissionSettings')}</Button></div>
  </div>}>
    <Button ref={trigger} type="text" className={styles.trigger} data-full-access={selected === 'full'} loading={saving} aria-label={t('codingAgent.approvalMenu')} aria-expanded={open} aria-haspopup="dialog"><CodingAgentPermissionIcon preset={selected} size={15} /><span>{t(`codingAgent.preset_${selected}`, { defaultValue: t('codingAgent.preset_custom') })}</span><ChevronDown size={12} aria-hidden="true" /></Button>
  </Popover>
}
