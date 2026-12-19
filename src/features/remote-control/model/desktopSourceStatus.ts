import type { DesktopSource } from '@termous/remote-protocol/desktop'

export function validSourceList(items: DesktopSource[], kind: 'screen' | 'window') {
  // 选择器按来源 ID 索引，拒绝重复 ID 和混用协议会话字段的目标。
  const seen = new Set<string>()
  for (const { target } of items) {
    if (!target || target.kind !== 'host_desktop' || target.sourceKind !== kind
      || !target.instanceId || target.instanceId !== items[0].target?.instanceId
      || !target.sourceId || seen.has(target.sourceId)
      || typeof target.sourceGeneration !== 'bigint' || target.sourceGeneration <= 0n
      || target.sessionId || target.connectionGeneration !== 0n || target.executionGeneration !== 0n) return false
    seen.add(target.sourceId)
  }
  return true
}

export function sameSource(left: DesktopSource, right: DesktopSource) {
  const a = left.target, b = right.target
  return !!a && !!b && a.kind === b.kind && a.instanceId === b.instanceId && a.sourceKind === b.sourceKind
    && a.sourceId === b.sourceId && a.sourceGeneration === b.sourceGeneration
}

export function sourceFailure(reason: unknown) {
  const code = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : ''
  switch (code) {
    case 'desktop_capture_permission_denied': return 'recording'
    case 'remote_host_desktop_forbidden':
    case 'remote_forbidden':
    case 'remote_resource_forbidden':
    case 'remote_host_disabled':
    case 'desktop_access_restricted':
    case 'desktop_access_denied': return 'access'
    case 'desktop_session_locked': return 'locked'
    case 'desktop_session_paused': return 'paused'
    default: return 'failed'
  }
}

export type SourceFailure = ReturnType<typeof sourceFailure> | 'stale'

export function sourceFailureMessage(reason: SourceFailure, zh: boolean) {
  switch (reason) {
    case 'recording': return zh ? '请在被控设备上允许录屏，然后刷新。' : 'Allow screen recording on the host, then refresh.'
    case 'access': return zh ? '无法读取设备桌面，请确认被控端已允许共享。' : 'Cannot list desktops. Check sharing permissions on the host.'
    case 'locked': return zh ? '请等待被控设备解锁后刷新。' : 'Refresh when the host is unlocked.'
    case 'paused': return zh ? '桌面共享已暂停，请稍后刷新。' : 'Desktop sharing is paused. Refresh later.'
    case 'stale': return zh ? '原画面来源已不可用，请重新选择。' : 'Select a source again. The previous one is unavailable.'
    case 'failed': return zh ? '无法获取画面来源，请重试。' : 'Could not load sources. Please try again.'
  }
}
