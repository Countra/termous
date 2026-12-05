import { Switch } from 'antd'
import { HardDrive, Settings2 } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentConfigurationEditor } from '../model/useAgentConfiguration'
import styles from './AgentSetup.module.scss'
import permissionStyles from './AgentHostDesktopSettings.module.scss'

export function AgentMountSettings({ editor }: { editor: AgentConfigurationEditor }) {
  const { t } = useTranslation()
  const id = useId()
  const { draft, busy, change } = editor
  const permissions = [
    { key: 'read', Icon: HardDrive, checked: draft.mountRead, onChange: (value: boolean) => change(value ? { mountRead: true } : { mountRead: false, mountManage: false }) },
    { key: 'manage', Icon: Settings2, checked: draft.mountManage, onChange: (value: boolean) => change(value ? { mountRead: true, mountManage: true } : { mountManage: false }) },
  ] as const

  return <section className={styles.surface} aria-labelledby={`${id}-title`}>
    <header className={styles['section-title']}>
      <HardDrive size={16} aria-hidden="true" />
      <h2 id={`${id}-title`}>{t('settings.mcp.permissionGroup.mounts')}</h2>
    </header>
    <div className={styles['section-body']}>
      <div className={permissionStyles.permissions}>
        {permissions.map(({ key, Icon, checked, onChange }) => <div className={permissionStyles.row} key={key}>
          <Icon className={permissionStyles.icon} size={18} aria-hidden="true" />
          <div className={permissionStyles.copy}>
            <label htmlFor={`${id}-${key}`}>{t(`settings.mcp.scope.mounts_${key}`)}</label>
            <p id={`${id}-${key}-hint`}>{t(`settings.mcp.scopeDescription.mounts_${key}`)}</p>
          </div>
          <Switch id={`${id}-${key}`} aria-describedby={`${id}-${key}-hint`} checked={checked} disabled={busy} onChange={onChange} />
        </div>)}
      </div>
    </div>
  </section>
}
