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

export function groupRemoteHosts(inventory?: Inventory) {
  const hosts = inventory?.hosts ?? []
  const localHost = inventory?.localHostId ? hosts.find(host => host.id === inventory.localHostId) : undefined
  return { hosts: localHost ? hosts.filter(host => host.id !== localHost.id) : hosts, localHost }
}

export function filterRemoteSessions(inventory: Inventory | undefined, filter: string, copy: RemoteCopy, name: (session: Session) => string) {
  const sessions = inventory?.sessions ?? []
  const query = filter.trim().toLowerCase()
  if (!query) return sessions
  return sessions.filter(session => {
    const host = inventory?.hosts.find(item => item.id === session.hostId)
    const hostName = host && host.id === inventory?.localHostId ? `${copy.localConnections} ${host.name}` : host?.name ?? ''
    const kind = session.kind === 'desktop' ? copy.desktop : session.kind === 'ssh' ? copy.terminal : copy.files
    return `${name(session)} ${session.kind} ${session.engine} ${kind} ${hostName}`.toLowerCase().includes(query)
  })
}
