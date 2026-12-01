import assert from 'node:assert/strict'
import test from 'node:test'
import { indicatorBounds, sameBounds, windowPointerInOverlay } from './geometry.ts'

test('负坐标屏幕边缘保持徽标和状态条在 DIP 工作区内', () => {
  const area = { x: -1536, y: -100, width: 1536, height: 824 }
  for (const point of [{ x: -1, y: 723 }, { x: -1536, y: -100 }, { x: -600, y: 0 }]) {
    const bounds = indicatorBounds(point, area)
    for (const r of [bounds.bar, bounds.badge]) {
      assert.ok(r.x >= area.x && r.y >= area.y)
      assert.ok(r.x + r.width <= area.x + area.width && r.y + r.height <= area.y + area.height)
    }
  }
})
test('同屏移动只改变徽标，跨屏按新工作区重新定位状态条', () => {
  const area = { x: 0, y: 0, width: 1280, height: 720 }
  const a = indicatorBounds({ x: 50, y: 50 }, area)
  const b = indicatorBounds({ x: 900, y: 400 }, area)
  assert.ok(sameBounds(a.bar, b.bar))
  assert.ok(!sameBounds(a.badge, b.badge))
  const other = indicatorBounds({ x: 1400, y: 50 }, { ...area, x: 1280 })
  assert.ok(!sameBounds(a.bar, other.bar))
})

test('窗口指针从物理负坐标映射到浮层局部 DIP，窗口外的位置被丢弃', () => {
  const bounds = { x: -1500, y: -60, width: 1200, height: 900 }
  const dip = { x: -1000, y: -40, width: 800, height: 600 }
  assert.deepEqual(windowPointerInOverlay({ bounds, pointer: { x: -1200, y: 90 } }, dip), { x: 200, y: 100 })
  assert.equal(windowPointerInOverlay({ bounds, pointer: { x: -300, y: 90 } }, dip), undefined)
  assert.equal(windowPointerInOverlay({ bounds }, dip), undefined)
})
