import { Checkbox } from 'antd'
import { useTranslation } from 'react-i18next'
import { environmentManager, type Entry } from './catalog'
import styles from './Manager.module.scss'

interface Props {
  item?: Entry
  keep: boolean
  disabled: boolean
  onChange: (keep: boolean) => void
}

export function ManagementChoice({ item, keep, disabled, onChange }: Props) {
  const { t } = useTranslation()
  if (!item || environmentManager(item) === 'user') return null
  return <div className={styles.management}>
    <Checkbox disabled={disabled} checked={!keep} onChange={event => onChange(!event.target.checked)}>
      {t('commandEnvironmentManager.manageOnSave')}
    </Checkbox>
    {keep && <p className={styles.warning} role="alert">{t('commandEnvironmentManager.keepManagerWarning')}</p>}
  </div>
}
