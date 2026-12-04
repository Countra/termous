import { Input, type InputRef } from 'antd'
import { ArrowUpRight, Folder, LoaderCircle, MonitorPlay, Search, Star, Terminal } from 'lucide-react'
import { useId, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import { HostAvatar } from '#entities/host'
import { uiStyles } from '#shared/ui'
import type { HostLauncherIntent } from '../model/hostLauncherIntent.ts'
import type { SessionProfileQuickConnectItem } from '../model/sessionProfileQuickConnect.ts'
import { ProfileQuickConnectDetails } from './SessionQuickConnectDetails.tsx'
import { SessionQuickConnectHoverCard } from './SessionQuickConnectHoverCard.tsx'
import styles from './SessionQuickConnect.module.scss'

interface Props {
  intent: HostLauncherIntent
  active: boolean
  inputRef: Ref<InputRef>
  panelRef: Ref<HTMLElement>
  items: SessionProfileQuickConnectItem[]
  totalCount: number
  query: string
  busy: boolean
  pendingId: string | null
  getHostIconUrl?: (iconId: string) => string
  onQueryChange: (query: string) => void
  onConnect: (profileId: string) => void
  onClose: () => void
  onOpenLauncher?: () => void
}

const presentation = {
  terminal: { title: 'workbench.quickConnect.profiles.terminal', Icon: Terminal },
  files: { title: 'workbench.quickConnect.profiles.files', Icon: Folder },
  remote_desktop: { title: 'workbench.quickConnect.profiles.remoteDesktop', Icon: MonitorPlay },
} as const

export function SessionProfileQuickConnectPanel({
  intent, active, inputRef, panelRef, items, totalCount, query, busy, pendingId, getHostIconUrl,
  onQueryChange, onConnect, onClose, onOpenLauncher,
}: Props) {
  const { t } = useTranslation()
  const searchId = useId()
  const { title, Icon } = presentation[intent]

  return (
    <section ref={panelRef} className={styles.panel} role="dialog" aria-label={t(title)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); onClose() }
      }}
    >
      <Input ref={inputRef} id={searchId} name="session-profile-quick-connect-search"
        className={`${uiStyles['search-input']} ${styles.search}`} value={query} allowClear variant="borderless"
        prefix={<Search size={14} aria-hidden="true" />} placeholder={t('workbench.quickConnect.profiles.search')}
        aria-label={t('workbench.quickConnect.profiles.search')}
        onChange={(event) => onQueryChange(event.target.value)}
        onPressEnter={(event) => {
          if (busy || event.nativeEvent.isComposing) return
          const available = items.filter((item) => !item.unavailableReason)
          if (available.length === 1) {
            event.preventDefault()
            onConnect(available[0].profile.profileId)
          }
        }}
      />
      <div className={styles.list}>
        {items.length === 0 ? (
          <div className={styles.empty}>{t(`workbench.quickConnect.profiles.${totalCount === 0 ? 'empty' : 'noResults'}`)}</div>
        ) : items.map((item) => {
          const { profile, host, unavailableReason } = item
          const detail = unavailableReason
            ? t(unavailableReason === 'route_missing' ? 'workbench.hostLauncher.profiles.routeMissing' : 'workbench.quickConnect.profiles.hostMissing')
            : [host?.name, profile.endpoint].filter(Boolean).join(' · ')
          return (
            <SessionQuickConnectHoverCard key={profile.profileId} active={active && !busy} resetKey={query}
              unavailableLabel={unavailableReason ? `${profile.name} · ${detail}` : undefined}
              content={<ProfileQuickConnectDetails item={item} />}
            >
              <button type="button" className={styles.row}
                disabled={busy || unavailableReason !== null}
                aria-busy={pendingId === profile.profileId}
                onClick={() => onConnect(profile.profileId)}
              >
                <HostAvatar host={host} getIconUrl={getHostIconUrl} className={styles['host-icon']} size={28}
                  fallbackIcon={<Icon size={15} />}
                />
                <span className={styles.copy}>
                  <strong>
                    <span className={styles['profile-name']}>{profile.name}</span>
                    {intent === 'terminal' && host?.favorite && <Star size={12} aria-label={t('workbench.hostLauncher.favorite')} />}
                  </strong>
                  <small>{detail}</small>
                </span>
                <span className={styles['profile-technology']}>
                  {pendingId === profile.profileId ? <LoaderCircle size={14} className={styles['profile-spinner']} aria-hidden="true" /> : profile.technology.toUpperCase()}
                </span>
              </button>
            </SessionQuickConnectHoverCard>
          )
        })}
      </div>
      <footer className={`${styles.footer} ${onOpenLauncher ? styles['launcher-footer'] : ''}`}>
        {onOpenLauncher && <button type="button" disabled={busy} onClick={onOpenLauncher}>
          {t('workbench.quickConnect.moreConnections')}<ArrowUpRight size={13} aria-hidden="true" />
        </button>}
        <small>{t('workbench.quickConnect.profiles.count', { count: totalCount })}</small>
      </footer>
    </section>
  )
}
