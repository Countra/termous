import type { TFunction } from 'i18next'
import type { DeviceShareConnectionStatus, DeviceShareItem, DeviceSharePeer, DeviceShareTask } from '#common/contracts'

const resourceErrors = new Set([
  'share_capacity', 'remote_capacity_exceeded', 'remote_connection_limit', 'turn_capacity_exceeded',
  'remote_relay_capacity', 'relay_capacity', 'relay_quota_exhausted', 'relay_capacity_exhausted',
])
const activeTaskStates = new Set(['queued', 'connecting', 'running', 'reconnecting', 'waiting_resources', 'saving'])
const historyTaskStates = new Set(['completed', 'cancelled', 'failed'])

export function shareTaskActive(task: Pick<DeviceShareTask, 'state'>) {
  return activeTaskStates.has(task.state)
}

export function shareTaskInHistory(task: Pick<DeviceShareTask, 'state'>) {
  return historyTaskStates.has(task.state)
}

export function shareItemKey(item: DeviceShareItem) {
  return `${item.source_id}/${item.id}`
}

export function sharePeerOnline(peer: DeviceSharePeer) {
  return peer.online === 'online'
}

export function sharePathKind(path?: string) {
  if (path === 'direct' || path === 'mixed') return path
  if (path === 'relay' || path === 'relayed') return 'relay'
  return 'pending'
}

export function shareConnectionPhase(status?: DeviceShareConnectionStatus) {
  if (!status) return 'unavailable'
  if (status.upload_bytes_per_second > 0 || status.download_bytes_per_second > 0) return 'transferring'
  if (status.connections.some(connection => connection.state === 'reconnecting')) return 'reconnecting'
  if (status.connections.some(connection => connection.state === 'connecting')) return 'connecting'
  if (status.connections.length) return 'connected'
  return status.signaling_online ? 'idle' : 'offline'
}

export function shareTaskState(t: TFunction, task: DeviceShareTask) {
  if (task.state === 'running' && (task.phase === 'verifying' || task.phase === 'checkpointing')) {
    return t(`deviceSharing.taskStates.${task.phase}`)
  }
  return t(`deviceSharing.taskStates.${task.state}`, { defaultValue: t('deviceSharing.taskStates.pending') })
}

export function formatShareRemaining(seconds: number | undefined, locale?: string) {
  if (seconds === undefined || !Number.isSafeInteger(seconds) || seconds <= 0) return undefined
  const parts: [number, string][] = [
    [Math.floor(seconds / 86_400), 'day'],
    [Math.floor(seconds / 3600) % 24, 'hour'],
    [Math.floor(seconds / 60) % 60, 'minute'],
    [seconds % 60, 'second'],
  ]
  const first = parts.findIndex(([value]) => value > 0)
  return parts.slice(first, first + 2).filter(([value]) => value > 0).map(([value, unit]) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value),
  ).join(' ')
}

export function shareError(t: TFunction, code?: string, fallback?: string) {
  if (code && resourceErrors.has(code)) return t('deviceSharing.errors.share_waiting_resources')
  return t(`deviceSharing.errors.${code ?? 'unavailable'}`, { defaultValue: fallback ?? t('deviceSharing.errors.unavailable') })
}
