import { createHash } from 'node:crypto'
import type { UpdateSnapshot } from '#common/contracts'

export interface UpdateReminderPreferences {
  mutedDay?: string
  ignored?: string[]
}

export function localUpdateDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
}

export function normalizeReminders(input: unknown): UpdateReminderPreferences {
  if (!input || typeof input !== 'object') return {}
  const { mutedDay, ignored } = input as Record<string, unknown>
  return {
    ...(typeof mutedDay === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(mutedDay) ? { mutedDay } : {}),
    ...(Array.isArray(ignored)
      ? { ignored: ignored.filter((key): key is string => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)) }
      : {}),
  }
}

// 按实际检查来源隔离，不把云服务地址写入更新偏好或传给渲染进程。
export function updateReminderKey(snapshot: UpdateSnapshot, origin?: string) {
  if (!snapshot.available_version || !['available', 'downloading', 'downloaded'].includes(snapshot.phase)) return null
  return createHash('sha256').update(JSON.stringify([
    origin ?? '', snapshot.preferences.release_channel ?? 'stable', snapshot.available_version,
  ])).digest('hex')
}

export function reminderChoice(input: unknown, snapshot: UpdateSnapshot) {
  if (!snapshot.preferences.automatic_check || !input || typeof input !== 'object') return null
  const { choice, generation } = input as Record<string, unknown>
  return generation === snapshot.operation_generation && (choice === 'today' || choice === 'version')
    ? choice : null
}
