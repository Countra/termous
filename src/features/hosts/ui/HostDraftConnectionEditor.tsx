import { Button } from 'antd'
import { ArrowLeft } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { validateSSHAccessProfileDraft } from '#entities/ssh-access-profile'
import { SSHProfileEditor } from '#features/manage-ssh-access'
import { FileAccessProfileEditor, getFileAccessProfileEditor, SFTPProfileEditor } from '#features/manage-file-access'
import { RemoteDesktopProfileEditor, validateRemoteDesktopAccessProfileDraft, validateVNCTargetAuthDraft } from '#features/manage-remote-desktop'
import {
  hostCreationTemporaryHostId, projectHostCreationSSH, updateHostCreationFile, updateHostCreationSSH, updateHostCreationRemoteDesktop,
  type HostCreationDraft, type HostCreationValidation,
} from '../model/hostCreation.ts'
import type { HostManagementData } from '../model/types.ts'
import type { RestoreSSHCredentialFocus } from '../model/useHostCredentialCreation.ts'
import type { HostDraftConnectionSelection } from './HostDraftConnectionCatalog.tsx'
import styles from './HostCreation.module.scss'

interface Props {
  draft: HostCreationDraft
  selection: HostDraftConnectionSelection
  data: HostManagementData
  validation: HostCreationValidation
  submitted: boolean
  busy: boolean
  getHostIconUrl: (iconId: string) => string
  onChange: (draft: HostCreationDraft) => void
  onBack: () => void
  onManageProxies: () => void
  onCreateSSHCredential?: (profileId: string, restoreFocus: RestoreSSHCredentialFocus) => void
}

export function HostDraftConnectionEditor({ draft, selection, data, validation, submitted, busy,
  getHostIconUrl, onChange, onBack, onManageProxies, onCreateSSHCredential }: Props) {
  const { t } = useTranslation()
  const localSSH = projectHostCreationSSH(draft)
  const ssh = draft.ssh.find((item) => item.id === selection.id)
  const file = draft.files.find((item) => item.id === selection.id)
  const desktop = draft.remoteDesktops.find((item) => item.id === selection.id)
  const issueFor = (field: string) => submitted
    ? validation.issues.find((item) => item.kind === selection.kind && item.id === selection.id && item.field === field)
    : undefined
  const issueMessage = (field: string) => {
    const issue = issueFor(field)
    if (!issue) return undefined
    if (issue.code === 'required') return t('hosts.access.errors.required')
    if (issue.code === 'too_long') return t('hosts.access.errors.tooLong')
    return t(`hosts.creation.errors.${issue.code}`, { defaultValue: t('hosts.creation.invalid') })
  }
  const nameError = issueFor('name')?.code
  const title = selection.kind === 'file' ? file?.draft.name ?? ssh?.fileName : selection.kind === 'ssh' ? ssh?.draft.name : desktop?.draft.name
  return (
    <>
      <div className={styles['editor-nav']}>
        <Button type="text" size="small" icon={<ArrowLeft size={14} />} disabled={busy} onClick={onBack}>
          {t('hosts.creation.backToConnections')}
        </Button>
        <strong>{title?.trim() || t('hosts.creation.unnamed')}</strong>
      </div>
      {selection.kind === 'ssh' && ssh ? <SSHProfileEditor
        draft={ssh.draft} errors={validateSSHAccessProfileDraft(ssh.draft, ssh.id)} nameError={issueMessage('name')}
        submitted={submitted} disabled={busy} editingProfileId={ssh.id}
        credentials={data.credentials} proxies={data.proxies} jumpProfiles={[...data.sshAccessProfiles, ...localSSH]}
        jumpHosts={[...data.hostAssets, { ...draft.host, id: hostCreationTemporaryHostId,
          name: draft.host.name.trim() || t('hosts.newHost'), created_at: '', updated_at: '' }]}
        jumpGroups={data.groups} getHostIconUrl={getHostIconUrl} onManageProxies={onManageProxies}
        onCreateCredential={onCreateSSHCredential ? (restoreFocus) => onCreateSSHCredential(ssh.id, restoreFocus) : undefined}
        errorMessages={{ credential: issueMessage('credential_id'), proxy: issueMessage('proxy_id'), jump: issueMessage('jump_ssh_profile_id') }}
        onChange={(next) => onChange(updateHostCreationSSH(draft, ssh.id, { draft: next }))}
      /> : null}
      {selection.kind === 'file' && ssh ? <SFTPProfileEditor
        draft={{ engine: 'sftp', host_id: hostCreationTemporaryHostId, name: ssh.fileName, ssh_profile_id: ssh.id }}
        sshProfiles={localSSH}
        errors={nameError === 'required' || nameError === 'too_long' ? { name: nameError } : undefined}
        bindingLocked
        disabled={busy}
        onChange={(next) => onChange(updateHostCreationSSH(draft, ssh.id, { fileName: next.name }))}
      /> : null}
      {selection.kind === 'file' && file ? <FileAccessProfileEditor
        mode="create"
        draft={file.draft}
        sshProfiles={localSSH}
        errors={submitted ? getFileAccessProfileEditor(file.draft.engine)?.validate(file.draft, localSSH) : undefined}
        disabled={busy}
        onChange={(next) => onChange(updateHostCreationFile(draft, file.id, next))}
      /> : null}
      {selection.kind === 'remote_desktop' && desktop ? <RemoteDesktopProfileEditor
        draft={desktop.draft} errors={validateRemoteDesktopAccessProfileDraft(desktop.draft, new Set(localSSH.map((item) => item.id)))}
        submitted={submitted} disabled={busy} sshProfiles={localSSH} hasSavedTargetAuth={false}
        targetAuthDraft={desktop.targetAuthDraft} targetAuthError={submitted ? validateVNCTargetAuthDraft(desktop.targetAuthDraft) : undefined}
        onChange={(next) => onChange(updateHostCreationRemoteDesktop(draft, desktop.id, { draft: next }))}
        onTargetAuthChange={(next) => onChange(updateHostCreationRemoteDesktop(draft, desktop.id, { targetAuthDraft: next }))}
      /> : null}
    </>
  )
}
