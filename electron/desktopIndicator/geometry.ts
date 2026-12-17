import type { DesktopControlPoint, DesktopWindowIndicator } from '#common/contracts'

export interface Rect { x: number; y: number; width: number; height: number }
export const badgeSize = { width: 168, height: 40 }
export const barSize = { width: 392, height: 80 }
export const cursorHotspot = 6
export const cursorSize = { width: 36, height: 40 }
const clamp = (value: number, start: number, length: number, size: number) => Math.round(Math.max(start, Math.min(value, start + Math.max(0, length - size))))
export function indicatorBounds(point: { x: number; y: number }, area: Rect): { badge: Rect; bar: Rect } {
  const width = Math.min(barSize.width, area.width)
  // 系统鼠标与工作区均为 DIP；屏幕负坐标和混合缩放不需要额外换算。
  const badgeX = point.x + 20 + badgeSize.width <= area.x + area.width ? point.x + 20 : point.x - badgeSize.width - 12
  const badgeY = point.y + 22 + badgeSize.height <= area.y + area.height ? point.y + 22 : point.y - badgeSize.height - 12
  return {
    badge: { ...badgeSize, x: clamp(badgeX, area.x, area.width, badgeSize.width), y: clamp(badgeY, area.y, area.height, badgeSize.height) },
    bar: { width, height: barSize.height, x: clamp(area.x + area.width - width - 12, area.x, area.width, width), y: clamp(area.y + area.height - barSize.height - 12, area.y, area.height, barSize.height) },
  }
}
export function sameBounds(a: Rect, b: Rect) { return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height }

export function popupCursor(view?: Pick<DesktopWindowIndicator, 'cursor' | 'media_source_id'>) {
  return view?.cursor && view.cursor.media_source_id !== view.media_source_id ? view.cursor : undefined
}

export function windowPointerInOverlay(window: Pick<DesktopWindowIndicator, 'bounds' | 'pointer' | 'cursor' | 'media_source_id'>, dip: Rect): DesktopControlPoint | undefined {
  if (popupCursor(window)) return undefined
  const { bounds } = window
  const pointer = window.cursor ?? window.pointer
  if (!pointer) return undefined
  const x = pointer.x - bounds.x
  const y = pointer.y - bounds.y
  if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return undefined
  // 位置和边框共享同一次换算，跨屏时仍以承载该浮层的窗口缩放为准。
  return { x: x * dip.width / bounds.width, y: y * dip.height / bounds.height }
}
