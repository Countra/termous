import { useState } from 'react'
import { Button, ConfigProvider, Dropdown } from 'antd'
import { Check } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { contextActionMenuPopupClassName, DisclosureIcon, SettingsNumberInput } from '#shared/ui'
import styles from './CodingAgentTokenInput.module.scss'

// 快捷值使用十进制 tokens，不代表原生模型支持的容量或默认预算。
const presets = {
  window: [128_000, 258_000, 512_000, 1_000_000],
  compact: [128_000, 200_000, 240_000, 258_000, 512_000, 1_000_000],
  goal: [32_000, 64_000, 128_000, 258_000, 512_000, 1_000_000],
} as const

export function CodingAgentTokenInput({ kind, value, onChange, disabled, ...props }: {
  kind: keyof typeof presets; value: number | null; onChange: (value: number | null) => void; disabled: boolean
  id: string; 'aria-label': string; 'aria-describedby'?: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const choices = [{ key: 'inherit', label: t('codingAgent.inherit'), value: null }, ...presets[kind].map(value => ({ key: String(value), label: value >= 1_000_000 ? `${value / 1_000_000}M` : `${value / 1_000}K`, value }))]
  const selected = choices.find(choice => choice.value === value)?.key
  return <div className={styles.field}>
    <SettingsNumberInput {...props} className={styles.control} value={value} onChange={onChange} disabled={disabled}
      status={value !== null && (!Number.isSafeInteger(value) || value <= 0) ? 'error' : undefined}
      min={1} max={Number.MAX_SAFE_INTEGER} controls={false} placeholder={t('codingAgent.inherit')} unit="tokens" />
    <ConfigProvider wave={{ disabled: true }}>
      <Dropdown open={open && !disabled} disabled={disabled} onOpenChange={setOpen} trigger={['click']} placement="bottomRight" transitionName=""
        classNames={{ root: `${contextActionMenuPopupClassName} ${styles.popup}` }} menu={{
          selectable: true, selectedKeys: selected ? [selected] : [],
          items: choices.map(choice => ({ key: choice.key, label: <span className={styles.option}><span title={choice.value == null ? undefined : `${choice.value.toLocaleString()} tokens`}>{choice.label}</span>{selected === choice.key && <Check size={14} aria-hidden="true" />}</span> })),
          onClick: ({ key }) => { const choice = choices.find(item => item.key === key); if (choice && !disabled) { onChange(choice.value); setOpen(false) } },
        }}>
        <Button className={styles.trigger} disabled={disabled} aria-label={`${props['aria-label']} — ${t('codingAgent.tokenPresets')}`}
          aria-haspopup="menu" aria-expanded={open && !disabled} icon={<DisclosureIcon direction="down" expanded={open && !disabled} />} />
      </Dropdown>
    </ConfigProvider>
  </div>
}
