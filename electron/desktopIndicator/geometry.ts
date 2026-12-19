import type { DesktopControlPoint, DesktopWindowIndicator } from '#common/contracts'

export interface Rect { x: number; y: number; width: number; height: number }
export const badgeSize = { width: 216, height: 40 }
export const barSize = { width: 392, height: 80 }
export const cursorHotspot = 6
export const cursorSize = { width: 36, height: 40 }
const clamp = (value: number, start: number, length: number, size: number) => Math.round(Math.max(start, Math.min(value, start + Math.max(0, length - size))))
export function indicatorBounds(point: DesktopControlPoint, area: Rect): { badge: Rect; badgeOnLeft: boolean; bar: Rect } {
  // 系统鼠标与工作区均为 DIP；屏幕负坐标和混合缩放不需要额外换算。
  const width = Math.min(barSize.width, area.width)
  const bar = {
    width, height: barSize.height,
    x: Math.max(area.x, area.x + area.width - width - 12),
    y: Math.max(area.y, area.y + area.height - barSize.height - 12),
  }
  const badgeWidth = Math.min(badgeSize.width, area.width)
  const badgeOnLeft = point.x + 20 + badgeWidth > area.x + area.width
  const x = clamp(badgeOnLeft ? point.x - badgeWidth - 12 : point.x + 20, area.x, area.width, badgeWidth)
  // 收回条优先置顶。横向相交时将可用区域收至条的上沿，避免徽标被部分遮挡。
  const bottom = x + badgeWidth > bar.x && x < bar.x + bar.width ? bar.y : area.y + area.height
  const badgeY = point.y + 22 + badgeSize.height <= bottom ? point.y + 22 : point.y - badgeSize.height - 12
  return {
    bar, badgeOnLeft,
    badge: { width: badgeWidth, height: badgeSize.height, x, y: clamp(badgeY, area.y, bottom - area.y, badgeSize.height) },
  }
}
export function sameBounds(a: Rect, b: Rect, tolerance = 0) {
  return Math.abs(a.x - b.x) <= tolerance && Math.abs(a.y - b.y) <= tolerance
    && Math.abs(a.width - b.width) <= tolerance && Math.abs(a.height - b.height) <= tolerance
}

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
