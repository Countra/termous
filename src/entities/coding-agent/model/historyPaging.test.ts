import assert from 'node:assert/strict'
import test from 'node:test'
import { cachedHistoryPage, latestHistory, prependHistory, refreshHistory } from './historyPaging.ts'
import { applyHistoryEvent } from './historyEvent.ts'
import { continuousHistory, extendHistoryStart } from './continuousHistory.ts'

test('历史刷新只保留同轮同消息的正文完成状态，显式状态由原生历史覆盖', () => {
  const item = { id: 'reply', turn_id: 'one', kind: 'agentMessage', text: '正文' }
  const current = { items: [{ ...item, status: 'completed' }], mode: 'items', truncated: false, dirty: true, revision: 3, evicted: false }
  const other = { ...item, turn_id: 'two' }
  const failed = { ...item, status: 'failed' }
  const page = { items: [item, other], mode: 'items', truncated: false }
  assert.equal(refreshHistory(current, page, 3, 4).items[0].status, 'completed')
  assert.equal(refreshHistory(current, page, 3, 4).items[1].status, undefined)
  assert.equal(refreshHistory(current, { ...page, items: [failed] }, 3, 4).items[0].status, 'failed')
})

test('历史刷新保留同一消息已知的时间，同时接受权威正文和显式时间更正', () => {
  const original = { id: 'reply', turn_id: 'one', kind: 'agentMessage', text: 'partial', started_at_ms: 20, completed_at_ms: 50 }
  const current = { items: [original], mode: 'items', truncated: false, dirty: true, revision: 3, evicted: false }
  const item = { id: 'reply', turn_id: 'one', kind: 'agentMessage', text: 'final', completed_at_ms: 55 }
  const other = { ...item, turn_id: 'two' }
  const result = refreshHistory(current, { items: [item, other], mode: 'items', truncated: false }, 3, 4)
  assert.deepEqual(result.items, [{ ...item, started_at_ms: 20 }, other])
})

test('中止前后的历史补读保留缺失的实时步骤，原生步骤补齐后按身份替换', () => {
  const user = { id: 'question', turn_id: 'turn', kind: 'userMessage', text: '检查输出' }
  const tool = { id: 'command', turn_id: 'turn', kind: 'commandExecution', text: '实时输出', status: 'inProgress' }
  const page = { items: [user], turns: [{ id: 'turn', status: 'inProgress' }], mode: 'items', truncated: false }
  const scope = { generation: 'g', source_id: 's', turn_id: 'turn' }
  const seen = applyHistoryEvent(refreshHistory(undefined, page, 1, 1), { ...scope, type: 'item', sequence: 2, item: tool })
  const beforeStop = refreshHistory(seen, page, 2, 2, seen.items)
  assert.deepEqual(beforeStop.items, [user, tool])

  const stopped = applyHistoryEvent(beforeStop, { ...scope, type: 'turn', sequence: 3, status: 'interrupted' })
  const next = { ...user, id: 'next', turn_id: 'next-turn' }
  const nextPage = { ...page, items: [user, next], turns: [{ id: 'turn', status: 'interrupted' }, { id: 'next-turn', status: 'inProgress' }] }
  const afterStop = refreshHistory(stopped, nextPage, 3, 3, stopped.items)
  assert.deepEqual(afterStop.items, [user, tool, next])
  assert.equal(afterStop.turns?.[0].status, 'interrupted')

  const native = { ...tool, text: '原生历史中的完整输出', status: 'interrupted' }
  const recovered = refreshHistory(afterStop, { ...nextPage, items: [user, native, next] }, 3, 3, afterStop.items)
  assert.deepEqual(recovered.items, [user, native, next])
})

test('补读上一轮的原生回复时保留后一轮的中止步骤在原轮次', () => {
  const first = { id: 'question', turn_id: 'first', kind: 'userMessage', text: '检查输出' }
  const reply = { id: 'reply', turn_id: 'first', kind: 'agentMessage', text: '检查结果' }
  const tool = { id: 'command', turn_id: 'second', kind: 'commandExecution', text: '实时输出', status: 'inProgress' }
  const current = { items: [first, tool], turns: [{ id: 'second', status: 'interrupted' }],
    mode: 'items', truncated: false, dirty: true, revision: 3, evicted: false }
  const page = { items: [first, reply], turns: [{ id: 'first', status: 'completed' }], mode: 'items', truncated: false }

  assert.deepEqual(refreshHistory(current, page, 3, 4, current.items).items, [first, reply, tool])
})

