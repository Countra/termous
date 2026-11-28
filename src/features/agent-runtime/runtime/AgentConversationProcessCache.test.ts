import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentConversationPage, AgentConversationContent, AgentConversationOptions } from '#entities/agent'
import { agentMessageFixture, agentRunFixture, agentTextPartFixture } from '../model/agentRuntimeTestFixtures.ts'
import { AgentConversationReader } from './AgentConversationReader.ts'
import { agentDisplaySize, agentDisplayUnits } from './agentConversationBudget.ts'

const session = 'ags-session'
function page(ids = ['message'], scope: AgentConversationContent['scope'] = 'final_answer', count = 1, text = '正文'): AgentConversationPage {
  return { items: ids.map(id => ({
    message: agentMessageFixture({ id, status: 'completed', parts: Array.from({ length: count }, (_, i) => agentTextPartFixture({
      id: `${id}-${scope}-${i}`, message_id: id, sequence: i + 1, text,
    })) }),
    content: { version: 1, scope, run_id: `run-${id}`, generation: 1, run_revision: 2, response_id: `response-${id}`, stop_reason: 'stop', has_process: true },
  })), has_older: false, has_newer: false }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

test('首次展开才读取，收起保留已读页，重复展开只激活缓存', async () => {
  let reads = 0
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async () => { reads++; return page(['message'], 'process') } })
  await reader.load(session)
  assert.equal(reads, 0)
  await reader.loadProcess(session, 'message')
  const items = reader.process('message')!.items
  for (let i = 0; i < 4; i++) {
    reader.releaseProcess('message')
    assert.equal(reader.process('message')!.active, false)
    assert.equal(reader.process('message')!.items, items)
    await reader.loadProcess(session, 'message')
    assert.equal(reader.process('message')!.active, true)
    assert.equal(reader.process('message')!.items, items)
  }
  assert.equal(reads, 1)
})

test('多页过程保留读取窗口与边界游标，重新展开不退回首页', async () => {
  const requests: Array<AgentConversationOptions | undefined> = []
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async (_session, _message, options) => {
      requests.push(options)
      const value = page(['message'], 'process')
      value.items[0]!.message.parts = [agentTextPartFixture({ id: options?.cursor ? 'earlier' : 'later', sequence: options?.cursor ? 1 : 2 })]
      return { ...value, before_cursor: 'process-before', has_older: !options?.cursor }
    } })
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  await reader.loadProcess(session, 'message', 'before')
  const cached = reader.process('message')!
  reader.releaseProcess('message')
  await reader.loadProcess(session, 'message')
  assert.equal(requests.length, 2)
  assert.equal(requests[1]!.cursor, 'process-before')
  assert.equal(reader.process('message')!.pages, cached.pages)
  assert.deepEqual(reader.process('message')!.items[0]!.message.parts.map(part => part.id), ['earlier', 'later'])
})

test('收起取消在途翻页，迟到结果不覆盖重新激活的已读页', async () => {
  let reads = 0
  const pending = deferred<AgentConversationPage>()
  let signal: AbortSignal | undefined
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async (_session, _message, options) => {
      reads++
      if (options?.direction) { signal = options.signal; return pending.promise }
      return { ...page(['message'], 'process'), before_cursor: 'earlier', has_older: true }
    } })
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  const items = reader.process('message')!.items
  const reading = reader.loadProcess(session, 'message', 'before')
  reader.releaseProcess('message')
  assert.equal(signal?.aborted, true)
  await reader.loadProcess(session, 'message')
  pending.resolve(page(['message'], 'process', 2, '迟到页'))
  await reading
  assert.equal(reads, 2)
  assert.equal(reader.process('message')!.items, items)
  assert.equal(reader.process('message')!.active, true)
  assert.equal(reader.process('message')!.loading, false)
  assert.equal(reader.process('message')!.error, undefined)
})

