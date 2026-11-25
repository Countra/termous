import type { MessageInitShape } from '@bufbuild/protobuf'
import type {
  ForwardingConfig, ForwardingInstance, ForwardingPage, ForwardingProfile, ForwardingRequestSchema,
} from '@termous/remote-protocol/forwarding'
import type { ForwardInstance, ForwardMode } from '#entities/forward'
import { RemoteError, type RemoteClient } from '#entities/remote-control'

export type ForwardingAction = NonNullable<MessageInitShape<typeof ForwardingRequestSchema>['action']>
export type ForwardingTab = 'profiles' | 'instances'

export const forwardingCapability = 'forwarding-management-v1'

export const forwardingRequest = (client: RemoteClient, action: ForwardingAction, operationId?: string) =>
  client.request({ operation: { case: 'forwarding', value: { operationId, action } } })

export async function readForwardingReceipt(client: RemoteClient, action: ForwardingAction, operationId: string) {
  const response = await forwardingRequest(client, action, action.case === 'receipt' ? undefined : operationId)
  if (response.result.case !== 'forwarding' || response.result.value.result.case !== 'receipt' ||
      response.result.value.result.value.operationId !== operationId) {
    throw new RemoteError('remote_invalid', action.case !== 'receipt')
  }
  return response.result.value.result.value
}

export async function forwardingPage(client: RemoteClient, kind: ForwardingTab | 'sources', offset: number): Promise<ForwardingPage> {
  const response = await forwardingRequest(client, { case: 'list', value: { kind, offset } })
  if (response.result.case === 'forwarding' && response.result.value.result.case === 'page') {
    const page = response.result.value.result.value
    if (page.nextOffset && (page.nextOffset <= offset || page[kind].length === 0)) throw new RemoteError('remote_invalid')
    return page
  }
  throw new RemoteError('remote_invalid')
}

export async function forwardingProfile(client: RemoteClient, id: string): Promise<ForwardingProfile> {
  const response = await forwardingRequest(client, { case: 'get', value: { kind: 'profiles', id } })
  if (response.result.case === 'forwarding' && response.result.value.result.case === 'profile' && response.result.value.result.value.id === id) {
    return response.result.value.result.value
  }
  throw new RemoteError('remote_invalid')
}

export async function forwardingInstance(client: RemoteClient, id: string): Promise<ForwardingInstance> {
  const response = await forwardingRequest(client, {case: 'get', value: {kind: 'instances', id}})
  if (response.result.case === 'forwarding' && response.result.value.result.case === 'instance' && response.result.value.result.value.id === id) {
    return response.result.value.result.value
  }
  throw new RemoteError('remote_invalid')
}

export function forwardingMode(value?: string): ForwardMode {
  if (value === 'remote' || value === 'dynamic') return value
  return 'local'
}

export function endpoint(host: string, port: number): string {
  if (!port) return '—'
  const address = host || '127.0.0.1'
  return `${address.includes(':') && !address.startsWith('[') ? `[${address}]` : address}:${port}`
}

export function runtimeView(instance: ForwardingInstance, error?: string): ForwardInstance {
  const config = instance.config
  return {
    id: instance.id, profile_id: instance.profileId || undefined, host_id: instance.hostId,
    name: config?.name ?? instance.id, description: config?.description, mode: forwardingMode(config?.mode),
    scope: instance.scope as ForwardInstance['scope'], status: instance.status as ForwardInstance['status'],
    phase: instance.phase as ForwardInstance['phase'], progress: instance.progress, last_error: error,
    bind_host: config?.bindHost ?? '', bind_port: config?.bindPort ?? 0,
    bound_address: instance.boundAddress, target_host: config?.targetHost, target_port: config?.targetPort,
    active_connections: instance.activeConnections, total_connections: Number(instance.totalConnections),
    bytes_in: Number(instance.bytesIn), bytes_out: Number(instance.bytesOut),
    started_at: new Date(Number(instance.startedUnixMs)).toISOString(),
  }
}

export const profileRef = ({ id, version }: ForwardingProfile) => ({ id, version })
export type ForwardDraft = Omit<ForwardingConfig, '$typeName' | '$unknown' | 'bindPort' | 'targetPort'> & {
  bindPort: number | null
  targetPort: number | null
}

export function forwardDraft(value?: ForwardingConfig): ForwardDraft {
  return {
    sshProfileId: value?.sshProfileId ?? '', name: value?.name ?? '', description: value?.description ?? '',
    mode: forwardingMode(value?.mode), bindHost: value?.bindHost ?? '127.0.0.1', bindPort: value?.bindPort || null,
    targetHost: value?.targetHost ?? '127.0.0.1', targetPort: value?.targetPort || null, autoStart: value?.autoStart ?? false,
  }
}
