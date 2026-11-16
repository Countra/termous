import assert from 'node:assert/strict'
import test from 'node:test'
import type { TransferTask } from '#entities/file'
import { summarizeWorkbenchTransfers } from './workbenchTransferState.ts'

function transfer(overrides: Partial<TransferTask> = {}): TransferTask {
  return {
    id: 'transfer-1', file_session_id: 'session-1', type: 'upload_file', status: 'running',
    source_paths: ['/source'], target_path: '/target', total_bytes: 100, transferred_bytes: 50,
    remaining_bytes: 50, total_files: 1, completed_files: 0, progress_percent: 50,
    speed_bytes_per_sec: 0, average_speed_bytes_per_sec: 4096, eta_seconds: 8,
    elapsed_seconds: 2, cancellable: true, retryable: false, overwrite_policy: 'rename',
    created_at: '2026-11-16T00:00:00Z', ...overrides,
  }
}

test('工作台实时汇总保留零速度，排队与其他会话的速度不进入汇总', () => {
  const tasks = [
    transfer(),
    transfer({ id: 'active', type: 'download_file', speed_bytes_per_sec: 2048 }),
    transfer({ id: 'queued', status: 'queued', speed_bytes_per_sec: 8192 }),
    transfer({ id: 'other-session', file_session_id: 'session-2', speed_bytes_per_sec: 16384 }),
  ]
  const summary = summarizeWorkbenchTransfers(tasks, 'session-1')
  assert.equal(summary.speed, 2048)
  assert.equal(summary.activeCount, 3)
  assert.equal(summary.progress, 50)
  assert.equal(summary.activeTransferredBytes, 150)
  assert.equal(summary.activeTotalBytes, 300)
  assert.equal(summary.eta, 8)
  assert.equal(summarizeWorkbenchTransfers([tasks[0]], 'session-1').speed, 0)
})