test('翻页失败保留已读页，重试沿用失败页的方向和游标', async () => {
  const requests: Array<AgentConversationOptions | undefined> = []
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async (_session, _message, options) => {
      requests.push(options)
      if (requests.length === 2) throw new Error('page_failed')
      return { ...page(['message'], 'process'), before_cursor: 'earlier', has_older: true }
    } })
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  const first = reader.process('message')!.pages[0]
  await reader.loadProcess(session, 'message', 'before')
  assert.equal(reader.process('message')!.pages[0], first)
  assert.equal(reader.process('message')!.error, 'page_failed')
  await reader.loadProcess(session, 'message')
  assert.equal(requests[2]!.direction, 'before')
  assert.equal(requests[2]!.cursor, 'earlier')
  assert.equal(reader.process('message')!.pages.length, 2)
  assert.equal(reader.process('message')!.error, undefined)
})

test('首次读取失败不缓存为成功，收起后可重新展开读取', async () => {
  let reads = 0
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async () => { if (++reads === 1) throw new Error('read_failed'); return page(['message'], 'process') } })
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  assert.equal(reader.process('message')!.error, 'read_failed')
  reader.releaseProcess('message')
  await reader.loadProcess(session, 'message')
  assert.equal(reads, 2)
  assert.equal(reader.process('message')!.pages.length, 1)
})

test('重新读取相同回复保留已加载的请求明细，新执行代次不继承旧统计', async () => {
  let generation = 1, revision = 2
  const usage = (request_index: number) => ({ request_index, purpose: 'response' as const, outcome: 'completed' as const,
    tool_count: 0, schema_bytes: 0, schema_tokens_estimate: 0, images: [], duration_ms: 1,
    usage: { input_tokens: 1, output_tokens: 1, cache_read_tokens: 0, cache_write_tokens: 0, reasoning_tokens: 0, total_tokens: 2, estimated: false } })
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async () => {
      const value = page()
      value.items[0]!.content.generation = generation
      value.items[0]!.content.run_revision = revision
      value.items[0]!.message.request_usage = [{ ...usage(2), duration_ms: revision }]
      return value
    },
    messageProcess: async () => {
      const value = page(['message'], 'process')
      value.items[0]!.message.request_usage = [usage(1)]
      return value
    } })
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  reader.releaseProcess('message')
  await reader.load(session)
  assert.deepEqual(reader.window(session)!.items[0]!.message.request_usage?.map(value => value.request_index), [1, 2])
  revision = 3
  await reader.refresh(agentRunFixture({ id: 'run-message', assistant_message_id: 'message', status: 'completed', revision }))
  assert.deepEqual(reader.window(session)!.items[0]!.message.request_usage?.map(value => value.request_index), [1, 2])
  assert.equal(reader.window(session)!.items[0]!.message.request_usage?.find(value => value.request_index === 2)?.duration_ms, 3)
  generation = 2
  await reader.load(session)
  assert.deepEqual(reader.window(session)!.items[0]!.message.request_usage?.map(value => value.request_index), [2])
  assert.equal(reader.process('message'), undefined)
})

test('切换会话清理局部翻页错误，返回时直接恢复已读缓存', async () => {
  let reads = 0
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async (_session, _message, options) => {
      reads++
      if (options?.direction) throw new Error('page_failed')
      return { ...page(['message'], 'process'), before_cursor: 'earlier', has_older: true }
    } })
  reader.select(session)
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  await reader.loadProcess(session, 'message', 'before')
  assert.equal(reader.process('message')!.error, 'page_failed')
  reader.select('other')
  reader.select(session)
  await reader.loadProcess(session, 'message')
  assert.equal(reads, 2)
  assert.equal(reader.process('message')!.error, undefined)
  assert.equal(reader.process('message')!.active, true)
})

test('缓存绑定回复身份、代次和 Run revision，更新后必须重新读取', async () => {
  for (const change of [{ response_id: 'new-response' }, { generation: 2 }, { run_revision: 3 }]) {
    let metadata = page().items[0]!.content, reads = 0
    const reader = new AgentConversationReader({ conversationSupported: true,
      conversation: async () => { const value = page(); value.items[0]!.content = metadata; return value },
      messageProcess: async () => { reads++; const value = page(['message'], 'process'); value.items[0]!.content = { ...metadata, scope: 'process' }; return value } })
    await reader.load(session)
    await reader.loadProcess(session, 'message')
    reader.releaseProcess('message')
    metadata = { ...metadata, ...change }
    await reader.load(session)
    assert.equal(reader.process('message'), undefined)
    await reader.loadProcess(session, 'message')
    assert.equal(reads, 2)
  }
})

