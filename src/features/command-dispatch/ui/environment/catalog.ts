import type { CommandEnvironmentCatalog, CommandEnvironmentPreset, CommandTemplateInfo } from '#entities/command-dispatch'
import type { HostGroup } from '#entities/host'
import type { HostAsset } from '#entities/host-asset'
import type { Session } from '#entities/session'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'

export interface CommandEnvironmentDirectory {
  hostAssets: HostAsset[]
  sshAccessProfiles: SSHAccessProfile[]
  groups: HostGroup[]
  localHostId?: string
  sessions: Session[]
}

export type Platform = 'windows' | 'linux'
export type Entry = CommandTemplateInfo | CommandEnvironmentPreset
export type EntryKind = 'template' | 'preset'
export interface Profile {
  id: string
  hostId: string
  host: string
  name: string
  endpoint: string
  label: string
  group: string
  platform?: Platform
}

export function profileDirectory(directory: CommandEnvironmentDirectory) {
  const groups = new Map(directory.groups.map(group => [group.id, group.name]))
  const hosts = new Map(directory.hostAssets.map(host => [host.id, host]))
  const platforms = new Map<string, Platform>()
  for (const session of directory.sessions) {
    const runtime = session.ssh_runtime
    if (session.kind === 'ssh' && session.status === 'connected' && session.ssh_profile_id && runtime?.status === 'ready'
      && (runtime.platform === 'linux' || runtime.platform === 'windows')) platforms.set(session.ssh_profile_id, runtime.platform)
  }
  const profiles = new Map<string, Profile>()
  // 主机目录的默认连接投影会丢失同一主机的其他账号。这里仅摘取普通 SSH 配置的展示字段。
  for (const profile of directory.sshAccessProfiles) {
    const host = hosts.get(profile.host_id)
    if (!host || host.id === directory.localHostId) continue
    const address = profile.address.includes(':') && !profile.address.startsWith('[') ? '[' + profile.address + ']' : profile.address
    const endpoint = profile.username + '@' + address + ':' + profile.port
    profiles.set(profile.id, {
      id: profile.id, hostId: host.id, host: host.name, name: profile.name, endpoint, group: groups.get(host.group_id) ?? '',
      label: [host.name, profile.name, endpoint].filter(Boolean).join(' · '),
      platform: platforms.get(profile.id),
    })
  }
  return profiles
}

export function entryKey(item: Entry) {
  return ('bindings' in item ? 'template:' : 'preset:') + item.id
}

export function platformLabel(platforms: Platform[] | undefined, universal: string) {
  if (platforms?.length === 2) return universal
  return platforms?.[0] === 'windows' ? 'Windows' : platforms?.[0] === 'linux' ? 'Linux' : '—'
}

export function entryBindings(item: Entry) {
  return 'bindings' in item ? item.bindings : [item]
}

export function sameEnvironmentVersion(item: Entry, next?: Entry) {
  if (!next || next.revision !== item.revision || entryKey(item) !== entryKey(next) ||
    environmentManager(item) !== environmentManager(next)) return false
  if ('ssh_profile_id' in item && 'ssh_profile_id' in next && item.route_confirmation !== next.route_confirmation) return false
  const links = new Map(entryBindings(next).map(link => [link.id, link]))
  const original = entryBindings(item)
  return links.size === original.length && original.every(link => {
    const updated = links.get(link.id)
    return updated?.revision === link.revision && updated.ssh_profile_id === link.ssh_profile_id &&
      !!updated.route_changed === !!link.route_changed
  })
}

export function environmentManager(item: Entry) {
  const owner = item.ownership
  if (!owner || owner.managed_by_user || owner.removed || owner.source === 'user') return 'user'
  return owner.source
}

export function managerInput(item: Entry | undefined, keep: boolean) {
  if (item?.ownership?.removed) return { keep_manager: false }
  return item && environmentManager(item) !== 'user' ? { keep_manager: keep } : {}
}

export function initialFilters(profile = '') {
  return { query: '', kind: 'all', profile, host: '', platform: '', binding: '', source: '', manager: '' }
}
export type Filters = ReturnType<typeof initialFilters>

export function filterCatalog(catalog: CommandEnvironmentCatalog, profiles: Map<string, Profile>, filters: Filters) {
  const tokens = filters.query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const matches = (item: Entry) => {
    if (filters.source && filters.source !== (item.ownership?.source ?? 'user')) return false
    if (filters.manager === 'removed' ? !item.ownership?.removed : filters.manager && filters.manager !== environmentManager(item)) return false
    if (filters.platform && !item.platforms?.some(platform => platform === filters.platform)) return false
    const links = entryBindings(item)
    if (filters.binding === 'unbound' && links.length) return false
    if (filters.binding === 'bound' && !links.length) return false
    const matched = links.filter(link => (!filters.profile || link.ssh_profile_id === filters.profile)
      && (!filters.host || profiles.get(link.ssh_profile_id)?.hostId === filters.host)
      && (filters.binding !== 'changed' || link.route_changed))
    if ((filters.profile || filters.host || filters.binding === 'changed') && !matched.length) return false
    if (!tokens.length) return true
    const terms = [item.name, item.cwd, item.shell, item.ownership?.creator_name, ...(item.variable_names ?? [])]
    for (const link of matched) {
      const profile = profiles.get(link.ssh_profile_id)
      if (profile) terms.push(profile.label, profile.group)
    }
    const search = terms.join(' ').toLocaleLowerCase()
    return tokens.every(token => search.includes(token))
  }
  const templates = catalog.templates.filter(matches)
  const presets = catalog.presets.filter(matches)
  return {
    counts: { all: templates.length + presets.length, template: templates.length, preset: presets.length },
    items: filters.kind === 'template' ? templates : filters.kind === 'preset' ? presets : [...templates, ...presets],
  }
}
