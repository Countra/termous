import { hostDesktopTargetKey, type HostDesktopSource } from '#common/contracts'
import type { WorkflowSession } from './workspace/types'
import type { WorkflowTarget } from './target'

export type SourceKind = 'screen' | 'session' | 'window'
// 首次读取立即提示，周期性刷新只有耗时较长才展示进度。
export const sourceRefreshDelay = 400

export interface SourceOption {
  kind: SourceKind
  value: string
  label: string
  target: WorkflowTarget
  readOnly?: boolean
  session?: WorkflowSession
}

export function sourceValue(target: WorkflowTarget) {
  if (target.mode === 'host' && target.host) return hostDesktopTargetKey(target.host)
  if (target.mode === 'session' && target.id) return JSON.stringify([target.id, target.connectionGeneration])
}

export function workflowSources(hosts: HostDesktopSource[], sessions: WorkflowSession[], untitled: string) {
  const groups: Record<SourceKind, SourceOption[]> = { screen: [], session: [], window: [] }
  const counts = new Map<string, number>()
  const nameOf = (source: HostDesktopSource) => source.name.trim() || source.target.host.title.trim() || untitled
  for (const source of hosts) {
    const name = nameOf(source)
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  const seen = new Map<string, number>()
  for (const source of hosts) {
    const host = source.target
    const kind = host.host.kind
    const value = hostDesktopTargetKey(host)
    const name = nameOf(source)
    const index = (seen.get(name) ?? 0) + 1
    seen.set(name, index)
    // 序号只用于区分同名项，选择和刷新始终按实例与代次匹配。
    const label = counts.get(name) === 1 ? name : `${name} · ${index}`
    groups[kind].push({ kind, label, value, target: { mode: 'host', id: value, host }, readOnly: source.read_only })
  }
  for (const session of sessions) {
    if (!(session.connection_generation > 0) || ['failed', 'stopping'].includes(session.status)) continue
    const target: WorkflowTarget = { mode: 'session', id: session.id, connectionGeneration: session.connection_generation }
    const protocol = session.protocol.toUpperCase()
    const label = [session.profile_name || session.host_name, protocol, session.id.slice(-8)].filter(Boolean).join(' · ')
    const value = sourceValue(target)
    if (!value) continue
    groups.session.push({ kind: 'session', label, value, target, session })
  }
  return groups
}
