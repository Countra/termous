import type { HostAccessCatalog } from '#entities/host-asset'
import { AccessProfileCatalog, type useSSHProfileReachability } from '#features/host-access'
import type { useHostAccessWorkspaceController } from '../model/useHostAccessWorkspaceController'

export function HostProfileCatalog({ controller, catalog, busy, reachability, onManageEnvironments, compact = false }: {
  controller: ReturnType<typeof useHostAccessWorkspaceController>
  catalog: HostAccessCatalog
  busy: boolean
  compact?: boolean
  onManageEnvironments?: (profileId: string) => void
  reachability?: ReturnType<typeof useSSHProfileReachability>
}) {
  return (
    <AccessProfileCatalog
      catalog={catalog}
      compact={compact}
      busy={busy}
      sshReachability={reachability?.states ?? {}}
      sshReachabilityRefreshing={catalog.ssh.some(profile => reachability?.pendingProfileIds.has(profile.id))}
      sshReachabilityError={reachability?.error?.message}
      onRefreshSSHReachability={() => void reachability?.refreshMany(catalog.ssh.map(profile => profile.id))}
      onCreateSSH={() => controller.requestEditor({ kind: 'ssh', mode: 'create' })}
      onManageSSHEnvironments={onManageEnvironments}
      onEditSSH={profile => controller.requestEditor({ kind: 'ssh', mode: 'edit', profileId: profile.id })}
      onDeleteSSH={profile => void controller.requestDeleteSSH(profile.id)}
      onSetDefaultSSH={profile => void controller.setDefaultProfile('ssh', profile.id)}
      onCreateFile={() => controller.requestEditor({ kind: 'file', mode: 'create' })}
      onEditFile={profile => controller.requestEditor({ kind: 'file', mode: 'edit', profileId: profile.id })}
      onDeleteFile={profile => void controller.requestDeleteFile(profile.id)}
      onSetDefaultFile={profile => void controller.setDefaultProfile('file', profile.id)}
      onCreateRemoteDesktop={() => controller.requestEditor({ kind: 'remote_desktop', mode: 'create' })}
      onEditRemoteDesktop={profile => controller.requestEditor({ kind: 'remote_desktop', mode: 'edit', profileId: profile.id })}
      onDeleteRemoteDesktop={profile => controller.setDeleteTarget({ kind: 'remote_desktop', profileId: profile.id })}
      onSetDefaultRemoteDesktop={profile => void controller.setDefaultProfile('remote_desktop', profile.id)}
    />
  )
}
