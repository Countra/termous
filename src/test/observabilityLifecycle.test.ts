import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const workbenchSource = readFileSync(
  fileURLToPath(new URL('../widgets/workbench/ui/WorkbenchPage.tsx', import.meta.url)),
  'utf8',
)

test('监控按 SSH 会话采样，进程刷新仍随标签可见性启停', () => {
  assert.match(
    workbenchSource,
    /sessions=\{sessionView\.sessions\}\s*activeSessionId=\{activeSessionId\}\s*visible=\{active && detailsActiveTab === 'monitor' && !detailsCollapsed\}/,
  )
  assert.match(
    workbenchSource,
    /enabled=\{active && detailsActiveTab === 'processes' && !detailsCollapsed\}/,
  )
})
