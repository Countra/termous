import type { BrowserWindow, WebContents } from 'electron'
import type {
  RemoteAccessLocation, RemoteBootstrap, RemoteConnection, RemoteConnectionCloseReceipt,
  RemoteConnectionDesktopActivity, RemoteConnectionStatusRow, RemoteConnectionStatusState,
} from '#common/contracts'
import { RemoteCore, RemoteCoreError } from './core'
import { RemoteConnectionStatusStream } from './connectionStatus'

export interface RemoteConnectionWindow {
  window: BrowserWindow
  bootstrap: RemoteBootstrap
  operationId: string
  connection?: RemoteConnection
  activity?: RemoteConnectionDesktopActivity
  observedConnection?: string
  endedConnection?: string
}

export class RemoteConnectionPresentation {
  private subscribers = new Map<number, WebContents>()
  private stream: RemoteConnectionStatusStream

  constructor(private core: RemoteCore, private windows: () => Iterable<RemoteConnectionWindow>) {
    this.stream = new RemoteConnectionStatusStream(core, status => this.publish(status))
  }

  subscribe(sender: WebContents) {
    if (!this.subscribers.has(sender.id)) {
      const id = sender.id
      this.subscribers.set(id, sender)
      sender.once('destroyed', () => this.subscribers.delete(id))
    }
    return this.decorate(this.stream.state)
  }

  view(target: unknown): RemoteAccessLocation | null {
    const { row, scope } = this.stream.select(target)
    if (row.direction === 'inbound' && row.connection_id) {
      return { generation: scope.generation, deviceId: row.device.id, connectionId: row.connection_id, desktopAccess: row.desktop_access === true }
    }
    const entry = this.owner(row, scope.generation)
    if (!entry) throw new RemoteCoreError('remote_window_unavailable')
    if (entry.window.isMinimized()) entry.window.restore()
    entry.window.show()
    entry.window.focus()
    return null
  }

  async stop(target: unknown): Promise<RemoteConnectionCloseReceipt | null> {
    const { row, scope, byAttempt } = this.stream.select(target)
    if ((byAttempt || row.phase === 'connecting') && row.direction === 'outbound' && row.operation_id) {
      await this.core.request(`/remote-control/connection-attempts/${encodeURIComponent(row.operation_id)}/cancel`, scope)
      return null
    }
    if (!row.connection_id) throw new RemoteCoreError('remote_connection_unavailable')
    return this.core.request(`/remote-control/connections/${encodeURIComponent(row.connection_id)}/close`, { ...scope, connection_generation: row.connection_generation })
  }

  report(entry: RemoteConnectionWindow, id: unknown, generation: unknown, activity: unknown) {
    if (!entry.connection || id !== entry.connection.id || generation !== entry.connection.scope.generation || id === entry.endedConnection) return
    if (activity === null || typeof activity !== 'object') return
    const { viewing, controlling } = activity as Partial<RemoteConnectionDesktopActivity>
    if (typeof viewing !== 'boolean' || typeof controlling !== 'boolean') return
    if (entry.activity?.viewing === viewing && entry.activity?.controlling === controlling) return
    entry.activity = { viewing, controlling }
    this.publish(this.stream.state)
  }

  changed() { this.publish(this.stream.state) }

  private owner(row: RemoteConnectionStatusRow, generation: string) {
    for (const entry of this.windows()) {
      if (entry.window.isDestroyed() || entry.bootstrap.generation !== generation || entry.bootstrap.deviceId !== row.device.id) continue
      const connection = entry.connection
      if (connection && connection.id === row.connection_id && connection.scope.generation === row.connection_generation && connection.id !== entry.endedConnection) return entry
      if (row.phase === 'connecting' && row.operation_id === entry.operationId) return entry
    }
  }

  private decorate(state: RemoteConnectionStatusState): RemoteConnectionStatusState {
    const snapshot = state.snapshot
    if (!snapshot) return state
    return { ...state, snapshot: { ...snapshot, connections: snapshot.connections.map(row => {
      if (row.direction !== 'outbound') return row
      const entry = this.owner(row, snapshot.generation)
      const activity = row.phase === 'connected' && entry?.connection?.id === row.connection_id ? entry?.activity : undefined
      return { ...row, ...activity, can_focus: !!entry }
    }) } }
  }

  private publish(state: RemoteConnectionStatusState) {
    const snapshot = state.snapshot
    if (snapshot?.available && !state.stale) {
      for (const entry of this.windows()) {
        const connection = entry.connection
        if (!connection || entry.endedConnection === connection.id || entry.bootstrap.generation !== snapshot.generation || entry.window.isDestroyed()) continue
        const row = snapshot.connections.find(row => row.connection_id === connection.id && row.connection_generation === connection.scope.generation)
        if (row) entry.observedConnection = connection.id
        if (row?.phase === 'closing' || !row && (entry.observedConnection === connection.id || snapshot.close_results.some(receipt => receipt.connection_id === connection.id))) {
          entry.endedConnection = connection.id
          entry.activity = undefined
          entry.window.webContents.send('remote:connection-ended', connection.id)
        }
      }
    }
    const value = this.decorate(state)
    for (const sender of this.subscribers.values()) {
      if (!sender.isDestroyed()) sender.send('remote:connection-status-changed', value)
    }
  }

  close() {
    this.stream.close()
    this.subscribers.clear()
  }
}
