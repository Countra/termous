import type { TFunction } from 'i18next'
import type { DeviceShareItem, DeviceSharePeer, DeviceShareTask } from '#common/contracts'

const resourceErrors = new Set([
  'share_capacity', 'remote_capacity_exceeded', 'remote_connection_limit', 'turn_capacity_exceeded',
  'remote_relay_capacity', 'relay_capacity', 'relay_quota_exhausted', 'relay_capacity_exhausted',
])
const activeTaskStates = new Set(['queued', 'connecting', 'running', 'reconnecting', 'waiting_resources', 'saving'])
const historyTaskStates = new Set(['completed', 'cancelled', 'failed'])

export function shareTaskActive(task: DeviceShareTask) {
  return activeTaskStates.has(task.state)
}

export function shareTaskInHistory(task: DeviceShareTask) {
  return historyTaskStates.has(task.state)
}

export function shareItemKey(item: DeviceShareItem) {
  return `${item.source_id}/${item.id}`
}

export function sharePeerOnline(peer: DeviceSharePeer) {
  return peer.online === 'online'
}

export function sharePathKind(path?: string) {
  if (path === 'direct') return 'direct'
  if (path === 'relay' || path === 'relayed') return 'relay'
  return 'pending'
}

export function shareTaskState(t: TFunction, task: DeviceShareTask) {
  return t(`deviceSharing.taskStates.${task.state}`, { defaultValue: t('deviceSharing.taskStates.pending') })
}

export function shareError(t: TFunction, code?: string) {
  if (code && resourceErrors.has(code)) return t('deviceSharing.errors.share_waiting_resources')
  return t(`deviceSharing.errors.${code ?? 'unavailable'}`, { defaultValue: t('deviceSharing.errors.unavailable') })
}
