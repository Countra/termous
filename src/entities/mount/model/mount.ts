import type { MountInstance } from './types.ts'

export const isMountActive = (value: MountInstance) => value.mounted || value.retained || value.state === 'starting'
  || value.phase === 'restarting' || value.phase === 'unmounting'
export const isMountBusy = (value: MountInstance) => value.state === 'starting' || ['syncing', 'connecting', 'restarting', 'unmounting', 'cancelling'].includes(value.phase)

export function mountDisplayState(value?: MountInstance) {
  if (!value) return { status: 'disconnected', phase: 'stopped' } as const
  if (isMountBusy(value)) return { status: 'connecting', phase: value.phase } as const
  if (value.mounted && value.source_error) return { status: 'failed', phase: value.source_error } as const
  if (value.mounted && value.connection_state === 'disconnected') return { status: 'offline', phase: 'connectionLost' } as const
  if (value.ready ?? value.mounted) return { status: 'connected', phase: value.phase } as const
  if (value.state === 'failed' || value.retained || value.failure) return { status: 'failed', phase: value.phase } as const
  return { status: 'disconnected', phase: value.phase } as const
}

export function decodeMountEvent(value: unknown): MountInstance[] {
  if (!value || typeof value !== 'object' || !('type' in value) || value.type !== 'snapshot'
    || !('instances' in value) || !Array.isArray(value.instances)) throw new Error('Invalid mount snapshot')
  for (const item of value.instances) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || typeof item.name !== 'string'
      || !['starting', 'running', 'failed', 'stopped'].includes(item.state)
      || typeof item.mounted !== 'boolean' || typeof item.retained !== 'boolean'
      || typeof item.dirty_nodes !== 'number' || typeof item.open_handles !== 'number') throw new Error('Invalid mount instance')
  }
  return value.instances as MountInstance[]
}
