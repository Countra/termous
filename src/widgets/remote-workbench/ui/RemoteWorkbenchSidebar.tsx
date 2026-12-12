import { useRef, type ReactNode } from 'react'
import { Button, Input, Popconfirm, Spin, Tabs, Tooltip, type InputRef } from 'antd'
import { Circle, Folder, Layers, Monitor, RefreshCw, Search, SearchX, Server, ShieldCheck, Terminal, X } from 'lucide-react'
import type { Host, RemoteHostIcons, Session } from '#entities/remote-control'
import type { RemoteCopy } from '#features/remote-control'
import { uiStyles, WorkspaceEmptyState } from '#shared/ui'
import { filterRemoteSessions, type RemoteResources, type HostSort, type RemoteResourceFilters, type RemoteResourceTab } from '../model/resources'
import { RemoteConnectionIcon } from './RemoteHostIcon'
import { RemoteHostSortMenu } from './RemoteHostSortMenu'
import { RemoteHostList } from './RemoteHostList'
import styles from './RemoteResources.module.scss'

interface Props {
  hidden: boolean
  copy: RemoteCopy
  tab: RemoteResourceTab
  filters: RemoteResourceFilters
  resources: RemoteResources
  onHostSort(order: HostSort): void
  deviceName?: string
  openDeviceDesktop?: () => void
  icons?: RemoteHostIcons
  selectedSession?: string
  ready: boolean
  creating: boolean
  refreshEnabled: boolean
  refreshing: boolean
  inventoryLoading: boolean
  children: ReactNode
  onTabChange(tab: RemoteResourceTab): void
  onFilterChange(tab: RemoteResourceTab, value: string): void
  refresh(): void
  name(session: Session): string
  open(session: Session): void
  end(session: Session): void
  create(id: string, kind: 'ssh' | 'files' | 'desktop'): void
}

export function RemoteWorkbenchSidebar({ hidden, copy, tab, filters, resources, onHostSort, deviceName, openDeviceDesktop, icons, selectedSession, ready, creating,
  refreshEnabled, refreshing, inventoryLoading, children, onTabChange, onFilterChange, refresh, name, open, end, create }: Props) {
  const searchField = useRef<InputRef>(null)
  const hostsScroll = useRef<HTMLDivElement>(null)
  const sessionsScroll = useRef<HTMLDivElement>(null)
  const { hosts, localHost, sessionHost } = resources
  const sessions = filterRemoteSessions(resources, filters.sessions, copy, name)
  const searchLabel = tab === 'hosts' ? copy.searchConnections : copy.searchSessions
  const searchingSessions = Boolean(filters.sessions.trim())
  const SessionEmptyIcon = searchingSessions ? SearchX : Layers

  function changeFilter(value: string) {
    if (value === filters[tab]) return
    const scroll = tab === 'hosts' ? hostsScroll.current : sessionsScroll.current
    if (scroll) scroll.scrollTop = 0
    onFilterChange(tab, value)
  }

  function clearSearch() {
    changeFilter('')
    searchField.current?.focus({ preventScroll: true })
  }

  const clearSearchAction = <Button className={styles['empty-action']} type="link" size="small" onClick={clearSearch}>{copy.clearSearch}</Button>
  const showHostsAction = (hosts.length > 0 || localHost || openDeviceDesktop) && <Button className={styles['empty-action']} type="link" size="small" onClick={() => {
    onTabChange('hosts')
    searchField.current?.focus({ preventScroll: true })
  }}>{hosts.length ? copy.viewHosts : copy.allConnections}</Button>
  const pending = inventoryLoading && <div className={styles['sidebar-loading']} role="status"><Spin size="small" />{copy.loadingResources}</div>

  return <aside id="remote-resources" className={styles.sidebar} aria-hidden={hidden || undefined} inert={hidden} aria-label={copy.resources}>
    {children}
    <Tabs className={styles['resource-tabs']} activeKey={tab} destroyOnHidden={false} tabBarGutter={0}
      classNames={{ header: styles['resource-tab-nav'], body: styles['resource-tab-body'], content: styles['resource-tab-content'] }}
      onChange={key => onTabChange(key === 'sessions' ? 'sessions' : 'hosts')}
      renderTabBar={(props, TabBar) => <div className={styles['resource-toolbar']}>
        <TabBar {...props} />
        <div className={styles['search-row']}>
          <Input ref={searchField} className={`${uiStyles['search-input']} ${uiStyles['compact-search-input']} ${styles.search} termous-search-input`}
            variant="borderless" prefix={<Search size={14} aria-hidden="true" />} placeholder={searchLabel} aria-label={searchLabel}
            value={filters[tab]} onChange={event => changeFilter(event.target.value)} allowClear
            onKeyDown={event => {
              if (event.key !== 'Escape' || !filters[tab] || event.nativeEvent.isComposing || event.keyCode === 229) return
              event.preventDefault()
              event.stopPropagation()
              clearSearch()
            }} />
          {tab === 'hosts' && <RemoteHostSortMenu copy={copy} sort={resources.order} onChange={next => {
            if (hostsScroll.current) hostsScroll.current.scrollTop = 0
            onHostSort(next)
          }} />}
          <Tooltip title={copy.refresh} trigger={['hover', 'focus']}>
            <Button className={styles.refresh} type="text" disabled={!refreshEnabled} aria-label={copy.refresh} aria-busy={refreshing}
              icon={<RefreshCw size={14} aria-hidden="true" className={refreshing ? styles.refreshing : undefined} />} onClick={refresh} />
          </Tooltip>
        </div>
      </div>}
      items={[
        { key: 'hosts', label: <span className={styles['resource-tab']}><Server size={14} aria-hidden="true" />{copy.hosts}{hosts.length > 0 && <small aria-hidden="true">{hosts.length}</small>}</span>,
          children: <div ref={hostsScroll} className={styles['sidebar-scroll']}>
            {pending || <RemoteHostList hosts={hosts} localHost={localHost} icons={icons} filter={filters.hosts} disabled={creating || !ready}
              copy={copy} clearSearchAction={clearSearchAction} create={create} deviceName={deviceName} openDesktop={openDeviceDesktop} />}
          </div> },
        { key: 'sessions', label: <span className={styles['resource-tab']}><Layers size={14} aria-hidden="true" />{copy.sessions}<small aria-hidden="true">{resources.sessions.length}</small></span>,
          children: <div ref={sessionsScroll} className={styles['sidebar-scroll']}>
            {pending || (sessions.length > 0 ? <div className={styles.resources}>
              {sessions.map(session => <RemoteSessionRow key={session.id} session={session} title={name(session)}
                host={sessionHost(session)} icons={icons} localHost={localHost} selected={session.id === selectedSession}
                ready={ready} copy={copy} open={open} end={end} />)}
            </div> : <WorkspaceEmptyState className={styles['sidebar-empty']}
              icon={<SessionEmptyIcon size={18} strokeWidth={1.7} aria-hidden="true" />} title={searchingSessions ? copy.noMatchingSessions : copy.noSessions}
              description={searchingSessions ? undefined : copy.noSessionsHint} action={searchingSessions ? clearSearchAction : showHostsAction} />)}
          </div> },
      ]} />
    <div className={styles['sidebar-note']}><ShieldCheck size={14} aria-hidden="true" /><span>{copy.emptyHint}</span></div>
  </aside>
}

