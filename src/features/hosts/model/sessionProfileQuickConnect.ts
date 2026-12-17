import type { HostAsset } from '#entities/host-asset'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import type { HostLauncherIntent } from './hostLauncherIntent.ts'
import { buildHostLauncherProfileItems, type HostLauncherProfileMenuItem } from './hostLauncherProfiles.ts'
import type { HostLauncherProfileData } from './types.ts'

export type SessionProfileQuickConnectHost = Pick<HostAsset, 'id' | 'name' | 'icon_id'>
  & Partial<Pick<HostAsset, 'favorite' | 'group_id' | 'note' | 'platform' | 'tags'>>

export interface SessionProfileQuickConnectItem {
  profile: HostLauncherProfileMenuItem
  host?: SessionProfileQuickConnectHost
  ssh?: Pick<SSHAccessProfile, 'auth_method' | 'last_connected_at'>
  unavailableReason: 'route_missing' | 'host_missing' | null
}

export function buildSessionProfileQuickConnectItems(
  data: HostLauncherProfileData,
  intent: HostLauncherIntent,
  hosts: readonly SessionProfileQuickConnectHost[],
): SessionProfileQuickConnectItem[] {
  const hostById = new Map(hosts.map((host) => [host.id, host]))
  const sshById = new Map(intent === 'terminal' ? data.sshAccessProfiles.map((profile) => [profile.id, profile]) : [])
  const items = buildHostLauncherProfileItems(data, intent).map<SessionProfileQuickConnectItem>((profile) => {
    const host = hostById.get(profile.hostId)
    const ssh = sshById.get(profile.profileId)
    return {
      profile,
      host,
      ssh: ssh && { auth_method: ssh.auth_method, last_connected_at: ssh.last_connected_at },
      // 独立文件配置可以不绑定主机；已绑定但主机被移除时不能继续连接。
      unavailableReason: profile.hostId && !host ? 'host_missing'
        : profile.availability === 'ready' ? null : 'route_missing',
    }
  })
  // 工作站沿用收藏和最近连接优先级，时间取所选 SSH Profile 的记录。
  return intent === 'terminal' ? items.sort(compareSSHQuickConnectItems) : items
}

function compareSSHQuickConnectItems(left: SessionProfileQuickConnectItem, right: SessionProfileQuickConnectItem) {
  const availabilityOrder = Number(Boolean(left.unavailableReason)) - Number(Boolean(right.unavailableReason))
  const favoriteOrder = Number(Boolean(right.host?.favorite)) - Number(Boolean(left.host?.favorite))
  const recentOrder = (Date.parse(right.ssh?.last_connected_at ?? '') || 0)
    - (Date.parse(left.ssh?.last_connected_at ?? '') || 0)
  return availabilityOrder || favoriteOrder || recentOrder || (left.host?.name ?? '').localeCompare(
    right.host?.name ?? '',
    undefined,
    { numeric: true, sensitivity: 'base' },
  )
}

export function filterSessionProfileQuickConnectItems(
  items: readonly SessionProfileQuickConnectItem[],
  query: string,
): SessionProfileQuickConnectItem[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return items.filter(({ profile, host, ssh }) => {
    const searchable = [
      profile.name, profile.endpoint, profile.technology, profile.route?.name, profile.route?.endpoint,
      host?.name, host?.group_id, ...(host?.tags ?? []), ssh?.auth_method,
    ].join(' ').toLowerCase()
    return tokens.every((token) => searchable.includes(token))
  })
}
