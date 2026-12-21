import { App as AntdApp, Input, Modal } from 'antd'
import { MonitorPlay } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentConnectionReferenceProps } from '#entities/agent'
import type { RemoteDesktopAccessProfile, RemoteDesktopSession, RemoteDesktopSessionStatus } from '#entities/remote-desktop'
import { HostAvatar, type Host } from '#entities/host'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import { SessionProfileQuickConnect } from '#features/hosts'
import { useRemoteDesktopRuntime, type RemoteDesktopViewerState } from '#features/remote-desktop'
import {
  normalizeSessionTabTitle,
  sortSessionsForTabs,
  useSessionTabPreferences,
} from '#features/session-tabs'
import { SessionSwitcher, SessionTabButton, SessionTabStrip, termousNotificationClassName, type SessionSwitcherItem } from '#shared/ui'
import { RemoteDesktopSessionTab, type RemoteDesktopTabAction } from './RemoteDesktopSessionTab'
import { rdpSessionEnd } from '../model/sessionEnd'
import styles from './RemoteDesktopWorkspace.module.scss'

export const remoteDesktopTabPreferencesKey = 'termous.ui.remoteDesktop.sessionTabPreferences.v1'

type DesktopTabState = RemoteDesktopSessionStatus | 'credentials_required' | 'verifying_server'

const tabStatuses: Record<DesktopTabState, SessionSwitcherItem['status']> = {
  connecting: 'connecting',
  waiting_host_trust: 'waiting_host_trust',
  ready: 'connecting',
  streaming: 'connected',
  reattach_wait: 'reconnecting',
  reconnecting: 'reconnecting',
  stopping: 'closing',
  failed: 'failed',
  credentials_required: 'connecting',
  verifying_server: 'waiting_host_trust',
}

export interface RemoteDesktopSessionTabsProps extends AgentConnectionReferenceProps {
  active?: boolean
  onOpenLauncher?: () => void
  onClose: (session: RemoteDesktopSession) => void
  profiles?: RemoteDesktopAccessProfile[]
  hosts?: Pick<Host, 'id' | 'name' | 'icon_id'>[]
  localHostId?: string
  sshAccessProfiles?: SSHAccessProfile[]
  getHostIconUrl?: (iconId: string) => string
}

