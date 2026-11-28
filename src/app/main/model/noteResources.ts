import type { NoteResource, NoteResourceKind } from '#entities/note'
import type { ForwardProfile } from '#entities/forward'
import { selectDefaultSSHAccessProfile, type SSHAccessProfile } from '#entities/ssh-access-profile'

type ResourceRow = {id: string; name: string; host_id?: string}

export function buildNoteResources(catalog: {
  hostAssets: ResourceRow[]; sshAccessProfiles: SSHAccessProfile[]; fileAccessProfiles: ResourceRow[]
  remoteDesktopProfiles: ResourceRow[]; forwardProfiles: ForwardProfile[]
}): NoteResource[] {
  const hosts = new Map(catalog.hostAssets.map(host => [host.id, host.name]))
  function resource(kind: NoteResourceKind, row: ResourceRow): NoteResource {
    return {
      kind, id: row.id, hostId: row.host_id,
      label: [row.host_id && hosts.get(row.host_id), row.name || row.id].filter(Boolean).join(' / '),
    }
  }
  return [
    ...catalog.hostAssets.map(row => resource('host', row)),
    ...catalog.sshAccessProfiles.map(row => resource('ssh_profile', row)),
    ...catalog.fileAccessProfiles.map(row => resource('file_profile', row)),
    ...catalog.remoteDesktopProfiles.map(row => resource('desktop_profile', row)),
    ...catalog.forwardProfiles.map(row => {
      const result = resource('forward_profile', row)
      const route = row.ssh_profile_id || selectDefaultSSHAccessProfile(catalog.sshAccessProfiles, row.host_id)?.id
      if (route) result.forwardRoute = {...row, ssh_profile_id: route}
      return result
    }),
  ]
}
