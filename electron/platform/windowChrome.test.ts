import assert from 'node:assert/strict'
import test from 'node:test'
import { windowChrome } from './windowChrome.ts'

test('macOS 主窗口、关于窗口和远控工作台保留原生按钮并对齐顶栏', () => {
  assert.deepEqual(windowChrome('darwin'), {
    frame: true, titleBarStyle: 'hidden', trafficLightPosition: { x: 16, y: 16 },
  })
  assert.deepEqual(windowChrome('darwin', 56).trafficLightPosition, { x: 16, y: 20 })
})

test('Windows 和 Linux 沿用自绘标题栏', () => {
  for (const platform of ['win32', 'linux'] as const) {
    assert.deepEqual(windowChrome(platform), { frame: false, titleBarStyle: 'default' })
  }
})
