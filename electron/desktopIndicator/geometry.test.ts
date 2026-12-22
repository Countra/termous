import assert from 'node:assert/strict'
import test from 'node:test'
import { badgeSize, indicatorBounds, popupCursor, sameBounds, windowPointerInOverlay } from './geometry.ts'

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

test('徽标在右侧刚好可放下时不换边，超出时将右边缘靠近鼠标', () => {
  const area = { x: -1280, y: 0, width: 1280, height: 720 }
  const x = -badgeSize.width - 20
  const right = indicatorBounds({ x, y: 50 }, area)
  assert.equal(right.badgeOnLeft, false)
  assert.equal(right.badge.x + right.badge.width, 0)
  const left = indicatorBounds({ x: x + 1, y: 50 }, area)
  assert.equal(left.badgeOnLeft, true)
  assert.equal(left.badge.x + left.badge.width, x + 1 - 12)
  assert.deepEqual(left.bar, right.bar)
  const narrow = indicatorBounds(area, { ...area, width: 180 })
  assert.equal(narrow.badge.width, 180)
  assert.equal(narrow.badge.x, area.x)
})

test('右下角徽标避开收回条，左侧空闲区域仍优先跟随在鼠标下方', () => {
  const area = { x: -1920, y: -1080, width: 1920, height: 1080 }
  const { bar } = indicatorBounds(area, area)
  for (const point of [{ x: -440, y: -100 }, { x: -200, y: -100 }, { x: -1, y: -1 }]) {
    const bounds = indicatorBounds(point, area)
    assert.deepEqual(bounds.bar, bar)
    assert.ok(bounds.badge.y + bounds.badge.height <= bar.y)
  }
  const { badge } = indicatorBounds({ x: -1000, y: -100 }, area)
  assert.ok(badge.y > -100)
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

test('定位请求精确区分 1 DIP 移动，只有原生读回允许取整偏差', () => {
  const rect = { ...badgeSize, x: -1000, y: 100 }
  const rounded = { ...rect, x: rect.x - 1, height: rect.height + 1 }
  assert.equal(sameBounds(rect, rounded), false)
  assert.equal(sameBounds(rect, rounded, 1), true)
  assert.equal(sameBounds(rect, { ...rect, y: rect.y + 2 }, 1), false)
})

test('窗口指针从物理负坐标映射到浮层局部 DIP，窗口外的位置被丢弃', () => {
  const bounds = { x: -1500, y: -60, width: 1200, height: 900 }
  const dip = { x: -1000, y: -40, width: 800, height: 600 }
  const view = { bounds, media_source_id: 'window:11:0' }
  assert.deepEqual(windowPointerInOverlay({ ...view, pointer: { x: -1200, y: 90 } }, dip), { x: 200, y: 100 })
  assert.equal(windowPointerInOverlay({ ...view, pointer: { x: -300, y: 90 } }, dip), undefined)
  assert.equal(windowPointerInOverlay(view, dip), undefined)
})

test('合成画布在主窗内重绘箭头，在重叠的弹窗内仅显示弹窗箭头', () => {
  const bounds = { x: 120, y: 60, width: 900, height: 600 }
  const dip = { x: 80, y: 40, width: 600, height: 400 }
  const view = { bounds, media_source_id: 'window:11:0', pointer: { x: 121, y: 61 } }
  const cursor = { x: 420, y: 210, media_source_id: view.media_source_id, topmost: false }
  const root = { ...view, cursor }
  assert.equal(popupCursor(root), undefined)
  assert.deepEqual(windowPointerInOverlay(root, dip), { x: 200, y: 100 })
  const popup = { ...view, cursor: { ...cursor, media_source_id: 'window:22:0' } }
  assert.equal(popupCursor(popup), popup.cursor)
  assert.equal(windowPointerInOverlay(popup, dip), undefined)
})
