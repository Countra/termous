import type { BrowserWindow, WebContents } from 'electron'
import type {
  RemoteAccessLocation, RemoteBootstrap, RemoteConnection, RemoteConnectionCloseReceipt,
  RemoteConnectionDesktopActivity, RemoteConnectionStatusRow, RemoteConnectionStatusState, RemoteTransferParent,
} from '#common/contracts'
import { RemoteCore, RemoteCoreError } from './core.ts'
import { RemoteConnectionStatusStream } from './connectionStatus.ts'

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
  private subscribers = new Map<number, { sender: WebContents; entry?: RemoteConnectionWindow }>()
  private readonly core: RemoteCore
  private readonly windows: () => Iterable<RemoteConnectionWindow>
  private stream: RemoteConnectionStatusStream

  constructor(core: RemoteCore, windows: () => Iterable<RemoteConnectionWindow>) {
    this.core = core
    this.windows = windows
    this.stream = new RemoteConnectionStatusStream(core, status => this.publish(status))
  }

  subscribe(sender: WebContents, entry?: RemoteConnectionWindow) {
    if (!this.subscribers.has(sender.id)) {
      const id = sender.id
      this.subscribers.set(id, { sender, entry })
      sender.once('destroyed', () => this.subscribers.delete(id))
    }
    return this.forWindow(this.decorate(this.stream.state), entry)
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

  authorizeTransfer(parent: RemoteTransferParent) {
    const { snapshot, stale } = this.stream.state
    if (stale || !snapshot?.available || snapshot.generation !== parent.generation) {
      throw new RemoteCoreError('remote_file_transfer_disconnected')
    }
    const row = snapshot.connections.find(row => row.connection_id === parent.connection_id &&
      row.connection_generation === parent.connection_generation)
    if (row?.phase === 'recovering') throw new RemoteCoreError('remote_recovering')
    if (row?.phase !== 'connected') {
      throw new RemoteCoreError('remote_file_transfer_disconnected')
    }
    if (!row.file_transfer) throw new RemoteCoreError('remote_file_transfer_unsupported')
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

  private forWindow(state: RemoteConnectionStatusState, entry?: RemoteConnectionWindow): RemoteConnectionStatusState {
    if (!entry) return state
    const { snapshot } = state
    const { connection } = entry
    if (!snapshot || !connection || snapshot.generation !== entry.bootstrap.generation || entry.endedConnection === connection.id) {
      return { snapshot: null, stale: true }
    }
    return { ...state, snapshot: { ...snapshot,
      connections: snapshot.connections.filter(row => row.connection_id === connection.id && row.connection_generation === connection.scope.generation),
      close_results: [],
    } }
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
    for (const { sender, entry } of this.subscribers.values()) {
      if (!sender.isDestroyed()) sender.send('remote:connection-status-changed', this.forWindow(value, entry))
    }
  }

  close() {
    this.stream.close()
    this.subscribers.clear()
  }
}
