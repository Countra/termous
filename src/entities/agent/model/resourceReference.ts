import type {
  AgentLaunchIntent,
  AgentFileResourceBinding,
  AgentResourceBinding,
  AgentResourceKind,
  AgentResourceReference,
  AgentResourceSlot,
  AgentResourceState,
  AgentSSHSlotResourceBinding,
} from './types.ts'
import { sameTerminalReferenceSource, type AgentReferenceTargetsSnapshot } from './terminalReference.ts'
import { hostDesktopTargetKey } from '#common/contracts'

export type AgentConnectionReferenceLaunch = Omit<Extract<AgentLaunchIntent, { source: 'connection_reference' }>, 'key'>
export type AgentConnectionResourceReference = AgentConnectionReferenceLaunch['resource_reference']
export type AgentConnectionResourceState = AgentConnectionReferenceLaunch['source_resource']
export type AgentResourceReferenceLaunch = AgentConnectionReferenceLaunch | Omit<Extract<AgentLaunchIntent, { source: 'terminal_selection' }>, 'key'>
export type AgentReferenceTarget = AgentConnectionReferenceLaunch['target']

export function getAgentResourceBinding<K extends AgentResourceKind>(bindings: readonly AgentResourceBinding[] | undefined, kind: K) {
  return bindings?.find((binding): binding is Extract<AgentResourceBinding, { kind: K }> => binding.kind === kind)
}

export function agentResourceSlot(kind: AgentResourceKind): AgentResourceSlot {
  if (kind === 'desktop_session' || kind === 'desktop_profile' || kind === 'host_desktop') return 'desktop'
  if (kind === 'desktop_workflow') return 'workflow'
  return kind === 'file_profile' ? 'file' : 'ssh'
}

export function getAgentResourceBindingBySlot(
  bindings: readonly AgentResourceBinding[] | undefined,
  slot: 'ssh',
): AgentSSHSlotResourceBinding | undefined
export function getAgentResourceBindingBySlot(
  bindings: readonly AgentResourceBinding[] | undefined,
  slot: 'file',
): AgentFileResourceBinding | undefined
export function getAgentResourceBindingBySlot(
  bindings: readonly AgentResourceBinding[] | undefined,
  slot: AgentResourceSlot,
): AgentResourceBinding | undefined
export function getAgentResourceBindingBySlot(
  bindings: readonly AgentResourceBinding[] | undefined,
  slot: AgentResourceSlot,
) {
  return bindings?.find((binding) => agentResourceSlot(binding.kind) === slot)
}

export function resourceReference(source: AgentConnectionResourceState): AgentConnectionResourceReference
export function resourceReference(source: AgentResourceState | AgentResourceBinding): AgentResourceReference
export function resourceReference(source: AgentResourceState | AgentResourceBinding): AgentResourceReference {
  if ('desktop_target' in source) return { kind: 'host_desktop', desktop_target: source.desktop_target }
  if ('workflow_id' in source) return { kind: 'desktop_workflow', workflow_id: source.workflow_id, workflow_version: source.workflow_version }
  if ('desktop_profile_id' in source) return source.kind === 'desktop_session'
    ? { kind: 'desktop_session', session_id: source.session_id, connection_generation: source.connection_generation }
    : { kind: 'desktop_profile', desktop_profile_id: source.desktop_profile_id }
  if ('file_access_profile_id' in source) {
    return { kind: 'file_profile', file_access_profile_id: source.file_access_profile_id }
  }
  if ('session_id' in source) return { kind: 'ssh_session', session_id: source.session_id }
  return { kind: 'ssh_profile', ssh_profile_id: source.ssh_profile_id }
}

export function resourceReferenceId(reference: AgentResourceReference) {
  if (reference.kind === 'host_desktop') return hostDesktopTargetKey(reference.desktop_target)
  if (reference.kind === 'desktop_session') return reference.session_id
  if (reference.kind === 'desktop_profile') return reference.desktop_profile_id
  if (reference.kind === 'desktop_workflow') return reference.workflow_id
  if (reference.kind === 'ssh_session') return reference.session_id
  return reference.kind === 'ssh_profile' ? reference.ssh_profile_id : reference.file_access_profile_id
}

