import assert from 'node:assert/strict'
import test from 'node:test'
import { transferSpeed } from './filePresentation.ts'
import type { TransferStatus } from './types.ts'

test('实时速度保留零值，只接受运行中任务的有限非负速度', () => {
  for (const speed of [0, 1024, 2.5 * 1024 * 1024]) {
    assert.equal(transferSpeed({ status: 'running', speed_bytes_per_sec: speed }), speed)
  }
  for (const speed of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(transferSpeed({ status: 'running', speed_bytes_per_sec: speed }), 0)
  }
  for (const status of ['queued', 'completed', 'failed', 'cancelled'] satisfies TransferStatus[]) {
    assert.equal(transferSpeed({ status, speed_bytes_per_sec: 1024 }), 0)
  }
})
