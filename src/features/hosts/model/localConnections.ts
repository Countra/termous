import type { HostAccessCatalog, HostAsset } from '#entities/host-asset'
import { normalizeRemoteDesktopIPAddress } from '#entities/remote-desktop'

export const localConnectionAddress = '127.0.0.1'

export interface LocalConnectionsState {
  host_id: string
  host?: HostAsset
}

export interface LocalServiceCandidate {
  id: string
  protocol: 'rdp' | 'vnc' | 'ssh'
  address: string
  port: number
  username?: string
  domain?: string
}

export interface LocalConnectionsGateway {
  localConnections(signal?: AbortSignal): Promise<LocalConnectionsState>
  ensureLocalHost(signal?: AbortSignal): Promise<LocalConnectionsState>
  discoverLocalServices(signal?: AbortSignal): Promise<LocalServiceCandidate[]>
  quickAddLocalConnection(id: string, signal?: AbortSignal): Promise<{ host_id: string; profile_id: string; created: boolean }>
}

export function unconfiguredLocalServices(candidates: LocalServiceCandidate[], catalog: HostAccessCatalog | null) {
  const endpoints = new Set<string>()
  const key = (protocol: string, address: string, port: number) => {
    return `${protocol}/${normalizeRemoteDesktopIPAddress(address.trim().replace(/^\[(.*)\]$/, '$1'))}/${port}`
  }
  for (const profile of catalog?.ssh ?? []) {
    if (!profile.proxy_id && !profile.jump_ssh_profile_id) {
      endpoints.add(key('ssh', profile.address, profile.port))
    }
  }
  for (const profile of catalog?.remote_desktops ?? []) {
    if (profile.route !== 'direct') continue
    const target = profile.protocol === 'rdp' ? profile.rdp : profile.vnc
    endpoints.add(key(profile.protocol, target.target_host, target.port))
  }
  return candidates.filter(candidate => !endpoints.has(key(candidate.protocol, candidate.address, candidate.port)))
}
