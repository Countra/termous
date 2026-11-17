import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareCodingAgentShutdown } from './shutdown.ts'

const config = { apiBaseUrl: 'http://127.0.0.1:1234', apiToken: 'fixture', version: '0.0.0' }
const snapshot = { connection: { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }, sequence: 1, closing: false, sessions: [{ id: 'thread', title: '', preview: '', directory: '', created_at: 1, updated_at: 1, loaded: true, status: 'inProgress' }], interactions: [] }

test('取消退出不会登记停止意图或发送原生操作', async (t) => {
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => { requests.push(init.method!); return Response.json(snapshot) })
  assert.equal(await prepareCodingAgentShutdown(config, async (active) => { assert.equal(active, 1); return false }), null)
  assert.deepEqual(requests, ['GET'])
})

test('确认退出可续期，其他模块阻止退出后可以释放停止意图', async (t) => {
  const requests: { method: string; body?: string }[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => { requests.push({ method: init.method!, body: init.body as string }); return Response.json(snapshot) })
  const intent = await prepareCodingAgentShutdown(config, async () => true)
  assert.ok(intent)
  await intent.renew(); await intent.release()
  assert.deepEqual(requests.map((r) => r.method), ['GET', 'POST', 'POST', 'DELETE'])
  assert.deepEqual(JSON.parse(requests[1].body!), { source_id: 'source', generation: 'one' })
})

test('无法获取活动状态时不静默批准停止', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }))
  await assert.rejects(prepareCodingAgentShutdown(config, async () => { assert.fail('不应在状态未知时确认'); return true }))
})

test('原生目标轮次间仍需退出确认，未加载的历史目标不算活动执行', async (t) => {
  const goal = { available: true, value: { objective: 'fixture', status: 'active', token_budget: null, tokens_used: 0, time_used_seconds: 0, created_at: 1, updated_at: 1 } }
  let loaded = true
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...snapshot, sessions: [{ ...snapshot.sessions[0], status: 'idle', loaded, goal }] }))
  assert.equal(await prepareCodingAgentShutdown(config, async (active) => { assert.equal(active, 1); return false }), null)
  loaded = false
  assert.ok(await prepareCodingAgentShutdown(config, async () => { assert.fail('未加载历史不能执行'); return false }))
})
