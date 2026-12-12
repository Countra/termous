import type { Session } from '#entities/session'

export function formatWorkbenchTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function formatSessionDuration(session: Session, now: number) {
  // 建连过程不计作在线时长，结束后仅使用会话自身的时间戳。
  const live = session.status === 'connected'
  if (!live && (!session.connected_at || !session.ended_at)) return undefined
  const start = Date.parse(session.connected_at ?? session.started_at)
  const end = live ? now : Date.parse(session.ended_at ?? '')
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined

  const seconds = Math.floor((end - start) / 1000)
  const days = Math.floor(seconds / 86400)
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0')).join(':')
  return days > 0 ? `${days}d ${clock}` : clock
}
