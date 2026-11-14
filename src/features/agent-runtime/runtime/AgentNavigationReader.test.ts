import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentNavigationPreview } from '#entities/agent'
import { AgentNavigationReader } from './AgentNavigationReader.ts'
import { decodeAgentNavigationPage, decodeAgentNavigationPreview } from '../model/agentNavigationProtocol.ts'

const preview = (id: string): AgentNavigationPreview => ({ session_id: 'session', message_id: id, revision: 1, status: 'completed', applied: true, answer: '最终回复', truncated: false })

test('导航预览仅缓存32个终态结果，版本改变后重新读取', async () => {
  let calls = 0
  const reader = new AgentNavigationReader({ navigationPreview: async (_session, id) => { calls++; return preview(id) } })
  for (let i = 0; i < 40; i++) await reader.preview('session', `m${i}`)
  await reader.preview('session', 'm39')
  assert.equal(calls, 40)
  await reader.preview('session', 'm0')
  assert.equal(calls, 41)
  reader.invalidate('completed')
  await reader.preview('session', 'm39')
  assert.equal(calls, 42)
})

test('被取消的索引和预览不得提交迟到结果', async () => {
  let indexDone!: (value: { items: []; has_older: false; has_newer: false }) => void
  let previewDone!: (value: AgentNavigationPreview) => void
  const reader = new AgentNavigationReader({
    navigation: () => new Promise(resolve => { indexDone = resolve }),
    navigationPreview: () => new Promise(resolve => { previewDone = resolve }),
  })
  const index = reader.index('session')
  const response = reader.preview('session', 'm1')
  reader.cancel()
  indexDone({ items: [], has_older: false, has_newer: false }); previewDone(preview('m1'))
  await assert.rejects(index, { name: 'AbortError' })
  await assert.rejects(response, { name: 'AbortError' })
})

test('运行中预览不缓存，导航合同拒绝跨会话、重复顺序和超限回复', async () => {
  let calls = 0
  const reader = new AgentNavigationReader({ navigationPreview: async () => { calls++; return { ...preview('m1'), status: 'running' } } })
  await reader.preview('session', 'm1'); await reader.preview('session', 'm1')
  assert.equal(calls, 2)
  const entry = { id: 'm1', session_id: 'session', sequence: 1, created_at: '2026-11-14T00:00:00Z', question: '问题', truncated: false }
  const page = { items: [entry], has_older: false, has_newer: false }
  assert.equal(decodeAgentNavigationPage(page, 'session').items.length, 1)
  assert.throws(() => decodeAgentNavigationPage(page, 'other'))
  assert.throws(() => decodeAgentNavigationPage({ ...page, items: [entry, entry] }, 'session'))
  assert.throws(() => decodeAgentNavigationPreview({ ...preview('m1'), answer: '测'.repeat(2000) }, 'session', 'm1'))
})
