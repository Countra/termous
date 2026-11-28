import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { decodeCodingAgentPlanReview } from './review.ts'

test('长方案的正文、字节编码与原生版本一致', async () => {
  const text = '计划\n'.repeat(100000)
  const plan = { session_id: 's', turn_id: 't', item_id: 'p', kind: 'plan', text, digest: createHash('sha256').update(text).digest('hex') }
  assert.deepEqual(await decodeCodingAgentPlanReview({ plan }), plan)
  await assert.rejects(decodeCodingAgentPlanReview({ plan: { ...plan, text: text.slice(0, 1024) } }))
  assert.equal(await decodeCodingAgentPlanReview({ plan: null }), null)
})
