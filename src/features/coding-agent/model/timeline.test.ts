import assert from 'node:assert/strict'
import test from 'node:test'
import { codingAgentDiffCounts, codingAgentDiffLines } from './timeline.ts'

test('差异统计排除文件头，保留块内类似文件头的实际增删行', () => {
  const diff = '--- a/file\r\n+++ b/file\r\n@@ -1,2 +1,2 @@\r\n--- heading\r\n+++ heading\r\n context\r\n-added-old\r\n+added-new'
  assert.deepEqual(codingAgentDiffCounts(diff), { added: 2, removed: 2 })
  assert.deepEqual(codingAgentDiffLines(diff).map(line => line.kind), ['context', 'context', 'hunk', 'remove', 'add', 'context', 'remove', 'add'])
})
