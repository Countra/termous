import { Alert, Switch } from 'antd'
import { Eye, HardDrive, Play, Settings2, SquareTerminal, type LucideIcon } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentConfigurationEditor } from '../model/useAgentConfiguration'
import styles from './AgentSetup.module.scss'
import permissionStyles from './AgentHostDesktopSettings.module.scss'

export function AgentMountSettings({ editor }: { editor: AgentConfigurationEditor }) {
  const { draft, change } = editor
  return <AgentResourcePermissions group="mounts" busy={editor.busy} permissions={[
    { key: 'read', Icon: HardDrive, checked: draft.mountRead, onChange: (value: boolean) => change(value ? { mountRead: true } : { mountRead: false, mountManage: false }) },
    { key: 'manage', Icon: Settings2, checked: draft.mountManage, onChange: (value: boolean) => change(value ? { mountRead: true, mountManage: true } : { mountManage: false }) },
  ]} />
}

export function AgentEnvironmentSettings({ editor }: { editor: AgentConfigurationEditor }) {
  const { draft, change } = editor
  return <AgentResourcePermissions group="environments" busy={editor.busy} warn={draft.environmentRead && draft.approvalBypass} permissions={[
    { key: 'use', Icon: Play, checked: draft.environmentUse, onChange: value => change({ environmentUse: value }) },
    { key: 'read', Icon: Eye, checked: draft.environmentRead, onChange: value => change(value ? { environmentRead: true } : { environmentRead: false, environmentManage: false }) },
    { key: 'manage', Icon: Settings2, checked: draft.environmentManage, onChange: value => change(value ? { environmentRead: true, environmentManage: true } : { environmentManage: false }) },
  ]} />
}

interface PermissionProps {
  group: 'mounts' | 'environments'
  permissions: { key: 'use' | 'read' | 'manage'; Icon: LucideIcon; checked: boolean; onChange: (value: boolean) => void }[]
  busy: boolean
  warn?: boolean
}

function AgentResourcePermissions({ group, permissions, busy, warn }: PermissionProps) {
  const { t } = useTranslation()
  const id = useId()
  const HeadingIcon = group === 'mounts' ? HardDrive : SquareTerminal
  return <section className={styles.surface} aria-labelledby={`${id}-title`}>
    <header className={styles['section-title']}>
      <HeadingIcon size={16} aria-hidden="true" />
      <h2 id={`${id}-title`}>{t(`settings.mcp.permissionGroup.${group}`)}</h2>
    </header>
    <div className={styles['section-body']}>
      <div className={permissionStyles.permissions}>
        {permissions.map(({ key, Icon, checked, onChange }) => <div className={permissionStyles.row} key={key}>
          <Icon className={permissionStyles.icon} size={18} aria-hidden="true" />
          <div className={permissionStyles.copy}>
            <label htmlFor={`${id}-${key}`}>{t(`settings.mcp.scope.${group}_${key}`)}</label>
            <p id={`${id}-${key}-hint`}>{t(`settings.mcp.scopeDescription.${group}_${key}`)}</p>
          </div>
          <Switch id={`${id}-${key}`} aria-describedby={`${id}-${key}-hint`} checked={checked} disabled={busy} onChange={onChange} />
        </div>)}
      </div>
      {warn && <Alert type="warning" showIcon title={t('settings.mcp.environmentBypassHint')} />}
    </div>
  </section>
}
