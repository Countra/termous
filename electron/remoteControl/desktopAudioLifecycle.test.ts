import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'
import type { PowerMonitor } from 'electron'
import { DesktopAudioLifecycle } from './desktopAudioLifecycle.ts'

test('锁屏与挂起分别阻止播放，两个条件解除后恢复，退出时回收监听', () => {
  const monitor = Object.assign(new EventEmitter(), { getSystemIdleState: () => 'unknown' })
  const changes: boolean[] = []
  const lifecycle = new DesktopAudioLifecycle(monitor as unknown as PowerMonitor, available => changes.push(available))
  monitor.emit('lock-screen')
  monitor.emit('suspend')
  monitor.emit('resume')
  assert.equal(lifecycle.available, false)
  monitor.emit('unlock-screen')
  assert.deepEqual(changes, [false, true])
  lifecycle.close()
  monitor.emit('lock-screen')
  assert.deepEqual(changes, [false, true])
})
