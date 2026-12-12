import { Button } from 'antd'
import { RotateCcw, Unlink } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CommandBindingChange, CommandBindingList, CommandTemplateInfo } from '#entities/command-dispatch'
import { ConfirmDialog, EditorModeContext } from '#shared/ui'
import { ProfileSelection } from './ProfileSelection'
import { managerInput, type Profile } from './catalog'
import { ManagementChoice } from './ManagementChoice'
import styles from './Manager.module.scss'

interface Props {
  template: CommandTemplateInfo
  snapshot: CommandBindingList
  profiles: Map<string, Profile>
  busy: boolean
  stale: boolean
  onCancel: () => void
  onChange: (dirty: boolean) => void
  onSave: (change: CommandBindingChange) => void
}

export function TemplateBindingsPanel({ template, snapshot, profiles, busy, stale, onCancel, onChange, onSave }: Props) {
  const { t } = useTranslation()
  const [add, setAdd] = useState<string[]>([])
  const [remove, setRemove] = useState<string[]>([])
  const [confirm, setConfirm] = useState(false)
  const [keep, setKeep] = useState(false)
  const available = useMemo(() => {
    const result = new Map(profiles)
    for (const item of snapshot.items) result.delete(item.ssh_profile_id)
    return result
  }, [profiles, snapshot])
  const removed = snapshot.items.filter(item => remove.includes(item.id))
  const missing = add.some(id => !available.has(id))
  const mismatch = add.some(id => {
    const platform = available.get(id)?.platform
    return platform && !template.platforms.includes(platform)
  })
  const invalidSelection = missing || mismatch
  const save = () => {
    setConfirm(false)
    if (invalidSelection) return
    if (!stale) onSave({ expected_revision: snapshot.revision, impact_token: snapshot.impact_token, add, remove, ...managerInput(template, keep) })
  }

  return <>
    <div className={styles.body}>
      <EditorModeContext mode="edit" label={t('commandEnvironmentManager.manageBindings')}
        title={<h3 title={template.name}>{template.name}</h3>} />
      {!available.size && !snapshot.items.length && <p className={styles.note}>{t('commandEnvironmentManager.noProfiles')}</p>}
      {(available.size > 0 || !!add.length) && <div className={styles.field}>
        <ProfileSelection multiple value={add} profiles={available} platforms={template.platforms} disabled={busy}
          onChange={next => { setAdd(next); onChange(!!next.length || !!remove.length) }} />
        <p className={styles.note}>{t('commandEnvironmentManager.newBindingsHint')}</p>
      </div>}
      {!!snapshot.items.length && <section className={styles.section}>
        <h4>{t('commandEnvironmentManager.linkedProfiles', { count: snapshot.items.length })}</h4>
        {snapshot.items.map(link => {
          const profile = profiles.get(link.ssh_profile_id)
          const name = profile?.label ?? t('commandEnvironmentManager.missingProfile')
          const removing = remove.includes(link.id)
          const action = t(removing ? 'commandEnvironmentManager.undoRemove' : 'commandEnvironmentManager.unlink')
          return <div key={link.id} className={styles.binding}>
            <div className={styles.row}>
              <strong data-removed={removing}>{profile ? [profile.host, profile.name].filter(Boolean).join(' · ') : name}
                {profile && <small>{profile.endpoint}</small>}
              </strong>
              <Button size="small" type="text" disabled={busy} danger={!removing} aria-label={action + ' ' + name}
                icon={removing ? <RotateCcw size={13} /> : <Unlink size={13} />}
                onClick={() => {
                  const next = removing ? remove.filter(id => id !== link.id) : [...remove, link.id]
                  setRemove(next)
                  onChange(!!add.length || !!next.length)
                }}>{action}</Button>
            </div>
            {!removing && profile && link.route_changed &&
              <p className={styles.warning}>{t('commandEnvironmentManager.changeLinkHint')}</p>}
          </div>
        })}
      </section>}
      <ManagementChoice item={template} keep={keep} disabled={busy} onChange={setKeep} />
    </div>
    <div className={styles.footer}>
      {invalidSelection && <span className={styles.error} role="alert">
        {t(missing ? 'commandEnvironmentManager.missingProfile' : 'commandEnvironmentManager.mismatch')}
      </span>}
      <Button disabled={busy} onClick={onCancel}>{t('app.cancel')}</Button>
      <Button type="primary" loading={busy} disabled={(!add.length && !remove.length)
        || stale || invalidSelection} onClick={() => removed.length ? setConfirm(true) : save()}>
        {t('app.save')}
      </Button>
    </div>
    <ConfirmDialog open={confirm} danger title={t('commandEnvironmentManager.unlinkTitle')}
      description={<>
        <p>{t('commandEnvironmentManager.unlinkHint')}</p>
        <ul className={styles.impact}>
          {removed.map(link => <li key={link.id}>{profiles.get(link.ssh_profile_id)?.label ?? t('commandEnvironmentManager.missingProfile')}</li>)}
        </ul>
      </>}
      confirmLabel={t('commandEnvironmentManager.unlink')} onCancel={() => setConfirm(false)} onConfirm={save} />
  </>
}
