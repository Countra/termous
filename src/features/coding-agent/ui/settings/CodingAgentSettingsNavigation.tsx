import { useSyncExternalStore, type KeyboardEvent } from 'react'
import { Gauge, Monitor, Settings2, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentSettingsTab } from './useCodingAgentSettingsEditor'
import { CodexMark } from '../primitives/CodexMark'
import styles from './CodingAgentSettings.module.scss'

const tabs = [
  { key: 'general', label: 'generalSettings', icon: Settings2 },
  { key: 'session', label: 'currentSession', icon: SlidersHorizontal },
  { key: 'defaults', label: 'newSessionDefaults', icon: ShieldCheck },
  { key: 'advanced', label: 'contextSettings', icon: Gauge },
  { key: 'display', label: 'chatDisplay', icon: Monitor },
] as const

const breakpoint = '(max-width: 640px)'
function subscribe(callback: () => void) {
  const media = window.matchMedia(breakpoint)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}
const isNarrow = () => window.matchMedia(breakpoint).matches

export function CodingAgentSettingsNavigation({ id, tab, hasSession, select }: {
  id: string; tab: CodingAgentSettingsTab; hasSession: boolean; select: (tab: CodingAgentSettingsTab) => void
}) {
  const { t } = useTranslation()
  const narrow = useSyncExternalStore(subscribe, isNarrow, () => false)
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const at = buttons.indexOf(event.target as HTMLButtonElement)
    if (at < 0) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + (event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length
    buttons[next]?.focus()
    buttons[next]?.click()
    buttons[next]?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }
  return <aside className={styles.sidebar}>
    <div className={styles.engine} role="img" aria-label="Codex" title="Codex"><span className={styles['engine-icon']}><CodexMark size={23} /></span><strong className={styles['engine-name']}>Codex</strong></div>
    <nav className={styles.navigation} role="tablist" aria-label={t('codingAgent.settingsTitle')} aria-orientation={narrow ? 'horizontal' : 'vertical'} onKeyDown={navigate}>
      {tabs.map(({ key, label, icon: Icon }) => <button key={key} type="button" role="tab"
        id={`${id}-${key}`} aria-controls={`${id}-panel`} aria-selected={tab === key} tabIndex={tab === key ? 0 : -1}
        disabled={key === 'session' && !hasSession} onClick={() => select(key)}>
        <Icon size={16} aria-hidden="true" /><span>{t(`codingAgent.${label}`)}</span>
      </button>)}
    </nav>
  </aside>
}