export function RemoteDesktopSessionTabs({
  active = true, onOpenLauncher, onClose, getAgentConnectionReferenceSnapshot, onReferenceAgentConnection,
  profiles, hosts, localHostId, sshAccessProfiles, getHostIconUrl,
}: RemoteDesktopSessionTabsProps) {
  const { t } = useTranslation()
  const { notification } = AntdApp.useApp()
  const runtime = useRemoteDesktopRuntime()
  // 启动前的空列表尚无权威含义，不能据此清理持久化外观。
  const { preferences, update } = useSessionTabPreferences(remoteDesktopTabPreferencesKey, runtime.sessionsReady ? runtime.sessions : undefined)
  const [rename, setRename] = useState<{ id: string; title: string } | null>(null)
  const visibleSessions = useMemo(() => sortSessionsForTabs(
    runtime.sessions.filter((session) => !runtime.hiddenSessionIds.includes(session.id)), preferences,
  ), [runtime.sessions, runtime.hiddenSessionIds, preferences])

  const tabEntries = visibleSessions.map((session) => {
    const preference = preferences[session.id]
    const host = hosts?.find((candidate) => candidate.id === session.host_id)
    const profileName = profiles?.find((candidate) => candidate.id === session.profile_id)?.name
      || session.profile_name || t('sessionTabs.profileUnavailable')
    const protocol = session.protocol.toUpperCase()
    const state = getTabState(session.status, runtime.viewerStates[session.id]?.connection)
    const item: SessionSwitcherItem = {
      id: session.id,
      title: preference?.title ?? (session.profile_name || profileName),
      icon: <HostAvatar host={host} getIconUrl={getHostIconUrl} size={18} compact fallbackIcon={<MonitorPlay size={18} />} />,
      detail: profileName,
      context: session.automation ? `${protocol} · ${t('remoteDesktop.automation.active')}` : protocol,
      status: tabStatuses[state],
      statusLabel: t(rdpSessionEnd(session) ? 'remoteDesktop.disconnected' : `remoteDesktop.status.${state}`),
      disabled: session.status === 'stopping',
    }
    return { session, preference, item }
  })

  useEffect(() => {
    if (rename && !visibleSessions.some((session) => session.id === rename.id && session.status !== 'stopping')) {
      setRename(null)
    }
  }, [rename, visibleSessions])

  const saveRename = () => {
    if (!rename || !visibleSessions.some((session) => session.id === rename.id && session.status !== 'stopping')) return
    update(rename.id, (value) => ({ ...value, title: normalizeSessionTabTitle(rename.title) }))
    setRename(null)
  }

  const handleAction = async (action: RemoteDesktopTabAction, session: RemoteDesktopSession, title: string) => {
    if (session.status === 'stopping') return
    switch (action) {
      case 'duplicate':
      case 'restart':
        if (runtime.pendingSessionActionIds.has(session.id)) return
        if (action === 'restart' && reconnectBlocked(session)) return
        try {
          if (action === 'duplicate') await runtime.duplicateSession(session.id)
          else await runtime.reconnectSession(session.id)
        } catch (error) {
          notification.error({
            title: t(action === 'duplicate' ? 'remoteDesktop.duplicateFailed' : 'remoteDesktop.reconnectFailed'),
            description: error instanceof Error ? error.message : t('app.error'),
            className: termousNotificationClassName,
          })
        }
        break
      case 'rename': setRename({ id: session.id, title }); break
      case 'pin':
        update(session.id, (value) => ({ ...value, pinned: !value.pinned, pinnedAt: value.pinned ? undefined : Date.now() }))
        break
      case 'reset': update(session.id, () => ({})); break
    }
  }

  return (
    <>
      <SessionTabStrip appearance="workspace" ariaLabel={t('remoteDesktop.sessions')} activeId={runtime.activeSessionId}
        contentKey={visibleSessions.map((session) => `${session.id}:${session.status}`).join('|')}
        scrollLeftLabel={t('remoteDesktop.scrollTabsLeft')} scrollRightLabel={t('remoteDesktop.scrollTabsRight')}
        tabsClassName={styles['session-tabs']}
        trailing={(
          <SessionProfileQuickConnect intent="remote_desktop" active={active} profiles={profiles ?? []} hosts={hosts ?? []} localHostId={localHostId}
            sshAccessProfiles={sshAccessProfiles ?? []} triggerLabel={t('remoteDesktop.newConnection')}
            getHostIconUrl={getHostIconUrl} onOpenLauncher={onOpenLauncher} onConnect={runtime.createSession}
          />
        )}
      >
        {visibleSessions.length === 0 ? (
          <SessionTabButton empty icon={<MonitorPlay size={18} />} label={t('app.noSessions')} />
        ) : tabEntries.map(({ session, preference, item }) => {
          const busy = runtime.pendingSessionActionIds.has(session.id)
          return (
            <RemoteDesktopSessionTab key={session.id} session={session} item={item}
              active={session.id === runtime.activeSessionId} preference={preference}
              duplicateDisabled={busy || session.protocol !== 'vnc' || !session.profile_id || Boolean(session.automation_host_id)}
              restartDisabled={busy || reconnectBlocked(session)}
              onAction={(action) => { void handleAction(action, session, item.title) }}
              onColorChange={(color) => update(session.id, (value) => ({ ...value, color }))}
              onSelect={() => runtime.selectSession(session.id)}
              onClose={() => session.protocol === 'rdp' ? runtime.closeViewer(session.id) : onClose(session)}
              getAgentConnectionReferenceSnapshot={getAgentConnectionReferenceSnapshot}
              onReferenceAgentConnection={onReferenceAgentConnection}
            />
          )
        })}
      </SessionTabStrip>
      <SessionSwitcher items={tabEntries.map(({ item }) => item)} label={t('sessionTabs.list')}
        enabled={active} activeId={runtime.activeSessionId} onSelect={runtime.selectSession} />
      <Modal open={Boolean(rename)} title={t('terminal.tabMenu.renameTitle')}
        okText={t('app.confirm')} cancelText={t('app.cancel')} centered className="termous-modal"
        onOk={saveRename} onCancel={() => setRename(null)}
      >
        <Input id="desktop-session-rename" name="desktop-session-rename" maxLength={80} autoFocus
          aria-label={t('terminal.tabMenu.renameTitle')} placeholder={t('terminal.tabMenu.renamePlaceholder')}
          value={rename?.title ?? ''}
          onChange={(event) => setRename((value) => value ? { ...value, title: event.target.value } : null)}
          onPressEnter={saveRename}
        />
      </Modal>
    </>
  )
}

function getTabState(status: RemoteDesktopSessionStatus, connection?: RemoteDesktopViewerState['connection']): DesktopTabState {
  // Core 的传输状态不能替代查看器的认证状态。重连、停止等阶段仍以 Core 为准。
  if (status !== 'ready' && status !== 'streaming') return status

  switch (connection) {
    case 'credentials_required':
    case 'verifying_server': return connection
    case 'loading':
    case 'connecting': return 'ready'
    case 'connected': return 'streaming'
    case 'security_failed': return 'failed'
    default: return status
  }
}

function reconnectBlocked(session: RemoteDesktopSession) {
  return ['connecting', 'waiting_host_trust', 'reconnecting', 'stopping'].includes(session.status)
}