// 确认只属于当时的引用身份；展示名称变化无需中断操作，重新绑定则必须重新确认。
export function agentResourceBindingKey(binding: AgentResourceBinding | null | undefined): string {
  if (!binding) return JSON.stringify(null)
  if (binding.kind === 'host_desktop') return JSON.stringify([resourceReference(binding), binding.bound_at])
  if (binding.kind === 'desktop_workflow' || binding.kind === 'desktop_profile' || binding.kind === 'desktop_session') {
    return JSON.stringify([resourceReference(binding), 'protocol' in binding ? binding.protocol : undefined, binding.host_id, binding.bound_at])
  }
  if (binding.kind === 'file_profile') {
    return JSON.stringify([binding.kind, binding.file_access_profile_id, binding.engine, binding.bound_at])
  }
  return JSON.stringify([
    binding.kind, resourceReferenceId(resourceReference(binding)), binding.host_id, binding.ssh_profile_id,
    binding.platform, binding.bound_at, binding.environment_preset_id, binding.environment_preset_revision,
  ])
}

export function resourceProfileName(resource: AgentResourceState) {
  if ('desktop_target' in resource) return resource.desktop_target.host.title
  if ('workflow_id' in resource) return `${resource.workflow_name} · v${resource.workflow_version}`
  if ('desktop_profile_id' in resource) return resource.desktop_profile_name
  return 'file_access_profile_name' in resource ? resource.file_access_profile_name : resource.ssh_profile_name
}

export function sameAgentResourceSource(captured: AgentResourceState, current: AgentResourceState | undefined): boolean {
  if ('kind' in captured) {
    return Boolean(current && 'kind' in current && current.status === 'ready'
      && JSON.stringify(resourceReference(captured)) === JSON.stringify(resourceReference(current))
      && captured.host_id === current.host_id
      && (!('desktop_profile_id' in captured) || 'desktop_profile_id' in current && captured.desktop_profile_id === current.desktop_profile_id)
      && (!('protocol' in captured) || 'protocol' in current && captured.protocol === current.protocol))
  }
  if (current && 'kind' in current) return false
  if ('file_access_profile_id' in captured) {
    return Boolean(current && 'file_access_profile_id' in current && current.status === 'ready'
      && current.file_access_profile_id === captured.file_access_profile_id && current.engine === captured.engine)
  }
  if ('session_id' in captured) {
    return current !== undefined && 'session_id' in current && sameTerminalReferenceSource(captured, current)
  }
  return Boolean(current && !('session_id' in current) && !('file_access_profile_id' in current)
    && current.status === 'ready' && current.ssh_profile_id === captured.ssh_profile_id
    && current.host_id === captured.host_id && current.platform === captured.platform)
}

export function resourceBindingMatchesSource(binding: AgentResourceBinding | undefined, source: AgentResourceState): boolean {
  if ('kind' in source) {
    return Boolean(binding && binding.kind === source.kind && sameAgentResourceSource(source, { ...binding, status: 'ready' } as AgentResourceState))
  }
  if ('file_access_profile_id' in source) {
    return Boolean(binding && binding.kind === 'file_profile'
      && binding.file_access_profile_id === source.file_access_profile_id
      && binding.engine === source.engine)
  }
  if ('session_id' in source) {
    return Boolean(binding && binding.kind === 'ssh_session'
      && binding.host_id === source.host_id
      && binding.ssh_profile_id === source.ssh_profile_id
      && binding.session_id === source.session_id)
  }
  return Boolean(binding && binding.kind === 'ssh_profile'
    && binding.host_id === source.host_id
    && binding.ssh_profile_id === source.ssh_profile_id
    && binding.platform === source.platform)
}

export interface AgentConnectionReferenceSnapshot {
  ready: boolean
  source?: AgentConnectionResourceState
  targets: Array<AgentReferenceTargetsSnapshot['targets'][number] & { disabled?: boolean; disabled_reason?: 'binding_locked' }>
}

export interface AgentConnectionReferenceProps {
  getAgentConnectionReferenceSnapshot?: (reference: AgentConnectionResourceReference) => AgentConnectionReferenceSnapshot
  onReferenceAgentConnection?: (source: AgentConnectionResourceState, target: AgentReferenceTarget) => void
}

export function connectionReferenceMenuProps(reference: AgentConnectionResourceReference | undefined, props: AgentConnectionReferenceProps) {
  return {
    getSnapshot: reference && props.getAgentConnectionReferenceSnapshot ? () => {
      const snapshot = props.getAgentConnectionReferenceSnapshot?.(reference)
      return snapshot ? { ...snapshot, enabled: snapshot.source?.status === 'ready' } : undefined
    } : undefined,
    onSelect: props.onReferenceAgentConnection,
  }
}