test('过程与最终正文共用片段预算，优先淘汰最久未使用的已收起缓存', async () => {
  const ids = ['a', 'b', 'c', 'd']
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(ids),
    messageProcess: async (_session, id) => page([id], 'process', 50) })
  await reader.load(session)
  for (const id of ['a', 'b', 'c', 'a']) { await reader.loadProcess(session, id); reader.releaseProcess(id) }
  await reader.loadProcess(session, 'd')
  assert.equal(reader.process('b'), undefined)
  assert.equal(reader.process('a')!.pages.length, 1)
  assert.equal(reader.process('c')!.pages.length, 1)
  assert.equal(reader.process('d')!.active, true)
  const windows = [reader.window(session)!, ...ids.flatMap(id => reader.process(id) ? [reader.process(id)!] : [])]
  assert.ok(windows.reduce((sum, window) => sum + agentDisplayUnits(window.items), 0) <= 200)
})

test('字节预算同样约束已收起缓存，不因片段数量少而无限保留大正文', async () => {
  const ids = ['a', 'b', 'c', 'd'], text = 'x'.repeat(2 * 1024 * 1024)
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(ids),
    messageProcess: async (_session, id) => page([id], 'process', 1, text) })
  await reader.load(session)
  for (const id of ids) { await reader.loadProcess(session, id); reader.releaseProcess(id) }
  assert.equal(reader.process('a'), undefined)
  const windows = [reader.window(session)!, ...ids.flatMap(id => reader.process(id) ? [reader.process(id)!] : [])]
  assert.ok(windows.reduce((sum, window) => sum + agentDisplaySize(window.items), 0) <= 16 * 1024 * 1024)
})

test('会话切换只退出过程展示，返回时可复用；删除或清理必须回收缓存', async () => {
  let reads = 0
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async () => { reads++; return page(['message'], 'process') } })
  reader.select(session)
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  reader.select('other')
  assert.equal(reader.process('message')!.active, false)
  reader.select(session)
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  assert.equal(reads, 1)
  reader.remove(session)
  assert.equal(reader.process('message'), undefined)
  await reader.load(session)
  await reader.loadProcess(session, 'message')
  reader.clear()
  assert.equal(reader.process('message'), undefined)
  assert.equal(reader.window(session), undefined)
})

test('只有活动而无正文片段的过程页同样可缓存，重复读取会合并为一次请求', async () => {
  let reads = 0
  const pending = deferred<AgentConversationPage>()
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(),
    messageProcess: async () => { reads++; return pending.promise } })
  await reader.load(session)
  const reading = reader.loadProcess(session, 'message')
  await reader.loadProcess(session, 'message')
  assert.equal(reads, 1)
  const activity = page(['message'], 'process', 0)
  activity.items[0]!.message.compactions = [{ compaction_id: 'compact', status: 'completed', reason: 'threshold',
    assistant_message_id: 'message', after_part_sequence: 0, tokens_before: 100, tokens_after: 80, created_at: '2026-11-15T00:00:00Z' }]
  pending.resolve(activity)
  await reading
  reader.releaseProcess('message')
  await reader.loadProcess(session, 'message')
  assert.equal(reads, 1)
  assert.equal(reader.process('message')!.items[0]!.message.parts.length, 0)
  assert.equal(reader.process('message')!.items[0]!.message.compactions?.[0]?.compaction_id, 'compact')
})

test('会话缓存按最近访问保留三个范围，淘汰会话时一并回收其过程', async () => {
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async id => { const value = page([`message-${id}`]); value.items[0]!.message.session_id = id; return value },
    messageProcess: async (id, messageId) => { const value = page([messageId], 'process'); value.items[0]!.message.session_id = id; return value } })
  for (const id of ['a', 'b', 'c', 'a', 'd']) {
    reader.select(id)
    await reader.load(id)
    await reader.loadProcess(id, `message-${id}`)
    reader.releaseProcess(`message-${id}`)
  }
  assert.equal(reader.window('b'), undefined)
  assert.equal(reader.process('message-b'), undefined)
  for (const id of ['a', 'c', 'd']) {
    assert.ok(reader.window(id))
    assert.ok(reader.process(`message-${id}`))
  }
})
