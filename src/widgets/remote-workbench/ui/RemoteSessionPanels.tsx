import type { RemoteDesktopMediaChanged } from '#entities/remote-desktop'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { Button, Spin, Tooltip } from 'antd'
import { Columns2, Folder, Monitor, Terminal } from 'lucide-react'
import type { AppTheme, RemoteLocalTask } from '#common/contracts'
import { type Inventory, isTransientRemoteReadError, RemoteClient, RemoteError, retryRemoteRead, type Session } from '#entities/remote-control'
import { RemoteDesktop, RemoteFeedback, RemoteFiles, RemoteHostKey, RemoteTerminal, remoteErrorText, type RemoteCopy } from '#features/remote-control'
import { useElementWidth } from '#shared/hooks'
import { SessionTabButton, SessionTabStrip } from '#shared/ui'
import styles from './RemoteWorkbench.module.scss'

interface Props {
  onMediaDetails?: RemoteDesktopMediaChanged
  connected?: boolean
  terminalToolsAvailable?: boolean
  snippetsAvailable?: boolean
  onQuote?: (session: Session, text: string) => void
  client: RemoteClient; tabs: Session[]; selected: string; inventory?: Inventory
  localTasks?: RemoteLocalTask[]
  reconnecting?: boolean; reconnect?(session: Session): void
  copy: RemoteCopy; theme: AppTheme; name(session: Session): string
  select(id: string): void; close(id: string): void; changed(): void
}

export function RemoteSessionPanels({ connected = true, terminalToolsAvailable = true, tabs, selected, inventory, copy, name, select, close, ...body }: Props) {
  const [split, setSplit] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const [libraryHost, setLibraryHost] = useState<HTMLDivElement | null>(null)
  const stageWidth = Math.floor(useElementWidth(stage))
  const librarySlot = terminalToolsAvailable && libraryHost ? { host: libraryHost, width: stageWidth } : undefined
  const primary = tabs.find(item => item.id === selected)
  const secondary = tabs.find(item => item.kind !== primary?.kind)
  const paired = split && primary && secondary
  const liveSessions = new Set(inventory?.sessions.map(session => session.id))
  return <div className={styles.panels}>
    <div className={styles['session-toolbar']}>
      <SessionTabStrip className={styles['session-rail']} ariaLabel={copy.sessions} activeId={selected}
        contentKey={tabs.map(session => `${session.id}:${session.state}:${name(session)}`).join('|')}
        scrollLeftLabel={copy.scrollTabsLeft} scrollRightLabel={copy.scrollTabsRight}>
        {tabs.map(session => {
          const status = !connected || inventory && !liveSessions.has(session.id) ? 'disconnected'
            : ['connected', 'ready', 'streaming', 'reattach_wait'].includes(session.state) ? 'connected'
            : session.state === 'connecting' ? 'connecting' : 'disconnected'
          const statusLabel = status === 'connected' ? copy.connected : status === 'connecting' ? copy.connecting : copy.disconnected
          const kind = session.kind === 'desktop' ? copy.desktop : session.kind === 'ssh' ? copy.terminal : copy.files
          const host = inventory?.hosts.find(item => item.id === session.hostId)?.name
          return <SessionTabButton key={session.id} data-session-tab-id={session.id} id={`remote-session-tab-${session.id}`}
            active={session.id === selected} role="tab" aria-selected={session.id === selected} aria-controls={`remote-session-${session.id}`}
            icon={session.kind === 'desktop' ? <Monitor size={16} /> : session.kind === 'ssh' ? <Terminal size={16} /> : <Folder size={16} />}
            label={name(session)} status={status} statusLabel={statusLabel} closeLabel={copy.closeView}
            tooltipTitle={[name(session), host, kind, statusLabel].filter(Boolean).join(' · ')}
            onClick={() => select(session.id)} onClose={() => close(session.id)} />
        })}
      </SessionTabStrip>
      <Tooltip title={copy.split}><Button className={styles['split-toggle']} type="text" disabled={!secondary}
        aria-label={copy.split} aria-pressed={Boolean(paired)} icon={<Columns2 size={16} />} onClick={() => setSplit(value => !value)} /></Tooltip>
    </div>
    <div ref={stage} className={styles['session-stage']}>
      <div className={styles['pane-area']}>
        <div className={`${styles.panes} ${paired ? styles.paired : ''}`}>
          {tabs.map(session => <section key={session.id} id={`remote-session-${session.id}`} role="tabpanel" aria-labelledby={`remote-session-tab-${session.id}`} className={styles.pane} hidden={session.id !== selected && (!paired || session.id !== secondary.id)}>
            <RemoteSessionBody {...body} session={session} inventory={inventory} copy={copy} connected={connected}
              librarySlot={librarySlot} active={session.id === selected || Boolean(paired && session.id === secondary.id)} />
          </section>)}
        </div>
      </div>
      <div ref={setLibraryHost} className={styles['session-library']} />
    </div>
  </div>
}

