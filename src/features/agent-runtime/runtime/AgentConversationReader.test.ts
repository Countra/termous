import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentConversationPage, AgentConversationContent, AgentConversationOptions } from '#entities/agent'
import { agentMessageFixture, agentRunFixture, agentTextPartFixture } from '../model/agentRuntimeTestFixtures.ts'
import { AgentConversationReader, conversationMessages } from './AgentConversationReader.ts'
import { loadAgentFinalText } from './loadAgentFinalText.ts'

const content: AgentConversationContent = { version: 1, scope: 'final_answer', run_id: 'agr-run', generation: 1, run_revision: 2, response_id: 'response', stop_reason: 'stop', has_process: true }
function page(text = '最终正文', scope: AgentConversationContent['scope'] = 'final_answer', count = 1): AgentConversationPage {
  return { items: [{ message: agentMessageFixture({ status: 'completed', parts: Array.from({ length: count }, (_, index) => agentTextPartFixture({ id: `part${index}`, sequence: index + 1, text })) }), content: { ...content, scope } }], before_cursor: 'before', after_cursor: 'after', has_older: false, has_newer: false }
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

test('展示读取取消、切换、删除及迟到过程不会污染新窗口', async () => {
  const pending = deferred<AgentConversationPage>()
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => page(), messageProcess: () => pending.promise })
  reader.select('ags-session')
  await reader.load('ags-session')
  const loading = reader.loadProcess('ags-session', 'agm-assistant')
  reader.select('other')
  pending.resolve(page('迟到过程', 'process'))
  await loading
  assert.equal(reader.process('agm-assistant')?.loading, false)
  assert.equal(reader.process('agm-assistant')?.items.length, 0)
  reader.remove('ags-session')
  assert.equal(reader.window('ags-session'), undefined)
  assert.equal(reader.process('agm-assistant'), undefined)
})

test('完成通知与首次读取交错时补读一次，不把最终投影写入原始消息', async () => {
  const initial = deferred<AgentConversationPage>()
  let reads = 0
  const reader = new AgentConversationReader({ conversationSupported: true, conversation: async () => ++reads === 1 ? initial.promise : page(), messageProcess: async () => page('', 'process') })
  const loading = reader.load('ags-session')
  const run = agentRunFixture({ status: 'completed', revision: 2 })
  await reader.refresh(run)
  const stale = page('过程', 'full'); stale.items[0]!.content.run_revision = 1; stale.items[0]!.message.status = 'streaming'
  initial.resolve(stale)
  await loading
  await new Promise<void>(resolve => setImmediate(resolve))
  assert.equal(reads, 2)
  assert.equal(reader.window('ags-session')?.items[0]?.content.scope, 'final_answer')
  await reader.refresh(run)
  assert.equal(reads, 2)
  const raw = agentMessageFixture({ parts: [agentTextPartFixture({ text: '原始过程' })] })
  const original = { 'ags-session': [raw] }
  const retained = reader.retainRuntime(original, { [run.id]: run }, 'ags-session')
  assert.equal(retained['ags-session'], undefined)
  assert.equal(original['ags-session'][0]?.parts[0]?.kind === 'text' && original['ags-session'][0].parts[0].text, '原始过程')
})

test('外层分页与过程分别沿用服务端游标，展开保留最终窗口', async () => {
  const requests: Array<AgentConversationOptions | undefined> = []
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async (_id, options) => { requests.push(options); return { ...page(), has_older: !options?.cursor } },
    messageProcess: async (_id, _message, options) => { requests.push(options); return { ...page('工具过程', 'process'), before_cursor: 'process-before', has_older: true } },
  })
  await reader.load('ags-session')
  await reader.history('ags-session', 'before')
  assert.equal(requests[1]?.cursor, 'before')
  await reader.loadProcess('ags-session', 'agm-assistant')
  await reader.loadProcess('ags-session', 'agm-assistant', 'before')
  assert.equal(requests[3]?.cursor, 'process-before')
  assert.equal(reader.window('ags-session')?.items[0]?.message.parts.length, 1)
})

test('历史窗口已包含尾页时，加载更新仍可重新读取最新窗口并恢复实时跟随', async () => {
  let reads = 0
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async (_id, options) => { reads++; return { ...page(), has_older: !options?.cursor, has_newer: Boolean(options?.cursor) } },
    messageProcess: async () => page('', 'process') })
  await reader.load('ags-session')
  await reader.history('ags-session', 'before')
  assert.equal(reader.window('ags-session')?.historical, true)
  await reader.history('ags-session', 'after')
  assert.equal(reader.window('ags-session')?.historical, false)
  assert.equal(reads, 3)
  await reader.history('ags-session', 'after')
  assert.equal(reads, 3)
})

test('读取失败保留原窗口，显式重试恢复；正文缓存与实时消息共享上限', async () => {
  let fail = false, identity = 0
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async () => { if (fail) throw new Error('failed'); const value = page('正文', 'full', 50); value.items[0]!.message.id = `message${identity++}`; value.has_older = true; return value },
    messageProcess: async () => page('过程', 'process'),
  })
  await reader.load('ags-session')
  const known = reader.window('ags-session')?.items[0]?.message.id
  fail = true
  await reader.load('ags-session')
  assert.equal(reader.window('ags-session')?.items[0]?.message.id, known)
  assert.equal(reader.window('ags-session')?.error, 'failed')
  fail = false
  await reader.load('ags-session')
  assert.equal(reader.window('ags-session')?.error, undefined)
  for (let i = 0; i < 6; i++) await reader.history('ags-session', 'before')
  const displayParts = reader.window('ags-session')!.items.reduce((n, item) => n + item.message.parts.length, 0)
  assert.ok(displayParts <= 200)
  const run = agentRunFixture()
  const raw = agentMessageFixture({ parts: Array.from({ length: 200 }, (_, i) => agentTextPartFixture({ id: `live${i}`, sequence: i + 1 })) })
  const retained = reader.retainRuntime({ 'ags-session': [raw] }, { [run.id]: run }, 'ags-session')
  assert.ok(reader.window('ags-session')!.items.reduce((n, item) => n + item.message.parts.length, 0) + (retained['ags-session']?.[0]?.parts.length ?? 0) <= 200)
  assert.ok(retained['ags-session']?.[0]?.parts.length)
})

