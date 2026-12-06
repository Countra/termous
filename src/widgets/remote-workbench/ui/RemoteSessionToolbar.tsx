import { Button, Tooltip } from 'antd'
import { Bot, Columns2, Folder, Monitor, Terminal } from 'lucide-react'
import type { Inventory, RemoteHostIcons, Session } from '#entities/remote-control'
import type { RemoteCopy } from '#features/remote-control'
import { SessionSwitcher, SessionTabButton, SessionTabStrip, type SessionSwitcherItem } from '#shared/ui'
import { RemoteHostIcon } from './RemoteHostIcon'
import styles from './RemoteWorkbench.module.scss'

interface RemoteSessionToolbarProps {
  tabs: readonly Session[]
  selected: string
  inventory?: Inventory
  icons?: RemoteHostIcons
  copy: RemoteCopy
  connected: boolean
  recovering: boolean
  canSplit: boolean
  split: boolean
  name: (session: Session) => string
  select: (id: string) => void
  close: (id: string) => void
  onToggleSplit: () => void
}

export function RemoteSessionToolbar({
  tabs, selected, inventory, icons, copy, connected, recovering, canSplit, split, name, select, close, onToggleSplit,
}: RemoteSessionToolbarProps) {
  const liveSessions = new Map(inventory?.sessions.map((session) => [session.id, session]))
  const hosts = new Map(inventory?.hosts.map((host) => [host.id, host]))
  const originLabels = { app: copy.localSession, mcp: copy.mcpSession, remote: copy.remoteSession }
  const entries = tabs.map((session) => {
    const live = liveSessions.get(session.id)
    const host = hosts.get(session.hostId)
    const profile = host?.connections.find((candidate) => candidate.id === session.profileId && candidate.kind === session.kind)
    const origin = session.origin
    const originLabel = origin === 'app' || origin === 'mcp' || origin === 'remote' ? originLabels[origin] : undefined
    const protocol = session.kind === 'desktop' && session.engine ? session.engine.toUpperCase() : undefined
    const kind = session.kind === 'desktop' ? copy.desktop : session.kind === 'ssh' ? copy.terminal : copy.files
    const fallbackIcon = session.kind === 'desktop' ? <Monitor size={18} />
      : session.kind === 'ssh' ? <Terminal size={18} /> : <Folder size={18} />
    const current = live?.kind === session.kind ? live : undefined
    const state = connected ? (current?.state ?? (inventory ? 'disconnected' : session.state))
      : recovering ? 'reconnecting' : 'disconnected'
    const item: SessionSwitcherItem = {
      id: session.id,
      title: name(session),
      icon: host?.iconId && connected && icons
        ? <RemoteHostIcon hostId={host.id} iconId={host.iconId} icons={icons} compact fallbackIcon={fallbackIcon} />
        : fallbackIcon,
      detail: profile?.name || session.name || kind,
      context: originLabel || protocol || host?.name,
      ...tabStatus(state, copy),
    }
    return { item, origin, hostName: host?.name }
  })

  return <div className={styles['session-toolbar']}>
    <SessionTabStrip appearance="workspace" className={styles['session-rail']} ariaLabel={copy.sessions} activeId={selected}
      contentKey={entries.map(({ item }) => `${item.id}:${item.status}:${item.title}`).join('|')}
      scrollLeftLabel={copy.scrollTabsLeft} scrollRightLabel={copy.scrollTabsRight}>
      {entries.map(({ item, origin, hostName }) => {
        const source = origin === 'remote' ? <Monitor size={12} strokeWidth={2} />
          : origin === 'mcp' ? <Bot size={12} strokeWidth={2} /> : undefined
        const description = [item.title, item.detail === item.title ? undefined : item.detail,
          item.context, hostName === item.context ? undefined : hostName, item.statusLabel].filter(Boolean).join(' · ')
        return <SessionTabButton key={item.id} data-session-tab-id={item.id} id={`remote-session-tab-${item.id}`}
          active={item.id === selected} role="tab" aria-selected={item.id === selected} aria-controls={`remote-session-${item.id}`}
          aria-label={source ? `${item.title} · ${item.context} · ${item.statusLabel}` : undefined}
          icon={item.icon} sourceIndicator={source} label={item.title} status={item.status} statusLabel={item.statusLabel}
          closeLabel={copy.closeView} tooltipTitle={description}
          onClick={() => select(item.id)} onClose={() => close(item.id)} />
      })}
    </SessionTabStrip>
    <Tooltip title={copy.split}><Button className={styles['split-toggle']} type="text" disabled={!canSplit}
      aria-label={copy.split} aria-pressed={split} icon={<Columns2 size={16} />} onClick={onToggleSplit} /></Tooltip>
    <SessionSwitcher items={entries.map(({ item }) => item)} label={copy.sessionList} activeId={selected} onSelect={select} />
  </div>
}

function tabStatus(state: string, copy: RemoteCopy): Pick<SessionSwitcherItem, 'status' | 'statusLabel'> {
  switch (state) {
    case 'connected':
    case 'streaming': return { status: 'connected', statusLabel: copy.connected }
    case 'connecting': return { status: 'connecting', statusLabel: copy.connecting }
    case 'waiting_trust':
    case 'waiting_host_trust': return { status: 'waiting_host_trust', statusLabel: copy.sessionWaitingForTrust }
    case 'ready': return { status: 'connecting', statusLabel: copy.sessionPreparingViewer }
    case 'reattach_wait': return { status: 'reconnecting', statusLabel: copy.sessionWaitingToReattach }
    case 'reconnecting': return { status: 'reconnecting', statusLabel: copy.recovering }
    case 'stopping': return { status: 'closing', statusLabel: copy.sessionClosing }
    case 'failed': return { status: 'failed', statusLabel: copy.failed }
    default: return { status: 'disconnected', statusLabel: copy.disconnected }
  }
}
