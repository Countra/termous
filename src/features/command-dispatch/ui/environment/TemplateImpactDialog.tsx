import { useTranslation } from 'react-i18next'
import type { CommandBindingList } from '#entities/command-dispatch'
import { ConfirmDialog } from '#shared/ui'
import type { Platform, Profile } from './catalog'
import styles from './Manager.module.scss'

interface Props {
  name: string
  snapshot: CommandBindingList
  profiles: Map<string, Profile>
  platforms?: Platform[]
  onCancel: () => void
  onConfirm: () => void
}

export function TemplateImpactDialog({ name, snapshot, profiles, platforms, onCancel, onConfirm }: Props) {
  const { t } = useTranslation()
  const removing = !platforms
  const links = snapshot.items.map(item => {
    const profile = profiles.get(item.ssh_profile_id)
    const mismatch = !!(platforms && profile?.platform && !platforms.includes(profile.platform))
    return { item, profile, mismatch }
  })
  return <ConfirmDialog open danger={removing} width={520}
    title={t(removing ? 'commandEnvironmentManager.deleteTemplate' : 'commandEnvironmentManager.updateTemplate', { name })}
    description={<>
      <p>{t(removing ? 'commandEnvironmentManager.deleteImpact' : 'commandEnvironmentManager.updateImpact',
        { count: snapshot.items.length })}</p>
      {!!snapshot.items.length && <ul className={styles.impact}>
        {links.map(({ item, profile, mismatch }) => <li key={item.id}>
          <strong>{profile?.label ?? t('commandEnvironmentManager.missingProfile')}</strong>
          {item.route_changed && <em>{t('commandEnvironmentManager.changed')}</em>}
          {mismatch && <em>{t('commandEnvironmentManager.mismatch')}</em>}
        </li>)}
      </ul>}
      {platforms && links.some(({ profile }) => profile && !profile.platform) &&
        <p className={styles.note}>{t('commandEnvironmentManager.unverified')}</p>}
    </>}
    confirmLabel={t(removing ? 'app.delete' : 'app.update')}
    onCancel={onCancel}
    onConfirm={onConfirm} />
}
