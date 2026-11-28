import type { Inventory, Session } from '#entities/remote-control'
import type { RemoteCopy } from '#features/remote-control'

export type RemoteResourceTab = 'hosts' | 'sessions'
export type RemoteResourceFilters = Record<RemoteResourceTab, string>

export function filterRemoteSessions(inventory: Inventory | undefined, filter: string, copy: RemoteCopy, name: (session: Session) => string) {
  const sessions = inventory?.sessions ?? []
  const query = filter.trim().toLowerCase()
  if (!query) return sessions
  return sessions.filter(session => {
    const host = inventory?.hosts.find(item => item.id === session.hostId)?.name ?? ''
    const kind = session.kind === 'desktop' ? copy.desktop : session.kind === 'ssh' ? copy.terminal : copy.files
    return `${name(session)} ${session.kind} ${session.engine} ${kind} ${host}`.toLowerCase().includes(query)
  })
}
