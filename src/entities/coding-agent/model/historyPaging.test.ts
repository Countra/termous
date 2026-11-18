import assert from 'node:assert/strict'
import test from 'node:test'
import { refreshHistory } from './historyPaging.ts'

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
