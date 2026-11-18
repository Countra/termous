import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ConnectionSettings, ConnectionSettingsPatch } from '#common/contracts'
import { SettingsDetails, SettingsField } from '../controls/SettingsGroup'
import { SettingsNumberInput } from '#shared/ui'
import fieldStyles from '../controls/SettingsGroup.module.scss'
import styles from './RdpRetentionSetting.module.scss'

export function RdpRetentionSetting({ value, disabled, onChange }: {
  value: ConnectionSettings
  disabled: boolean
  onChange: (patch: ConnectionSettingsPatch) => Promise<void>
}) {
  const { t } = useTranslation()
  const id = useId()
  const [minutes, setMinutes] = useState<number | null>(value.rdp_unattended_timeout_minutes)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const pending = useRef(false)
  const dirty = useRef(false)
  const submittedInFocus = useRef(false)
  const confirmed = useRef({ minutes: value.rdp_unattended_timeout_minutes })
  const valid = minutes !== null && Number.isInteger(minutes) && minutes >= 1 && minutes <= 30

  useEffect(() => {
    confirmed.current = { minutes: value.rdp_unattended_timeout_minutes }
    // 保存冲突会刷新外部确认值，尚未确认的本地草稿仍需保留以便重试。
    if (pending.current || dirty.current) return
    setMinutes(value.rdp_unattended_timeout_minutes)
    setSaveFailed(false)
  }, [value.rdp_unattended_timeout_minutes])

  const save = async (trigger: 'enter' | 'blur') => {
    // 禁用输入框引起的迟到失焦不能自动重试失败保存；重新聚焦、编辑或回车才能再次提交。
    if (trigger === 'blur' && submittedInFocus.current) return
    // 成功回执与父级确认值可能分批生效，迟到失焦不能重复提交已保存草稿。
    if (!valid || disabled || pending.current || !dirty.current) return
    if (minutes === value.rdp_unattended_timeout_minutes) {
      dirty.current = false
      setSaveFailed(false)
      return
    }
    submittedInFocus.current = true
    pending.current = true
    const confirmedAtSave = confirmed.current
    setSaving(true)
    setSaveFailed(false)
    try {
      await onChange({ rdp_unattended_timeout_minutes: minutes })
      dirty.current = false
      // 成功后补齐保存期间暂缓展示的确认值；失败时继续保留草稿。
      if (confirmed.current !== confirmedAtSave) setMinutes(confirmed.current.minutes)
    } catch {
      setSaveFailed(true)
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <SettingsField label={t('settings.rdpUnattendedTimeout')} htmlFor={id}
    description={t('settings.rdpUnattendedTimeoutHint')} descriptionId={`${id}-hint`}
    control={<div className={styles.control}>
      <SettingsNumberInput
        id={id}
        aria-describedby={`${id}-hint ${id}-range ${id}-status`}
        aria-invalid={!valid}
        aria-busy={saving}
        aria-valuemin={1}
        aria-valuemax={30}
        step={1}
        changeOnBlur={false}
        value={minutes}
        unit={t('settings.rdpUnattendedMinutes')}
        disabled={disabled || saving}
        status={!valid || saveFailed ? 'error' : undefined}
        onChange={(next) => { submittedInFocus.current = false; dirty.current = next !== value.rdp_unattended_timeout_minutes; setMinutes(next); setSaveFailed(false) }}
        onFocus={() => { if (!pending.current) submittedInFocus.current = false }}
        onBlur={() => void save('blur')}
        onPressEnter={() => void save('enter')}
      />
      <p id={`${id}-range`} className={styles.range}>{t('settings.rdpUnattendedRange')}</p>
    </div>}>
    <p id={`${id}-status`} className={fieldStyles.error} aria-live="polite">
      {!valid ? t('settings.rdpUnattendedInvalid') : saveFailed ? t('settings.rdpUnattendedSaveFailed') : null}
    </p>
    <SettingsDetails summary={t('settings.rdpRetentionDetailsTitle')}>{t('settings.rdpRetentionDetails')}</SettingsDetails>
  </SettingsField>
}
