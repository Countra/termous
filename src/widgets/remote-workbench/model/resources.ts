import type { Host, Inventory, Session } from '#entities/remote-control'
import type { RemoteCopy } from '#features/remote-control'

export type RemoteResourceTab = 'hosts' | 'sessions'
export type RemoteResourceFilters = Record<RemoteResourceTab, string>
export type RemoteConnectionKind = 'ssh' | 'files' | 'desktop'

export function searchRemoteConnections(connections: Host['connections'], host: string, query: string, copy: RemoteCopy) {
  return connections.filter(profile => {
    if (profile.kind !== 'ssh' && profile.kind !== 'files' && profile.kind !== 'desktop') return false
    const label = profile.kind === 'desktop' ? copy.desktop : profile.kind === 'ssh' ? copy.terminal : copy.files
    return `${host} ${profile.name} ${profile.kind} ${profile.engine} ${label}`.toLowerCase().includes(query)
  })
}

export function filterDeviceConnections(localHost: Host | undefined, deviceName: string, query: string, copy: RemoteCopy, hasDesktop: boolean) {
  const origin = `${copy.localConnections} ${deviceName} ${localHost?.name ?? ''}`
  return {
    profiles: searchRemoteConnections(localHost?.connections ?? [], origin, query, copy),
    desktop: hasDesktop && `${origin} ${copy.deviceDesktop} ${copy.desktop} ${copy.deviceDesktopHint}`.toLowerCase().includes(query),
  }
}

export type HostSort = {
  by: 'default' | 'name' | 'recent'
  direction: 'asc' | 'desc'
}

export const defaultHostSort: HostSort = { by: 'default', direction: 'asc' }

export function parseHostSort(value: unknown): HostSort {
  // 旧版只保存排序字段，最近连接沿用最新在前，其余沿用正序。
  const field = typeof value === 'object' && value && 'by' in value ? value.by : value
  if (field !== 'name' && field !== 'recent' && field !== 'default') return defaultHostSort
  const direction = typeof value === 'object' && value && 'direction' in value ? value.direction : undefined
  return { by: field, direction: direction === 'desc' || direction === 'asc' ? direction : field === 'recent' ? 'desc' : 'asc' }
}

export function remoteSessionHostLookup(inventory?: Inventory) {
  const byId = new Map(inventory?.hosts.map(host => [host.id, host]))
  return (session: Session) => {
    if (session.hostId) return byId.get(session.hostId)
    if (!session.profileId) return undefined
    return inventory?.hosts.find(host => host.connections.some(profile =>
      profile.id === session.profileId && profile.kind === session.kind))
  }
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export type RemoteResources = ReturnType<typeof remoteResources>

export function remoteResources(inventory?: Inventory, order: HostSort = defaultHostSort) {
  const hosts = inventory?.hosts ?? []
  const localHost = inventory?.localHostId ? hosts.find(host => host.id === inventory.localHostId) : undefined
  const ordinary = hosts.filter(host => !localHost || host.id !== localHost.id)
  const descending = order.direction === 'desc'
  if (order.by === 'default' && descending) ordinary.reverse()
  if (order.by === 'name') ordinary.sort((a, b) => byName.compare(a.name, b.name) * (descending ? -1 : 1))
  if (order.by === 'recent') ordinary.sort((a, b) => {
    // 名次越小连接越新。无记录的主机始终置后，并保留它们在清单中的顺序。
    if (!a.recentRank) return b.recentRank ? 1 : 0
    if (!b.recentRank) return -1
    return descending ? a.recentRank - b.recentRank : b.recentRank - a.recentRank
  })
  return { hosts: ordinary, localHost, order, sessions: inventory?.sessions ?? [], sessionHost: remoteSessionHostLookup(inventory) }
}

export function filterRemoteSessions(resources: RemoteResources, filter: string, copy: RemoteCopy, name: (session: Session) => string) {
  const { sessions, sessionHost, localHost } = resources
  const query = filter.trim().toLowerCase()
  if (!query) return sessions
  return sessions.filter(session => {
    const host = sessionHost(session)
    const hostName = host && host === localHost ? `${copy.localConnections} ${host.name}` : host?.name ?? ''
    const kind = session.kind === 'desktop' ? copy.desktop : session.kind === 'ssh' ? copy.terminal : copy.files
    return `${name(session)} ${session.kind} ${session.engine} ${kind} ${hostName}`.toLowerCase().includes(query)
  })
}
