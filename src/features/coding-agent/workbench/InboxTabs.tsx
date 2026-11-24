import { useTranslation } from 'react-i18next'
import styles from './InboxTabs.module.scss'

const views = [
  { id: 'pending', label: 'codingAgent.workbench.pending' },
  { id: 'sessions', label: 'codingAgent.workbench.sessions' },
  { id: 'operations', label: 'codingAgent.workbench.deliveries' },
] as const

export type InboxView = (typeof views)[number]['id']

export function InboxTabs({ id, active, pending, onChange }: {
  id: string
  active: InboxView
  pending: number
  onChange: (view: InboxView) => void
}) {
  const { t } = useTranslation()

  return <div className={styles.tabs} role="tablist" aria-label={t('codingAgent.workbench.views')}>
    {views.map(({ id: view, label }, index) => {
      const selected = view === active
      const count = view === 'pending' ? pending : 0
      return <button key={view} id={`${id}-tab-${view}`} className={styles.tab} type="button" role="tab"
        aria-selected={selected} aria-controls={`${id}-panel`} tabIndex={selected ? 0 : -1}
        aria-label={count ? t('codingAgent.workbench.pendingWithCount', { count }) : t(label)}
        onClick={() => onChange(view)} onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
          const next = {
            ArrowLeft: (index + views.length - 1) % views.length,
            ArrowRight: (index + 1) % views.length,
            Home: 0,
            End: views.length - 1,
          }[event.key]
          if (next === undefined) return
          event.preventDefault()
          const destination = views[next].id
          onChange(destination)
          document.getElementById(`${id}-tab-${destination}`)?.focus({ preventScroll: true })
        }}>
        <span className={styles.label}>{t(label)}</span>
        {count > 0 && <span className={styles.count} aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>}
      </button>
    })}
  </div>
}
