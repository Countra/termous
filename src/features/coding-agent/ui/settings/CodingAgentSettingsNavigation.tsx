import type { KeyboardEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import styles from './CodingAgentSettings.module.scss'

export function CodingAgentSettingsNavigation<Tab extends string>({ id, tabs, definitions, tab, select, className = styles.navigation, orientation = 'horizontal' }: {
  id: string
  tabs: readonly Tab[]
  definitions: Record<Tab, { label: string; icon: LucideIcon }>
  tab: Tab
  select: (tab: Tab) => void
  className?: string
  orientation?: 'horizontal' | 'vertical'
}) {
  const { t } = useTranslation()

  function navigate(event: KeyboardEvent<HTMLElement>) {
    const { key } = event
    const [previous, next] = orientation === 'vertical' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
    if (key !== previous && key !== next && key !== 'Home' && key !== 'End') return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    const at = buttons.indexOf(event.target as HTMLButtonElement)
    if (at < 0) return
    event.preventDefault()
    const direction = key === previous ? -1 : 1
    const destination = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1 : (at + direction + buttons.length) % buttons.length
    buttons[destination].focus()
    select(tabs[destination])
  }

  return <nav className={className} role="tablist" aria-label={t('codingAgent.settingsTitle')}
    aria-orientation={orientation} onKeyDown={navigate}>
    {tabs.map(key => {
      const { label, icon: Icon } = definitions[key]
      return <button key={key} type="button" role="tab" id={`${id}-${key}`} aria-controls={`${id}-${key}-panel`}
        aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} onClick={() => select(key)}>
        <Icon size={14} aria-hidden="true" /><span>{t(`codingAgent.${label}`)}</span>
      </button>
    })}
  </nav>
}
