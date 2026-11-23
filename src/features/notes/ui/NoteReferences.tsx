import { Button } from 'antd'
import { ChevronRight, FolderOpen, Link2, Monitor, Route, Server, Terminal } from 'lucide-react'
import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { NoteForwardNavigation, noteResourceKey, type NoteReference, type NoteResource, type NoteResourceKind } from '#entities/note'
import styles from './NoteDetails.module.scss'

const resourceIcons = {
  host: Server, ssh_profile: Terminal, file_profile: FolderOpen, desktop_profile: Monitor, forward_profile: Route,
} satisfies Record<NoteResourceKind, typeof Server>

export function NoteReferences({ references, resources, layout = 'compact' }: {
  references?: readonly NoteReference[]; resources: NoteResource[]; layout?: 'compact' | 'panel'
}) {
  const { t } = useTranslation()
  const openForward = useContext(NoteForwardNavigation)
  const panel = layout === 'panel'
  if (!panel && !references?.length) return null

  const byKey = new Map(resources.map(resource => [noteResourceKey(resource), resource]))
  const list = references?.length ? <ul className={styles['reference-list']} data-layout={layout}>
    {references.map(reference => {
      const key = noteResourceKey(reference)
      const target = byKey.get(key)
      const Icon = resourceIcons[reference.kind] ?? Link2
      const forwardAction = openForward && target && reference.kind === 'forward_profile' &&
        <Button type="text" size="small" onClick={() => openForward(reference.id)}>{t('notes.openForward')}
          {panel && <ChevronRight size={13} aria-hidden="true" />}
        </Button>
      return <li className={styles.reference} data-actions={Boolean(forwardAction) || undefined} key={key}>
        <span className={styles['resource-icon']}><Icon size={16} aria-hidden="true" /></span>
        <div className={styles['reference-copy']}>
          <small>{t(`notes.${reference.kind}`)}</small>
          <strong>{target?.label || t('notes.missing')}</strong>
        </div>
        {forwardAction}
      </li>
    })}
  </ul> : null

  return panel ? <section className={styles.resources}>
    <h4>{t('notes.resource')}</h4>
    {list ?? <p>{t('notes.noResources')}</p>}
  </section> : <details className={styles.compact} open>
    <summary>
      <Link2 size={16} aria-hidden="true" /><span>{t('notes.resource')}</span>
      <ChevronRight size={14} className={styles.chevron} aria-hidden="true" />
    </summary>
    {list}
  </details>
}