type BodyProps = Pick<Props, 'client' | 'copy' | 'theme' | 'inventory' | 'localTasks' | 'onMediaDetails' | 'onQuote' | 'changed' | 'reconnect' | 'reconnecting' | 'snippetsAvailable'> & {
  session: Session; active: boolean; connected: boolean
  librarySlot: ComponentProps<typeof RemoteTerminal>['librarySlot']
}

function RemoteSessionBody(props: BodyProps) {
  const { session, inventory } = props
  if (!inventory) return <RemoteSessionView {...props} />
  const current = inventory.sessions.find(item => item.id === session.id && item.kind === session.kind)
  if (current) return <RemoteSessionView {...props} session={current} />
  const profile = inventory.hosts.find(host => host.id === session.hostId)?.connections
    .find(item => item.id === session.profileId && item.kind === session.kind)
  return <RemoteMissingSession {...props} canReconnect={profile?.available === true}
    key={`${session.id}:${session.generation}:${inventory.revision}:${profile?.available}:${profile?.reason}`} />
}

function RemoteMissingSession(props: BodyProps & { canReconnect: boolean }) {
  const { active, canReconnect, client, connected, copy, reconnect, reconnecting, session: previous } = props
  const { id, generation, kind, profileId } = previous
  const [result, setResult] = useState<{ session: Session } | { error: unknown }>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!active || !connected) return
    const abort = new AbortController()
    void retryRemoteRead(() => client.request({
      operation: { case: 'session', value: { action: 'read', sessionId: id, generation } },
    }), abort.signal).then(response => {
      if (abort.signal.aborted) return
      const session = response.result.case === 'session' ? response.result.value : undefined
      if (session?.id !== id || session.generation !== generation || session.kind !== kind || session.profileId !== profileId) {
        throw new RemoteError('remote_resource_changed')
      }
      setResult({ session })
    }).catch(error => { if (!abort.signal.aborted) setResult({ error }) })
    return () => abort.abort()
  }, [active, attempt, client, connected, generation, id, kind, profileId])

  if (!connected) return <div className={styles.loading}><Spin /><span>{copy.recovering}</span></div>
  if (!result) return <div className={styles.loading}><Spin /><span>{copy.loadingResources}</span></div>
  if ('session' in result) return <RemoteSessionView {...props} session={result.session} />

  const code = result.error instanceof RemoteError ? result.error.code : undefined
  const action = canReconnect && reconnect && code === 'remote_session_identity_changed'
    ? <Button type="primary" loading={reconnecting} onClick={() => reconnect(previous)}>{copy.reconnect}</Button>
    : isTransientRemoteReadError(result.error) || code === 'remote_policy_changed'
      ? <Button onClick={() => { setResult(undefined); retry(value => value + 1) }}>{copy.refresh}</Button>
      : undefined
  return <div className={styles.loading}><RemoteFeedback tone="info" message={remoteErrorText(copy, result.error)} action={action} /></div>
}

function RemoteSessionView({ session, inventory, active, connected, client, copy, theme, localTasks, onMediaDetails, onQuote, changed, snippetsAvailable, librarySlot }: BodyProps) {
  if (session.kind === 'desktop') return connected
    ? <RemoteDesktop onMediaDetails={onMediaDetails} client={client} session={session} localTasks={localTasks} changed={changed} active={active} />
    : <div className={styles.loading}><Spin /><span>{copy.recovering}</span></div>
  if (session.hostKeyChallengeId) return <div className={styles.challenge}><RemoteHostKey key={session.hostKeyChallengeId} client={client} session={session} copy={copy} changed={changed} /></div>
  if (session.state !== 'connected') return <div className={styles.loading}>{session.state === 'connecting' ? <Spin /> : <RemoteFeedback tone="info" message={copy.disconnected} />}</div>
  return session.kind === 'ssh' ? <RemoteTerminal onQuote={onQuote ? text => onQuote(session, text) : undefined}
    client={client} session={session} copy={copy} theme={theme} inventoryRevision={inventory?.revision} notesAvailable={connected && active}
    librarySlot={librarySlot} snippetsAvailable={connected && active && snippetsAvailable} />
    : <RemoteFiles client={client} session={session} copy={copy} roots={inventory?.roots ?? []} operations={inventory?.operations ?? []} transfers={inventory?.transfers} localTasks={localTasks} changed={changed} />
}
