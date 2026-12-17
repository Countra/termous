import { WebSocket } from 'ws'
import type { RemoteConnectionSelection, RemoteConnectionStatusSnapshot, RemoteConnectionStatusState } from '#common/contracts'
import { RemoteCore, RemoteCoreError, validId } from './core.ts'

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const linkGeneration = (value: unknown): value is string => typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value)

export function decodeConnectionStatus(data: string): RemoteConnectionStatusSnapshot | undefined {
  let value: unknown
  try { value = JSON.parse(data) } catch { return }
  if (!record(value) || !validId(value.instance_id) || value.generation !== '' && !validId(value.generation)
    || typeof value.revision !== 'number' || !Number.isSafeInteger(value.revision) || value.revision < 1 || typeof value.available !== 'boolean'
    || value.signaling !== 'online' && value.signaling !== 'offline'
    || !Array.isArray(value.connections) || value.connections.length > 40
    || !Array.isArray(value.close_results) || value.close_results.length > 128) return
  if (!value.connections.every(row => record(row) && record(row.device) && validId(row.device.id)
    && (row.device.name === undefined || typeof row.device.name === 'string' && row.device.name.length <= 512)
    && (row.device.platform === undefined || typeof row.device.platform === 'string' && row.device.platform.length <= 128)
    && (row.direction === 'inbound' || row.direction === 'outbound')
    && typeof row.phase === 'string' && ['connecting', 'connected', 'recovering', 'closing'].includes(row.phase)
    && (row.operation_id === undefined || validId(row.operation_id))
    && (row.connection_id === undefined ? row.direction === 'outbound' && validId(row.operation_id) : validId(row.connection_id) && linkGeneration(row.connection_generation))
    && [row.viewing, row.controlling, row.desktop_access, row.file_transfer].every(flag => flag === undefined || typeof flag === 'boolean')
    && (row.transfer_activity === undefined || record(row.transfer_activity) && typeof row.transfer_activity.tasks === 'number'
      && Number.isSafeInteger(row.transfer_activity.tasks) && row.transfer_activity.tasks > 0
      && typeof row.transfer_activity.transferring === 'boolean'))) return
  if (!value.close_results.every(item => record(item) && validId(item.connection_id) && typeof item.closed === 'boolean'
    && typeof item.notification === 'string' && ['pending', 'sent', 'unconfirmed'].includes(item.notification))) return
  return value as unknown as RemoteConnectionStatusSnapshot
}

export class RemoteConnectionStatusStream {
  private socket?: WebSocket
  private retry?: ReturnType<typeof setTimeout>
  private heartbeat?: ReturnType<typeof setTimeout>
  private stopped = false
  private backoff = 1000
  private current: RemoteConnectionStatusState = { snapshot: null, stale: true }
  private readonly core: RemoteCore
  private readonly publish: (state: RemoteConnectionStatusState) => void

  constructor(core: RemoteCore, publish: (state: RemoteConnectionStatusState) => void) {
    this.core = core
    this.publish = publish
    void this.connect()
  }

  get state() { return this.current }

  select(value: unknown) {
    const snapshot = this.current.snapshot
    if (!record(value) || !snapshot?.available || this.current.stale || value.instance_id !== snapshot.instance_id || value.generation !== snapshot.generation) {
      throw new RemoteCoreError('remote_connection_unavailable')
    }
    const target = value as unknown as RemoteConnectionSelection
    const byAttempt = target.connection_id === undefined
    const row = snapshot.connections.find(row => byAttempt
      ? target.connection_generation === undefined && validId(target.operation_id) && row.direction === 'outbound' && row.operation_id === target.operation_id
      : row.connection_id === target.connection_id && row.connection_generation === target.connection_generation && row.operation_id === target.operation_id)
    if (!row || row.phase === 'closing') throw new RemoteCoreError('remote_connection_unavailable')
    return { row, byAttempt, scope: { generation: snapshot.generation, instance_id: snapshot.instance_id } }
  }

  private update(state: RemoteConnectionStatusState) {
    this.current = state
    this.publish(state)
  }

  private async connect() {
    try {
      const config = await this.core.config()
      if (this.stopped) return
      const url = new URL('/api/v1/remote-control/connection-status/events', config.apiBaseUrl)
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
      const socket = new WebSocket(url, { headers: { 'X-Termous-Token': config.apiToken }, handshakeTimeout: 5000, maxPayload: 128 * 1024 })
      this.socket = socket
      let last: RemoteConnectionStatusSnapshot | undefined
      const pulse = () => {
        clearTimeout(this.heartbeat)
        this.heartbeat = setTimeout(() => socket.terminate(), 25_000)
        this.heartbeat.unref()
      }
      socket.on('open', pulse)
      socket.on('ping', () => { if (last) pulse() })
      socket.on('message', (data, binary) => {
        const snapshot = binary ? undefined : decodeConnectionStatus(data.toString())
        if (!snapshot) { socket.terminate(); return }
        if (last?.instance_id === snapshot.instance_id && snapshot.revision <= last.revision) return
        last = snapshot
        pulse()
        this.backoff = 1000
        this.update({ snapshot, stale: false })
      })
      socket.on('error', () => socket.terminate())
      socket.once('close', () => {
        clearTimeout(this.heartbeat)
        this.socket = undefined
        if (!this.stopped && !this.current.stale) this.update({ ...this.current, stale: true })
        this.scheduleRetry()
      })
    } catch {
      this.scheduleRetry()
    }
  }

  private scheduleRetry() {
    if (this.stopped) return
    clearTimeout(this.retry)
    this.retry = setTimeout(() => void this.connect(), this.backoff)
    this.retry.unref()
    this.backoff = Math.min(this.backoff * 2, 15_000)
  }

  close() {
    this.stopped = true
    clearTimeout(this.retry)
    clearTimeout(this.heartbeat)
    this.socket?.terminate()
  }
}
