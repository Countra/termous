import { FileKey2, Layers3, MonitorPlay } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessProfileEditorShell } from '#features/host-access'
import { FileAccessProfileEditor } from '#features/manage-file-access'
import { createVNCTargetAuthDraft, RemoteDesktopProfileEditor } from '#features/manage-remote-desktop'
import { SSHProfileEditor } from '#features/manage-ssh-access'
import { localConnectionAddress } from '../model/localConnections'
import type { HostManagementData } from '../model/types'
import type { RequestSSHCredentialCreation } from '../model/useHostCredentialCreation'
import { profileNameError, type useHostAccessWorkspaceController } from '../model/useHostAccessWorkspaceController'

interface Props {
  controller: ReturnType<typeof useHostAccessWorkspaceController>
  data: HostManagementData
  busy: boolean
  embedded?: boolean
  getHostIconUrl(id: string): string
  onManageProxies?: () => void
  onCreateSSHCredential?: RequestSSHCredentialCreation
}
export function HostAccessProfileEditor({ controller, data, busy, embedded = false, getHostIconUrl, onManageProxies, onCreateSSHCredential }: Props) {
  const { t } = useTranslation()
  const sshEditor = controller.editor?.kind === 'ssh' ? controller.editor : null
  const sshAuthMethod = controller.sshDraft.auth_method
  const sshEditorValid = sshEditor && (sshEditor.mode === 'create'
    || controller.catalog?.ssh.some((profile) => profile.id === sshEditor.profileId))
  const credentialTargetRef = useRef<{ editor: typeof sshEditor; authMethod: typeof sshAuthMethod } | null>(null)
  useLayoutEffect(() => {
    credentialTargetRef.current = sshEditorValid ? { editor: sshEditor, authMethod: sshAuthMethod } : null
    return () => { credentialTargetRef.current = null }
  }, [sshEditor, sshAuthMethod, sshEditorValid])

  const sshProxyError = controller.sshDraft.proxy_id
    && !data.proxies.some((proxy) => proxy.id === controller.sshDraft.proxy_id)
    ? t('hosts.validation.proxyMissing')
    : undefined

  const { catalog, editor } = controller
  if (!editor || !catalog) return null

  if (editor.kind === 'ssh') {
    const profile = editor.mode === 'edit'
      ? catalog.ssh.find((item) => item.id === editor.profileId)
      : undefined
    return (
      <>
        <AccessProfileEditorShell
          mode={editor.mode}
          embedded={embedded}
          title={controller.sshDraft.name.trim() || t(editor.mode === 'create' ? 'hosts.access.ssh.add' : 'hosts.access.ssh.edit')}
          icon={<FileKey2 size={17} />}
          dirty={controller.profileDirty}
          busy={busy}
          saveDisabled={controller.profileSaveDisabled || Boolean(sshProxyError)}
          error={controller.mutationError}
          canDelete={editor.mode === 'edit'}
          deleteDisabled={Boolean(profile?.is_default && catalog.ssh.length > 1)}
          deleteDisabledReason={t('hosts.access.switchDefaultBeforeDelete')}
          onBack={controller.requestCloseEditor}
          onDiscard={controller.discardProfile}
          onSave={() => void controller.saveProfile()}
          onDelete={profile ? () => void controller.requestDeleteSSH(profile.id) : undefined}
        >
          <SSHProfileEditor
            draft={controller.sshDraft}
            errors={controller.sshErrors}
            nameError={controller.profileValidationVisible ? profileNameError(controller.sshDraft.name, t) : undefined}
            submitted={controller.profileValidationVisible}
            disabled={busy}
            editingProfileId={profile?.id}
            credentials={data.credentials}
            proxies={data.proxies}
            jumpProfiles={controller.sshProfiles}
            jumpHosts={data.hostAssets}
            jumpGroups={data.groups}
            getHostIconUrl={getHostIconUrl}
            errorMessages={sshProxyError ? { proxy: sshProxyError } : undefined}
            onManageProxies={onManageProxies}
            onCreateCredential={onCreateSSHCredential && sshEditorValid ? (restoreFocus) => {
              onCreateSSHCredential({
                type: sshAuthMethod,
                restoreFocus,
                apply: (credential) => {
                  const current = credentialTargetRef.current
                  if (current?.editor !== editor || current.authMethod !== sshAuthMethod) return false
                  controller.setSSHDraft((draft) => draft.auth_method === sshAuthMethod
                    ? { ...draft, credential_id: credential.id } : draft)
                  return true
                },
              })
            } : undefined}
            onChange={controller.setSSHDraft}
          />
        </AccessProfileEditorShell>
      </>
    )
  }
  if (editor.kind === 'file') {
    const profile = editor.mode === 'edit'
      ? catalog.files.find((item) => item.id === editor.profileId)
      : undefined
    return (
      <>
        <AccessProfileEditorShell
          mode={editor.mode}
          embedded={embedded}
          title={editor.mode === 'create'
            ? t('hosts.access.file.createTitle')
            : controller.fileDraft.name.trim() || t('hosts.access.file.edit')}
          icon={<Layers3 size={17} />}
          dirty={controller.profileDirty}
          busy={busy}
          saveDisabled={controller.profileSaveDisabled}
          error={controller.mutationError}
          canDelete={editor.mode === 'edit'}
          deleteDisabled={Boolean(profile?.is_default && catalog.files.length > 1)}
          deleteDisabledReason={t('hosts.access.switchDefaultBeforeDelete')}
          onBack={controller.requestCloseEditor}
          onDiscard={controller.discardProfile}
          onSave={() => void controller.saveProfile()}
          onDelete={profile ? () => void controller.requestDeleteFile(profile.id) : undefined}
        >
          <FileAccessProfileEditor
            mode={editor.mode}
            defaultAddress={embedded ? localConnectionAddress : undefined}
            draft={controller.fileDraft}
            sshProfiles={catalog.ssh}
            errors={controller.profileValidationVisible ? controller.fileErrors : undefined}
            disabled={busy}
            onChange={controller.setFileDraft}
          />
        </AccessProfileEditorShell>
      </>
    )
  }

  const profile = editor.mode === 'edit'
    ? catalog.remote_desktops.find((item) => item.id === editor.profileId)
    : undefined
  return (
    <>
      <AccessProfileEditorShell
        mode={editor.mode}
        embedded={embedded}
        title={controller.vncDraft.name.trim() || t('hosts.access.desktop.title')}
        icon={<MonitorPlay size={17} />}
        dirty={controller.profileDirty}
        busy={busy}
        saveDisabled={controller.profileSaveDisabled}
        error={controller.mutationError}
        canDelete={editor.mode === 'edit'}
        deleteDisabled={Boolean(profile?.is_default && catalog.remote_desktops.length > 1)}
        deleteDisabledReason={t('hosts.access.switchDefaultBeforeDelete')}
        onBack={controller.requestCloseEditor}
        onDiscard={controller.discardProfile}
        onSave={() => void controller.saveProfile()}
        onDelete={profile ? () => controller.setDeleteTarget({ kind: 'remote_desktop', profileId: profile.id }) : undefined}
      >
        <RemoteDesktopProfileEditor
          draft={controller.vncDraft}
          errors={controller.vncErrors}
          submitted={controller.profileValidationVisible}
          disabled={busy}
          sshProfiles={catalog.ssh}
          hasSavedTargetAuth={controller.vncHasSavedTargetAuth}
          targetAuthDraft={controller.vncTargetAuthDraft}
          targetAuthError={controller.profileValidationVisible
            ? controller.vncTargetAuthError
            : undefined}
          onChange={draft => {
            if (embedded && editor.mode === 'create' && draft.protocol !== controller.vncDraft.protocol) {
              controller.setVNCTargetAuthDraft(createVNCTargetAuthDraft())
            }
            controller.setVNCDraft(draft)
          }}
          onTargetAuthChange={controller.setVNCTargetAuthDraft}
        />
      </AccessProfileEditorShell>
    </>
  )
}
