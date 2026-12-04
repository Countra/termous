import assert from 'node:assert/strict'
import test from 'node:test'
import { WebSocketServer, type WebSocket } from 'ws'
import type { AppConfig, RemoteConnectionStatusSnapshot, RemoteConnectionStatusState } from '#common/contracts'
import { RemoteCore } from './core.ts'
import { decodeConnectionStatus, RemoteConnectionStatusStream } from './connectionStatus.ts'

test('连接状态与关闭通知只接受协议中的字符串值', () => {
  const state = { instance_id: 'core', generation: 'account', revision: 1, available: true, signaling: 'online' }
  const row = { direction: 'inbound', phase: 'connected', connection_id: 'link', connection_generation: '1', device: { id: 'device' } }
  const receipt = { connection_id: 'link', closed: true, notification: 'sent' }
  const decode = (connection: object, close: object) => decodeConnectionStatus(JSON.stringify({ ...state, connections: [connection], close_results: [close] }))
  assert(decode(row, receipt))
  assert.equal(decode({ ...row, phase: ['connected'] }, receipt), undefined)
  assert.equal(decode({ ...row, phase: { toString: null } }, receipt), undefined)
  assert.equal(decode(row, { ...receipt, notification: ['sent'] }), undefined)
})

test('通过本机认证接收连接快照，校验点击时的连接实例，断线后拒绝旧操作', { timeout: 5000 }, async t => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  await new Promise<void>(resolve => server.once('listening', resolve))
  t.after(() => server.close())
  const address = server.address()
  assert(address && typeof address !== 'string')
  const core = new RemoteCore(async () => ({ apiBaseUrl: `http://127.0.0.1:${address.port}`, apiToken: 'fixture-token' }) as AppConfig)
  const snapshot: RemoteConnectionStatusSnapshot = { instance_id: 'core', generation: 'account', revision: 1, available: true, signaling: 'online', connections: [
    { direction: 'outbound', phase: 'connected', connection_id: 'connection', connection_generation: '1', operation_id: 'operation', device: { id: 'peer', name: '测试设备' } },
  ], close_results: [] }
  let onState: (value: RemoteConnectionStatusState) => void = () => undefined
  const gotConnection = new Promise<RemoteConnectionStatusState>(resolve => { onState = resolve })
  const accepted = new Promise<WebSocket>(resolve => {
    server.once('connection', (socket, request) => {
      assert.equal(request.headers['x-termous-token'], 'fixture-token')
      assert.equal(request.url, '/api/v1/remote-control/connection-status/events')
      socket.send(JSON.stringify(snapshot))
      resolve(socket)
    })
  })
  const stream = new RemoteConnectionStatusStream(core, value => onState(value))
  t.after(() => stream.close())
  const socket = await accepted
  assert.deepEqual(await gotConnection, { snapshot, stale: false })
  const selection = { generation: 'account', instance_id: 'core', operation_id: 'operation' }
  assert.equal(stream.select(selection).row.connection_id, 'connection')
  assert.throws(() => stream.select({ ...selection, connection_generation: '1' }), /remote_connection_unavailable/)
  assert.throws(() => stream.select({ ...selection, instance_id: 'previous-core' }), /remote_connection_unavailable/)
  assert.throws(() => stream.select({ ...selection, connection_id: 'connection', connection_generation: '2' }), /remote_connection_unavailable/)
  const stale = new Promise<RemoteConnectionStatusState>(resolve => { onState = resolve })
  socket.close()
  assert.equal((await stale).stale, true)
  assert.throws(() => stream.select(selection), /remote_connection_unavailable/)
})
