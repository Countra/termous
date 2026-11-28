import assert from 'node:assert/strict'
import { test } from 'node:test'
import { prepareCodingAgentShutdown, readCodingAgentExitActivity } from './shutdown.ts'

const config = { apiBaseUrl: 'http://127.0.0.1:1234', apiToken: 'fixture', version: '0.0.0' }
const snapshot = { connection: { source_id: 'source', generation: 'one', state: 'connected', capabilities: {} }, sequence: 1, closing: false, sessions: [{ id: 'thread', title: '', preview: '', directory: '', created_at: 1, updated_at: 1, loaded: true, status: 'inProgress' }], interactions: [] }
const pending = { id: 'request', session_id: 'thread', kind: 'question', title: 'fixture', state: 'pending', questions: [], decisions: [], supported: true, blocking: true }

test('外部 Core 通过只读快照获得相同活动摘要', async t => {
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => {
    assert.equal(init.method, 'GET')
    return Response.json({ ...snapshot, interactions: [pending] })
  })
  assert.deepEqual(await readCodingAgentExitActivity(config), { active: 1, pending: 1 })
})

test('取消退出不会登记停止意图或发送原生操作', async (t) => {
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => { requests.push(init.method!); return Response.json(snapshot) })
  assert.equal(await prepareCodingAgentShutdown(config, {
    confirmWhenIdle: false,
    confirm: async activity => { assert.deepEqual(activity, { active: 1, pending: 0 }); return false },
  }), null)
  assert.deepEqual(requests, ['GET'])
})

test('确认退出可续期，其他模块阻止退出后可以释放停止意图', async (t) => {
  const requests: { method: string; body?: string }[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => { requests.push({ method: init.method!, body: init.body as string }); return Response.json(snapshot) })
  const intent = await prepareCodingAgentShutdown(config, { confirmWhenIdle: false, confirm: async () => true })
  assert.ok(intent)
  await intent.renew(); await intent.release()
  assert.deepEqual(requests.map((r) => r.method), ['GET', 'GET', 'POST', 'GET', 'POST', 'DELETE'])
  assert.deepEqual(JSON.parse(requests[2].body!), { source_id: 'source', generation: 'one' })
})

test('无法获取活动状态时不静默批准停止', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }))
  await assert.rejects(prepareCodingAgentShutdown(config, {
    confirmWhenIdle: true,
    confirm: async () => assert.fail('不应在状态未知时确认'),
  }))
})

test('原生目标轮次间仍需退出确认，未加载的历史目标不算活动执行', async (t) => {
  const goal = { available: true, value: { objective: 'fixture', status: 'active', token_budget: null, tokens_used: 0, time_used_seconds: 0, created_at: 1, updated_at: 1 } }
  let loaded = true
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...snapshot, sessions: [{ ...snapshot.sessions[0], status: 'idle', loaded, goal }] }))
  assert.equal(await prepareCodingAgentShutdown(config, {
    confirmWhenIdle: false,
    confirm: async ({ active }) => { assert.equal(active, 1); return false },
  }), null)
  loaded = false
  assert.ok(await prepareCodingAgentShutdown(config, {
    confirmWhenIdle: false,
    confirm: async () => assert.fail('未加载历史不能执行'),
  }))
})

test('只有待答问题时也必须确认，关闭主窗口时空闲状态也确认一次', async (t) => {
  let interactions = [pending]
  t.mock.method(globalThis, 'fetch', async () => Response.json({ ...snapshot, sessions: [], interactions }))
  const confirmations: { active: number; pending: number }[] = []
  const confirm = async (activity: { active: number; pending: number }) => { confirmations.push(activity); return true }
  assert.ok(await prepareCodingAgentShutdown(config, { confirmWhenIdle: false, confirm }))
  interactions = []
  assert.ok(await prepareCodingAgentShutdown(config, { confirmWhenIdle: true, confirm }))
  assert.deepEqual(confirmations, [{ active: 0, pending: 1 }, { active: 0, pending: 0 }])
})

test('等待确认时换了一轮任务，即使数量相同也要重新确认', async (t) => {
  let turn = 'first'
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => {
    requests.push(init.method!)
    return Response.json({ ...snapshot, sessions: [{ ...snapshot.sessions[0], turn_id: turn }] })
  })
  const changed: boolean[] = []
  const intent = await prepareCodingAgentShutdown(config, {
    confirmWhenIdle: true,
    confirm: async (activity, refreshed) => {
      assert.deepEqual(activity, { active: 1, pending: 0 })
      changed.push(refreshed)
      turn = 'second'
      return !refreshed
    },
  })
  assert.equal(intent, null)
  assert.deepEqual(changed, [false, true])
  assert.deepEqual(requests, ['GET', 'GET'])
})

test('登记前刚受理的待答请求会触发重确认，并在提示期间释放意图', async (t) => {
  const requests: string[] = []
  let accepted = false
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => {
    requests.push(init.method!)
    if (init.method === 'POST') accepted = true
    return Response.json({ ...snapshot, interactions: accepted ? [pending] : [] })
  })
  const intent = await prepareCodingAgentShutdown(config, {
    confirmWhenIdle: true,
    confirm: async ({ pending }, changed) => {
      if (!changed) return true
      assert.equal(pending, 1)
      assert.equal(requests[requests.length - 1], 'DELETE')
      return false
    },
  })
  assert.equal(intent, null)
  assert.deepEqual(requests, ['GET', 'GET', 'POST', 'GET', 'DELETE'])
})

test('登记响应丢失时释放可能已生效的退出意图', async (t) => {
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string | URL | Request, init: RequestInit) => {
    requests.push(init.method!)
    if (init.method === 'POST') throw new Error('fixture lost response')
    return Response.json(snapshot)
  })
  await assert.rejects(prepareCodingAgentShutdown(config, { confirmWhenIdle: true, confirm: async () => true }), /lost response/)
  assert.deepEqual(requests, ['GET', 'GET', 'POST', 'DELETE'])
})
