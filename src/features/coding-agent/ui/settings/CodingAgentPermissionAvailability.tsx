import { useId } from 'react'
import { Switch } from 'antd'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSettingsContext } from '#common/coding-agent'
import styles from './CodingAgentSettingsForms.module.scss'

export function CodingAgentPermissionAvailability({ enabled, context, disabled, change }: {
  enabled: boolean; context?: CodingAgentSettingsContext; disabled: boolean; change: (value: boolean) => void
}) {
  const { t } = useTranslation(), id = useId()
  const full = context?.presets.find(preset => preset.id === 'full')
  const unavailable = full?.available === false
  return <section className={styles.section} aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>{t('codingAgent.permissionMenuSettings')}</h3>
    <div className={styles.panel}>
      <div className={styles.row}>
        <div>
          <strong>{t('codingAgent.defaultPermissions')}</strong>
          <p id={`${id}-default`}>{t('codingAgent.defaultPermissionsHint')}</p>
        </div>
        <Switch checked disabled aria-label={t('codingAgent.defaultPermissions')} aria-describedby={`${id}-default`} />
      </div>
      <div className={styles.row}>
        <div>
          <strong>{t('codingAgent.fullAccess')}</strong>
          <p id={`${id}-full`}>{t('codingAgent.fullAccessAvailabilityHint')}</p>
        </div>
        <Switch checked={enabled} disabled={disabled || !enabled && unavailable} aria-label={t('codingAgent.fullAccess')}
          aria-describedby={unavailable ? `${id}-full ${id}-reason` : `${id}-full`} onChange={checked => change(checked)} />
      </div>
    </div>
    {unavailable && <p id={`${id}-reason`} className={styles.hint}>{full.reason || t('codingAgent.presetUnavailable')}</p>}
  </section>
}
