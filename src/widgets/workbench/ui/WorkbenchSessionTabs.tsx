import { SessionTargetDropdown } from '#shared/ui'
import { Popover } from 'antd'
import {
  Bot,
  CopyPlus,
  Layers,
  Monitor,
  RefreshCw,
  Search,
  SquareTerminal,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  useMemo,
  useState,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import { SessionProfileQuickConnect } from '#features/hosts'
import { SessionSwitcher, SessionTabButton, SessionTabStrip, type SessionSwitcherItem } from '#shared/ui'
import { HostAvatar, type Host } from '#entities/host'
import type { HostAsset } from '#entities/host-asset'
import { connectionReferenceMenuProps, type AgentConnectionReferenceProps } from '#entities/agent'
import type { Session } from '#entities/session'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import {
  buildSessionTabAppearanceItems,
  SessionTabMenuItem as TerminalTabMenuItem,
  SessionTabColorPanel,
  sessionTabStyles as styles,
  type SessionTabPreferenceMap,
} from '#features/session-tabs'

export type SessionTabMenuAction =
  | 'search'
  | 'duplicate'
  | 'restart'
  | 'split'
  | 'rename'
  | 'pin'
  | 'color'
  | 'reset'

interface WorkbenchSessionTabsProps extends AgentConnectionReferenceProps {
  sessions: Session[]
  hosts: Host[]
  hostAssets: HostAsset[]
  localHostId?: string
  sshAccessProfiles: SSHAccessProfile[]
  active: boolean
  activeSessionId?: string
  actionBusy: boolean
  preferences: SessionTabPreferenceMap
  closingSessionIds: ReadonlySet<string>
  colorSessionId: string | null
  draggingSessionId: string | null
  suppressNextClickRef: RefObject<boolean>
  getHostIconUrl: (iconId: string) => string
  resolveTitle: (session: Session) => string
  onQuickConnect: (profileId: string) => Promise<unknown>
  onOpenConnectionLauncher: () => void
  onMenuAction: (action: SessionTabMenuAction, session: Session) => void
  onColorPopoverOpenChange: (sessionId: string, open: boolean) => void
  onColorSelect: (sessionId: string, color: string, options?: { keepOpen?: boolean }) => void
  onColorReset: (sessionId: string) => void
  onSelectSession: (sessionId: string) => void
  onBeginDrag: (event: ReactPointerEvent<HTMLElement>, sessionId: string) => void
  onAuxClose: (event: MouseEvent<HTMLElement>, sessionId: string) => void
  onClose: (sessionId: string) => Promise<boolean>
}

export function WorkbenchSessionTabs({
  sessions,
  hosts,
  hostAssets,
  localHostId,
  sshAccessProfiles,
  active,
  activeSessionId,
  actionBusy,
  preferences,
  closingSessionIds,
  colorSessionId,
  draggingSessionId,
  suppressNextClickRef,
  getHostIconUrl,
  resolveTitle,
  onQuickConnect,
  onOpenConnectionLauncher,
  onMenuAction,
  onColorPopoverOpenChange,
  onColorSelect,
  onColorReset,
  onSelectSession,
  onBeginDrag,
  onAuxClose,
  onClose,
  getAgentConnectionReferenceSnapshot,
  onReferenceAgentConnection,
}: WorkbenchSessionTabsProps) {
  const { t } = useTranslation()
  const [menuSessionId, setMenuSessionId] = useState<string | null>(null)
  const hostById = useMemo(
    () => new Map(hosts.map((host) => [host.id, host])),
    [hosts],
  )
  const profileNames = useMemo(
    () => new Map(sshAccessProfiles.map((profile) => [profile.id, profile.name.trim()])),
    [sshAccessProfiles],
  )

  function resolveSessionIcon(session: Session) {
    const host = session.host_id ? hostById.get(session.host_id) : undefined
    const fallbackIcon = <SquareTerminal size={18} />
    return host?.icon_id?.trim() ? (
      <HostAvatar
        host={host}
        getIconUrl={getHostIconUrl}
        size={18}
        compact
        fallbackIcon={fallbackIcon}
      />
    ) : fallbackIcon
  }

  const tabEntries = sessions.map((session) => {
    const profileName = session.ssh_profile_id ? profileNames.get(session.ssh_profile_id) : undefined
    const closing = closingSessionIds.has(session.id)
    const status = closing ? 'closing' : session.status
    const item: SessionSwitcherItem = {
      id: session.id,
      title: resolveTitle(session),
      icon: resolveSessionIcon(session),
      detail: profileName || t(session.kind === 'ssh'
        ? 'workbench.connectionOverview.profileUnavailable'
        : 'workbench.localTerminal'),
      context: t(`sessionOrigin.${session.origin}`),
      status,
      statusLabel: t(`status.${status}`),
      disabled: closing,
    }
    return { session, profileName, item }
  })

  const strip = (
    <SessionTabStrip
      appearance="workspace"
      ariaLabel={t('workbench.terminal')}
      activeId={activeSessionId}
      contentKey={sessions.map((session) => session.id).join('|')}
      scrollLeftLabel={t('workbench.scrollTabsLeft')}
      scrollRightLabel={t('workbench.scrollTabsRight')}
      tabsClassName={`${styles['terminal-tabs']} terminal-tabs`}
      trailing={(
        <SessionProfileQuickConnect
          intent="terminal"
          hosts={hostAssets}
          localHostId={localHostId}
          sshAccessProfiles={sshAccessProfiles}
          active={active}
          actionBusy={actionBusy}
          triggerLabel={t('workbench.quickConnect.trigger')}
          onConnect={onQuickConnect}
          onOpenLauncher={onOpenConnectionLauncher}
          getHostIconUrl={getHostIconUrl}
        />
      )}
    >
      {sessions.length === 0 ? (
        <SessionTabButton empty icon={<SquareTerminal size={18} />} label={t('workbench.noSession')} />
      ) : (
        tabEntries.map(({ session, profileName, item }) => {
          const preference = preferences[session.id]
          const { title, icon, statusLabel, disabled: sessionClosing } = item
          const closingLabel = t('workbench.closingSession')
          const externalOrigin = session.origin === 'mcp' || session.origin === 'remote' ? session.origin : undefined
          const originLabel = externalOrigin ? item.context : undefined
          const accessibleLabel = externalOrigin
            ? `${title} · ${originLabel} · ${sessionClosing ? closingLabel : statusLabel}`
            : undefined
          const tooltipTitle = [
            title,
            profileName !== title ? profileName : undefined,
            originLabel,
            sessionClosing ? undefined : statusLabel,
          ].filter(Boolean).join(' · ')
          return (
            <SessionTargetDropdown
              key={session.id}
              disabled={sessionClosing}
              onOpenChange={(open) => setMenuSessionId((current) => open ? session.id : current === session.id ? null : current)}
              popupClassName={styles['terminal-tab-dropdown']}
              {...connectionReferenceMenuProps(session.kind === 'ssh' ? { kind: 'ssh_session', session_id: session.id } : undefined, { getAgentConnectionReferenceSnapshot, onReferenceAgentConnection })}
              items={buildSessionTabMenuItems(session, preference, actionBusy, t)}
              onMenuClick={({ key, domEvent }) => {
                  domEvent.stopPropagation()
                  onMenuAction(key as SessionTabMenuAction, session)
              }}
            >
              <span className={styles['session-tab-trigger']}>
                <Popover
                  open={colorSessionId === session.id}
                  placement="bottomLeft"
                  arrow={false}
                  trigger="click"
                  classNames={{ root: styles['session-tab-color-popover'] }}
                  onOpenChange={(open) => onColorPopoverOpenChange(session.id, open)}
                  content={(
                    <SessionTabColorPanel
                      color={preference?.color}
                      onSelect={(color, options) => onColorSelect(session.id, color, options)}
                      onReset={() => onColorReset(session.id)}
                    />
                  )}
                >
                  <SessionTabButton
                    active={session.id === activeSessionId}
                    role="tab"
                    aria-selected={session.id === activeSessionId}
                    aria-label={accessibleLabel}
                    data-session-tab-id={session.id}
                    data-session-origin={externalOrigin}
                    dragging={draggingSessionId === session.id}
                    onClick={(event) => {
                      if (sessionClosing || suppressNextClickRef.current) {
                        event.preventDefault()
                        event.stopPropagation()
                        return
                      }
                      onSelectSession(session.id)
                    }}
                    onMouseDown={(event) => {
                      if (event.button === 1) {
                        event.preventDefault()
                      }
                    }}
                    onPointerDown={(event) => {
                      if (!sessionClosing) {
                        onBeginDrag(event, session.id)
                      }
                    }}
                    onAuxClick={(event) => onAuxClose(event, session.id)}
                    icon={icon}
                    sourceIndicator={externalOrigin === 'remote' ? <Monitor size={12} strokeWidth={2} /> : externalOrigin === 'mcp' ? <Bot size={12} strokeWidth={2} /> : undefined}
                    label={title}
                    status={session.status}
                    statusLabel={statusLabel}
                    closing={sessionClosing}
                    closingLabel={closingLabel}
                    tooltipTitle={tooltipTitle}
                    tooltipDisabled={menuSessionId === session.id || colorSessionId === session.id}
                    pinned={preference?.pinned}
                    pinLabel={t('terminal.tabMenu.pinned')}
                    accentColor={preference?.color}
                    closeLabel={`${t('app.close')} ${title}`}
                    closeDisabled={actionBusy && !sessionClosing}
                    onClose={() => void onClose(session.id)}
                  />
                </Popover>
              </span>
            </SessionTargetDropdown>
          )
        })
      )}
    </SessionTabStrip>
  )
  return (
    <>
      {strip}
      <SessionSwitcher items={tabEntries.map(({ item }) => item)} label={t('sessionTabs.list')}
        enabled={active} activeId={activeSessionId} onSelect={onSelectSession} />
    </>
  )
}

function buildSessionTabMenuItems(
  session: Session,
  preference: SessionTabPreferenceMap[string] | undefined,
  actionBusy: boolean,
  t: (key: string) => string,
) {
  const canManageSshSession = session.kind === 'ssh' && Boolean(session.host_id)
  return [
    {
      key: 'search',
      label: <TerminalTabMenuItem icon={<Search size={15} />} title={t('terminal.search')} />,
    },
    {
      key: 'duplicate',
      disabled: !canManageSshSession || actionBusy,
      label: <TerminalTabMenuItem icon={<CopyPlus size={15} />} title={t('terminal.tabMenu.duplicate')} />,
    },
    {
      key: 'restart',
      disabled: !canManageSshSession || actionBusy,
      label: <TerminalTabMenuItem icon={<RefreshCw size={15} />} title={t('terminal.tabMenu.restart')} />,
    },
    {
      key: 'split',
      label: <TerminalTabMenuItem icon={<Layers size={15} />} title={t('terminal.tabMenu.split')} />,
    },
    ...buildSessionTabAppearanceItems(preference, t),
  ]
}
