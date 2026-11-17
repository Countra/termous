import { useState } from 'react'
import { Button, Popover } from 'antd'
import { ChevronDown, Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentModel, CodingAgentOptions } from '#common/coding-agent'
import styles from './CodingAgentControls.module.scss'

export function CodingAgentModelPicker({ models, value, disabled, open, onOpenChange, apply }: {
  models: CodingAgentModel[]; value: CodingAgentOptions; disabled: boolean; open: boolean; onOpenChange: (value: boolean) => void; apply: (options: CodingAgentOptions) => Promise<void>
}) {
  const { t } = useTranslation()
  const [saving, setSaving] = useState(false)
  const current = models.find((model) => model.id === value.model)
  async function change(options: CodingAgentOptions) {
    if (saving || disabled) return
    // 重选当前项仅关闭菜单，不能把已确认的强度重置为模型默认值。
    if (options.model ? options.model === value.model : options.effort === value.effort) { onOpenChange(false); return }
    setSaving(true)
    try { await apply(options); onOpenChange(false) }
    catch { /* 调用方展示原生错误，保留菜单供修正。 */ }
    finally { setSaving(false) }
  }
  return <Popover trigger="click" placement="topRight" open={open} onOpenChange={onOpenChange} content={<div className={styles.menu}>
    <strong>{t('codingAgent.model')}</strong>
    {models.map((model) => <button key={model.id} type="button" disabled={disabled || saving} aria-pressed={model.id === value.model} onClick={() => void change({ model: model.id, effort: model.default_effort || undefined })}>
      <span>{model.name || model.id}</span>{model.id === value.model && <Check size={14} />}
    </button>)}
    {value.model && !current && <small>{value.model}</small>}
    <strong>{t('codingAgent.effort')}</strong>
    <div className={styles.efforts}>{current?.efforts.map((effort) => <Button key={effort} size="small" disabled={disabled || saving} type={value.effort === effort ? 'primary' : 'default'} aria-pressed={value.effort === effort} onClick={() => void change({ effort })}>{effort}</Button>)}</div>
    {!current?.efforts.length && <small>{t('codingAgent.noCatalog')}</small>}
    <small>{t('codingAgent.nativeNextTurn')}</small>
  </div>}>
    <Button type="text" disabled={disabled} className={styles['model-button']} loading={saving} aria-label={t('codingAgent.model')} aria-expanded={open} aria-haspopup="dialog">
      <span>{current?.name || value.model || t('codingAgent.inherit')}{value.effort ? ` · ${value.effort}` : ''}</span><ChevronDown size={13} />
    </Button>
  </Popover>
}
