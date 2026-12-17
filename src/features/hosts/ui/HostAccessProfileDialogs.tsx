import { useTranslation } from 'react-i18next'
import { countRemoteDesktopProfileRuntimeUsage, countSSHProfileRuntimeUsage, mergeSSHProfileRuntimeUsage } from '#features/host-access'
import { ConfirmDialog } from '#shared/ui'
import type { HostManagementData } from '../model/types'
import type { useHostAccessWorkspaceController } from '../model/useHostAccessWorkspaceController'

export function HostAccessProfileDialogs({ controller, data }: {
  controller: ReturnType<typeof useHostAccessWorkspaceController>
  data: HostManagementData
}) {
  const { t } = useTranslation()
  const deleteTarget = controller.deleteTarget
  const desktopProfile = deleteTarget?.kind === 'remote_desktop'
    ? controller.catalog?.remote_desktops.find(profile => profile.id === deleteTarget.profileId)
    : undefined
  const missingDesktop = deleteTarget?.kind === 'remote_desktop' && !desktopProfile
  const runtimeUsage = deleteTarget?.kind === 'ssh'
    ? mergeSSHProfileRuntimeUsage(
      deleteTarget.references,
      countSSHProfileRuntimeUsage(
        deleteTarget.profileId,
        data.sessions,
        data.fileSessions,
        data.forwards,
        data.remoteDesktopSessions,
      ),
    )
    : null
  const remoteDesktopRuntimeUsage = deleteTarget?.kind === 'remote_desktop'
    ? countRemoteDesktopProfileRuntimeUsage(deleteTarget.profileId, data.remoteDesktopSessions)
    : 0
  const blocking = deleteTarget?.kind === 'ssh'
    ? deleteTarget.references.blocking_total > 0 || (runtimeUsage?.total ?? 0) > 0
    : deleteTarget?.kind === 'file'
      ? deleteTarget.references.blocking_total > 0
      : remoteDesktopRuntimeUsage > 0
  const deleteDescription = deleteTarget?.kind === 'ssh'
    ? t(blocking ? 'hosts.access.ssh.deleteBlocked' : 'hosts.access.ssh.deleteDescription', {
      files: deleteTarget.references.companion_files,
      mounts: deleteTarget.references.mount_profiles ?? 0,
      companionAgents: deleteTarget.references.companion_agent_sessions,
      independentFiles: deleteTarget.references.independent_file_profiles,
      forwards: deleteTarget.references.forward_profiles,
      desktops: deleteTarget.references.remote_desktop_routes,
      jumps: deleteTarget.references.jump_profile_consumers,
      terminals: runtimeUsage?.terminalSessions ?? 0,
      fileSessions: runtimeUsage?.fileSessions ?? 0,
      backgroundForwards: runtimeUsage?.backgroundForwards ?? 0,
      remoteDesktopSessions: runtimeUsage?.remoteDesktopSessions ?? 0,
    })
    : deleteTarget?.kind === 'file'
      ? t(blocking ? 'hosts.access.file.deleteBlocked' : 'hosts.access.file.deleteDescription', {
          mounts: deleteTarget.references.mount_profiles ?? 0,
          agents: deleteTarget.references.agent_sessions,
          sessions: deleteTarget.references.active_file_sessions,
        })
      : desktopProfile ? t(blocking ? 'hosts.access.desktop.deleteBlocked' : 'hosts.access.desktop.deleteDescription', {
          name: desktopProfile.name,
          protocol: desktopProfile.protocol.toUpperCase(),
          sessions: remoteDesktopRuntimeUsage,
        }) : t('hosts.access.errors.profileMissing')
  const blockingTitle = deleteTarget?.kind === 'remote_desktop'
    ? 'hosts.access.desktop.deleteBlockedTitle'
    : deleteTarget?.kind === 'file'
      ? 'hosts.access.file.deleteBlockedTitle'
      : 'hosts.access.ssh.deleteBlockedTitle'
  const acknowledgeOnly = blocking || missingDesktop
  return (
    <>
      <ConfirmDialog
        open={Boolean(controller.pendingNavigation)}
        title={t('hosts.unsavedTitle')}
        description={t('hosts.access.unsavedDescription')}
        confirmLabel={t('hosts.discardAndContinue')}
        danger
        onCancel={controller.cancelPendingNavigation}
        onConfirm={controller.confirmPendingNavigation}
      />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t(blocking ? blockingTitle : 'hosts.access.deleteProfileTitle')}
        description={controller.mutationError || deleteDescription}
        confirmLabel={t(acknowledgeOnly ? 'app.confirm' : 'app.delete')}
        danger={!acknowledgeOnly}
        showCancelButton={!acknowledgeOnly}
        confirmLoading={controller.operationBusy}
        onCancel={() => controller.setDeleteTarget(null)}
        onConfirm={() => {
          if (acknowledgeOnly) {
            controller.setDeleteTarget(null)
            return
          }
          void controller.confirmDeleteProfile()
        }}
      />
    </>
  )
}