function RemoteSessionRow({ session, title, host, icons, localHost, selected, ready, copy, open, end }: {
  session: Session; title: string; host?: Host; icons?: RemoteHostIcons; localHost?: Host; selected: boolean; ready: boolean; copy: RemoteCopy
  open(session: Session): void; end(session: Session): void
}) {
  const kind = session.kind === 'desktop' ? copy.desktop : session.kind === 'ssh' ? copy.terminal : copy.files
  const Icon = session.kind === 'desktop' ? Monitor : session.kind === 'ssh' ? Terminal : Folder
  const connected = ['connected', 'ready', 'streaming', 'reattach_wait'].includes(session.state)
  const connecting = ['connecting', 'reconnecting'].includes(session.state)
  const status = connected ? copy.connected : connecting ? copy.connecting : copy.disconnected

  return <div className={styles['session-row']} data-current={selected}>
    <button type="button" className={styles.session} disabled={!ready} aria-label={title} aria-current={selected ? 'page' : undefined}
      title={`${title} · ${session.origin === 'remote' ? copy.remoteSession : copy.localSession}`} onClick={() => open(session)}>
      <span className={`${styles['resource-icon']} ${session.kind === 'files' ? styles['files-icon'] : ''}`}><RemoteConnectionIcon host={host} icons={icons}><Icon size={15} aria-hidden="true" /></RemoteConnectionIcon></span>
      <span className={styles['session-copy']}><strong>{title}</strong><small>
        <span>{host && host === localHost ? copy.localConnections : host?.name || kind}</span><Circle size={5} fill="currentColor" aria-hidden="true" className={styles['session-status']}
          data-state={connected ? 'connected' : connecting ? 'connecting' : 'disconnected'} />{status}
      </small></span>
    </button>
    <Popconfirm title={copy.closeSession} description={copy.closeSessionHint} okText={copy.confirm} cancelText={copy.cancel} onConfirm={() => end(session)}>
      <Tooltip title={copy.closeSession}><Button className={styles['end-session']} type="text" size="small" disabled={!ready}
        icon={<X size={13} aria-hidden="true" />} aria-label={`${copy.closeSession} · ${title}`} /></Tooltip>
    </Popconfirm>
  </div>
}
