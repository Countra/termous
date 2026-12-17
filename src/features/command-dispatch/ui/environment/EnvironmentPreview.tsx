import { Button } from 'antd'
import { CopyPlus, Ellipsis, Folders, Info, Link2, Pencil, Server, SquareTerminal, Trash2, UserCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CommandTemplateInfo } from '#entities/command-dispatch'
import { ActionDropdown } from '#shared/ui'
import { entryBindings, entryKey, environmentManager, type Entry, type EntryKind, type Profile } from './catalog'
import { EnvironmentDetails } from './EnvironmentDetails'
import styles from './Manager.module.scss'
import view from './Preview.module.scss'

interface Props {
  item: Entry
  profiles: Map<string, Profile>
  busy: boolean
  onEdit: (kind: EntryKind, copy: boolean) => void
  onBindings: (template: CommandTemplateInfo) => void
  onDelete: () => void
  onTakeOver: () => void
}

export function EnvironmentPreview({ item, profiles, busy, onEdit, onBindings, onDelete, onTakeOver }: Props) {
  const { t } = useTranslation()
  const template = 'bindings' in item
  const kind = template ? 'template' : 'preset'
  const links = entryBindings(item)
  const unverified = links.some(link => {
    const profile = profiles.get(link.ssh_profile_id)
    return profile && !profile.platform && !link.route_changed
  })
  return <div className={styles.body} key={entryKey(item)}>
    <EnvironmentDetails item={item}>
      <Button icon={<Pencil size={14} />} disabled={busy || (!template && !profiles.has(item.ssh_profile_id))}
        onClick={() => onEdit(kind, false)}>{t('app.edit')}</Button>
      <ActionDropdown placement="bottomRight" disabled={busy} destroyOnHidden menu={{ items: [
        { key: 'duplicate', icon: <CopyPlus size={15} />, label: t('commandEnvironmentManager.duplicate'), onClick: () => onEdit(kind, true) },
        { key: 'saveAs', icon: template ? <SquareTerminal size={15} /> : <Folders size={15} />,
          label: t(template ? 'commandEnvironmentManager.savePreset' : 'commandEnvironmentManager.saveTemplate'),
          onClick: () => onEdit(template ? 'preset' : 'template', true) },
        environmentManager(item) === 'user' ? null : {
          key: 'takeover', icon: <UserCheck size={15} />, label: t('commandEnvironmentManager.takeOver'), onClick: onTakeOver,
        },
        { type: 'divider' },
        { key: 'delete', danger: true, icon: <Trash2 size={15} />, label: t('app.delete'), onClick: onDelete },
      ] }}>
        <Button icon={<Ellipsis size={16} />} disabled={busy} aria-haspopup="menu"
          aria-label={t('commandEnvironmentManager.more')} title={t('commandEnvironmentManager.more')} />
      </ActionDropdown>
    </EnvironmentDetails>
    <section className={view.links}>
      <div className={styles.row}>
        <h4>{t('commandEnvironmentManager.access')}<span>{links.length}</span></h4>
        {template && <Button type="text" icon={<Link2 size={14} />} size="small" disabled={busy}
          onClick={() => onBindings(item)}>{t('commandEnvironmentManager.manageBindings')}</Button>}
      </div>
      {!links.length && <p className={view.unbound}>{t('commandEnvironmentManager.unboundHint')}</p>}
      {links.map(link => {
        const profile = profiles.get(link.ssh_profile_id)
        const mismatch = profile?.platform && item.platforms?.length && !item.platforms.includes(profile.platform)
        return <div className={view.link} key={link.id}>
          <Server size={16} aria-hidden="true" />
          <div>
            <strong>{profile?.host ?? t('commandEnvironmentManager.missingProfile')}</strong>
            {profile && <>
              {profile.name && <span>{profile.name}</span>}
              <small>{profile.endpoint}</small>
            </>}
          </div>
          {link.route_changed ? <p className={styles.warning}>{t(template
            ? 'commandEnvironmentManager.changeLinkHint' : 'commandEnvironmentManager.changedPreset')}</p>
            : !!mismatch && <p className={styles.warning}>{t('commandEnvironmentManager.mismatch')}</p>}
        </div>
      })}
      {unverified && <p className={view.info}><Info size={13} />{t('commandEnvironmentManager.unverified')}</p>}
    </section>
  </div>
}