test('补齐下一轮用户消息时，上一轮中止步骤保留在新的轮次边界前', () => {
  const first = { id: 'first-question', turn_id: 'first', kind: 'userMessage', text: '检查输出' }
  const tool = { id: 'command', turn_id: 'first', kind: 'commandExecution', text: '实时输出', status: 'inProgress' }
  const next = { id: 'second-question', turn_id: 'second', kind: 'userMessage', text: '继续处理' }
  const reply = { id: 'reply', turn_id: 'second', kind: 'agentMessage', text: '处理完成' }
  const current = { items: [first, tool, reply], turns: [{ id: 'first', status: 'interrupted' }],
    mode: 'items', truncated: false, dirty: true, revision: 3, evicted: false }
  const page = { items: [first, next, reply], mode: 'items', truncated: false }

  assert.deepEqual(refreshHistory(current, page, 3, 4, current.items).items, [first, tool, next, reply])
})


test('首次读到位于页首的提问记录时保留已加载的较旧历史', () => {
  const previous = { id: 'earlier', turn_id: 'earlier-turn', kind: 'userMessage', text: '较旧的消息' }
  const native = { id: 'reply', turn_id: 'turn', kind: 'agentMessage', text: '后续回复' }
  const question = { id: 'question', turn_id: 'turn', kind: 'userQuestion', text: '', questions: [{ text: '如何继续？', state: 'answered', answers: ['继续'] }] }
  const current = { items: [previous, native], mode: 'items', truncated: false, dirty: false, revision: 3, evicted: false, next_cursor: 'older-than-previous' }
  const result = refreshHistory(current, { items: [question, native], mode: 'items', truncated: false, next_cursor: 'older-than-native' }, 3, 4)
  assert.deepEqual(result.items, [previous, question, native])
  assert.equal(result.next_cursor, 'older-than-previous')
})


test('多次跨窗口往返保留连续正文、轮次及最新增量', () => {
  const group = (start: number) => ({ mode: 'items', truncated: false, next_cursor: start ? String(start) : undefined,
    items: Array.from({ length: 80 }, (_, i) => ({ id: String(start + i), turn_id: 't', kind: 'agentMessage', text: String(start + i) })) })
  let history = refreshHistory(undefined, group(1920), 1, 1)
  for (let start = 1840; start >= 0; start -= 80) history = prependHistory(history, group(start))
  assert.equal(history.items[0].id, '0')
  assert.equal(history.latestEvicted, true)
  history = applyHistoryEvent(history, { type: 'delta', generation: 'g', source_id: 's', sequence: 2, turn_id: 't', item_id: '1999', delta: '!' })
  for (let trip = 0; trip < 3; trip++) {
    const seen = new Set(history.items.map(item => item.id))
    while (history.latestEvicted) {
      history = cachedHistoryPage(history, 'newer')!
      for (const item of history.items) seen.add(item.id)
      assert.ok(history.items.length <= 600)
    }
    assert.equal(seen.size, 2000)
    assert.equal(history.items[history.items.length - 1].text, '1999!')
    while (history.paging?.older.length) history = cachedHistoryPage(history, 'older')!
    assert.equal(history.items[0].id, '0')
    assert.equal(history.next_cursor, undefined)
  }
  assert.equal(latestHistory(history).items[0].id, '1400')
  const all = continuousHistory(history)
  assert.deepEqual(all.items.map(item => item.id), Array.from({ length: 2000 }, (_, i) => String(i)))
  assert.equal(all.items[1999].text, '1999!')
  assert.equal(all.latestEvicted, false)
  assert.equal(history.latestEvicted, true)
})

test('连续视图合并原生旧页与实时尾部时保留完整输出、顺序及轮次终态', () => {
  const item = (id: string) => ({ id, turn_id: 't', kind: 'commandExecution', text: id })
  const head = refreshHistory(undefined, { mode: 'items', truncated: false, next_cursor: 'older',
    items: [item('answer'), { ...item('command'), text: '预览', truncated: true }], turns: [{ id: 't', status: 'completed' }] }, 3, 3)
  const earlier = { ...item('command'), text: '完整输出' }
  const history = extendHistoryStart(head, { mode: 'items', truncated: false, items: [item('task'), earlier], turns: [{ id: 't', status: 'inProgress' }] })
  const view = continuousHistory(history)
  assert.deepEqual(view.items.map(item => item.id), ['task', 'command', 'answer'])
  assert.equal(view.items[1], earlier)
  assert.equal(view.turns?.[0].status, 'completed')
  assert.equal(view.next_cursor, undefined)
  assert.equal(history.items, head.items)
})
