import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './CodingAgentSidebarTabs.module.scss'

export function CodingAgentSidebarTabs({ id, tabs, label, active, visible, select, close }: {
  id: string
  tabs: readonly { key: string; title: string; icon: ReactNode }[]
  label: string
  active?: string
  visible: boolean
  select: (key: string) => void
  close: (key: string) => void
}) {
  const { t } = useTranslation()
  const activeButton = useRef<HTMLButtonElement>(null)
  const strip = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    if (visible && strip.current && strip.current.scrollWidth > strip.current.clientWidth) {
      activeButton.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [active, visible])

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'Delete') {
      event.preventDefault()
      close(tabs[index].key)
      return
    }
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const tab = tabs[next]
    select(tab.key)
    document.getElementById(`${id}-tab-${tab.key}`)?.focus({ preventScroll: true })
  }

  return <header className={styles.toolbar}>
    {tabs.length > 0 && <div ref={strip} className={styles.strip} role="tablist" aria-label={label}>
      {tabs.map((tab, index) => {
        const selected = active === tab.key
        const closeLabel = t('codingAgent.sessionSidebar.closeTab', { title: tab.title })
        return <div key={tab.key} className={styles.tab} role="presentation" data-selected={selected}>
          <button type="button" ref={selected ? activeButton : undefined} id={`${id}-tab-${tab.key}`}
            className={styles.label} role="tab" aria-selected={selected} aria-controls={`${id}-content-${tab.key}`}
            tabIndex={selected ? 0 : -1} title={tab.title} onClick={() => select(tab.key)} onKeyDown={event => navigate(event, index)}>
            {tab.icon}<span>{tab.title}</span>
          </button>
          <button type="button" className={styles.close} tabIndex={selected ? 0 : -1}
            title={closeLabel} aria-label={closeLabel} onClick={() => close(tab.key)}><X size={13} aria-hidden="true" /></button>
        </div>
      })}
    </div>}
  </header>
}