test('最终复制读取全部片段并校验回复身份，不使用预览上限', async () => {
  const requests: string[] = []
  const answer = await loadAgentFinalText({ conversation: async (_session, options) => {
    requests.push(options?.cursor ?? '')
    return { ...page(options?.cursor ? '前段' : '后段'), has_older: !options?.cursor, before_cursor: 'previous' }
  } }, 'ags-session', 'agm-assistant')
  assert.equal(answer, '前段\n\n后段')
  assert.deepEqual(requests, ['', 'previous'])
})

test('超长最终回答只固定一页，展开过程后仍共享 200 片段预算且保留连续游标', async () => {
  let boundary = 250
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async () => {
      boundary -= 50
      const value = page('最终正文', 'final_answer', 50)
      value.items[0]!.message.parts = value.items[0]!.message.parts.map((part, i) => ({ ...part, id: `final${boundary + i}`, sequence: boundary + i + 1 }))
      return { ...value, before_cursor: `before${boundary}`, after_cursor: `after${boundary + 50}`, has_older: true, has_newer: boundary < 200 }
    },
    messageProcess: async () => page('过程', 'process', 50),
  })
  await reader.load('ags-session')
  for (let i = 0; i < 3; i++) await reader.history('ags-session', 'before')
  assert.equal(reader.window('ags-session')!.items[0]!.message.parts.length, 200)
  await reader.loadProcess('ags-session', 'agm-assistant')
  const final = reader.window('ags-session')!
  assert.equal(final.items[0]!.message.parts.length + reader.process('agm-assistant')!.items[0]!.message.parts.length, 200)
  assert.equal(final.pages.length, 3)
  assert.equal(final.pages[0]!.before_cursor, 'before100')
  assert.equal(final.pages[final.pages.length - 1]!.after_cursor, 'after250')
})

test('主展示回复身份变化时立即释放旧过程，迟到结果不能恢复旧内容', async () => {
  let response = 'response'
  const pending = deferred<AgentConversationPage>()
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async () => { const value = page(); value.items[0]!.content.response_id = response; return value },
    messageProcess: () => pending.promise,
  })
  await reader.load('ags-session')
  const old = reader.loadProcess('ags-session', 'agm-assistant')
  response = 'replacement'
  await reader.load('ags-session')
  assert.equal(reader.process('agm-assistant'), undefined)
  pending.resolve(page('旧过程', 'process'))
  await old
  assert.equal(reader.process('agm-assistant'), undefined)
})

test('过程响应必须匹配当前 Run 身份和读取版本，错误范围只在过程区域失败', async () => {
  for (const change of [{ run_id: 'other-run' }, { generation: 2 }, { response_id: 'other-response' }, { version: 2 }, { run_revision: 1 }]) {
    const stale = page('不应显示的过程', 'process')
    Object.assign(stale.items[0]!.content, change)
    const reader = new AgentConversationReader({ conversationSupported: true,
      conversation: async () => page(), messageProcess: async () => stale })
    await reader.load('ags-session')
    await reader.loadProcess('ags-session', 'agm-assistant')
    assert.equal(reader.process('agm-assistant')?.error, 'AGENT_CONVERSATION_STALE')
    assert.equal(reader.process('agm-assistant')?.items.length, 0)
    assert.equal(reader.window('ags-session')?.items[0]?.content.scope, 'final_answer')
  }
})

test('锚点读取失败或取消必须拒绝，不能使用缓存中的同名提问宣布导航成功', async () => {
  const pending = deferred<AgentConversationPage>()
  let failure = false
  const reader = new AgentConversationReader({ conversationSupported: true,
    conversation: async (_id, options) => {
      if (!options?.anchorMessageId) return page()
      if (failure) throw new Error('read_failed')
      return pending.promise
    }, messageProcess: async () => page('过程', 'process'),
  })
  await reader.load('ags-session')
  const navigation = reader.load('ags-session', { anchorMessageId: 'user' })
  const rejected = assert.rejects(navigation, { name: 'AbortError' })
  reader.cancelNavigation()
  pending.resolve(page())
  await rejected
  failure = true
  await assert.rejects(reader.load('ags-session', { anchorMessageId: 'user' }), /read_failed/u)
  assert.equal(reader.window('ags-session')!.items.length, 1)
})

test('完整展示页与实时尾片段按身份合并，最终投影仍与原始过程隔离', () => {
  const full = page('前段', 'full').items[0]!
  const raw = agentMessageFixture({ parts: [agentTextPartFixture({ id: 'tail', sequence: 2, text: '实时尾段' })] })
  const merged = conversationMessages([full], [raw], {})
  assert.deepEqual(merged[0]!.parts.map(part => part.id), ['part0', 'tail'])
  const final = page().items[0]!
  assert.equal(conversationMessages([final], [raw], {})[0], final.message)
})
