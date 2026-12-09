import assert from 'node:assert/strict'
import test from 'node:test'
import type { WebContents } from 'electron'
import { WebSocketServer } from 'ws'
import type { AppConfig, RemoteConnectionStatusSnapshot, RemoteConnectionStatusState } from '#common/contracts'
import { RemoteConnectionPresentation } from './connectionPresentation.ts'
import { RemoteCore } from './core.ts'

test('文件直传使用精确的父连接代次，保留正在恢复的状态', { timeout: 5000 }, async t => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>(resolve => server.once('listening', resolve))
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address !== 'string')
  const core = new RemoteCore(async () => ({ apiBaseUrl: `http://127.0.0.1:${address.port}`, apiToken: 'fixture-token' }) as AppConfig)
  const snapshot: RemoteConnectionStatusSnapshot = {
    instance_id: 'core', generation: 'account', revision: 1, available: true, signaling: 'online', close_results: [],
    connections: [{ direction: 'inbound', phase: 'recovering', connection_id: 'parent', connection_generation: '2', device: { id: 'peer' } }],
  }
  const presentation = new RemoteConnectionPresentation(core, () => [])
  t.after(() => presentation.close())
  let onSnapshot: (value: RemoteConnectionStatusState) => void
  const initial = new Promise<RemoteConnectionStatusState>(resolve => { onSnapshot = resolve })
  presentation.subscribe({
    id: 1, once() {}, isDestroyed: () => false, send: (_event: string, next: RemoteConnectionStatusState) => onSnapshot(next),
  } as unknown as WebContents)
  const socket = await new Promise<import('ws').WebSocket>(resolve => server.once('connection', resolve))
  socket.send(JSON.stringify(snapshot))
  await initial

  const parent = { generation: 'account', connection_id: 'parent', connection_generation: '2' }
  assert.throws(() => presentation.authorizeTransfer(parent), /remote_recovering/)
  assert.throws(() => presentation.authorizeTransfer({ ...parent, connection_generation: '1' }), /remote_file_transfer_disconnected/)

  const ready = new Promise<RemoteConnectionStatusState>(resolve => { onSnapshot = resolve })
  socket.send(JSON.stringify({ ...snapshot, revision: 2, connections: [{ ...snapshot.connections[0], phase: 'connected', file_transfer: true }] }))
  await ready
  assert.doesNotThrow(() => presentation.authorizeTransfer(parent))
})
