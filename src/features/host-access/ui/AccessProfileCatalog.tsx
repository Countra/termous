import { RelatedNotesButton, type NoteReference } from '#entities/note'
import { Button, Tooltip } from 'antd'
import {
  CircleCheck,
  FileKey2,
  FolderSync,
  MonitorPlay,
  Pencil,
  Plus,
  RefreshCw,
  SquareTerminal,
  Trash2,
} from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  projectFileAccessProfile,
  type FileAccessProfile,
} from '#entities/file-access-profile'
import type { HostAccessCatalog } from '#entities/host-asset'
import type { HostReachability } from '#entities/host'
import {
  projectRemoteDesktopAccessProfile,
  type RemoteDesktopAccessProfile,
} from '#entities/remote-desktop'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import type { SSHProfileReachabilityIndex } from '../model/sshProfileReachability.ts'
import { CompactAccessProfileRow } from './CompactAccessProfileRow'
import styles from './HostAccess.module.scss'

interface AccessProfileCatalogProps {
  catalog: HostAccessCatalog
  compact?: boolean
  busy: boolean
  sshReachability: SSHProfileReachabilityIndex
  sshReachabilityRefreshing: boolean
  sshReachabilityError?: string
  onRefreshSSHReachability: () => void
  onCreateSSH: () => void
  onManageSSHEnvironments?: (profileId: string) => void
  onEditSSH: (profile: SSHAccessProfile) => void
  onDeleteSSH: (profile: SSHAccessProfile) => void
  onSetDefaultSSH: (profile: SSHAccessProfile) => void
  onCreateFile: () => void
  onEditFile: (profile: FileAccessProfile) => void
  onDeleteFile: (profile: FileAccessProfile) => void
  onSetDefaultFile: (profile: FileAccessProfile) => void
  onCreateRemoteDesktop: () => void
  onEditRemoteDesktop: (profile: RemoteDesktopAccessProfile) => void
  onDeleteRemoteDesktop: (profile: RemoteDesktopAccessProfile) => void
  onSetDefaultRemoteDesktop: (profile: RemoteDesktopAccessProfile) => void
}

export function AccessProfileCatalog({
  catalog,
  compact = false,
  busy,
  sshReachability,
  sshReachabilityRefreshing,
  sshReachabilityError,
  onRefreshSSHReachability,
  onCreateSSH,
  onManageSSHEnvironments,
  onEditSSH,
  onDeleteSSH,
  onSetDefaultSSH,
  onCreateFile,
  onEditFile,
  onDeleteFile,
  onSetDefaultFile,
  onCreateRemoteDesktop,
  onEditRemoteDesktop,
  onDeleteRemoteDesktop,
  onSetDefaultRemoteDesktop,
}: AccessProfileCatalogProps) {
  const { t } = useTranslation()
  const sshById = new Map(catalog.ssh.map((profile) => [profile.id, profile]))
  const refreshReachabilityLabel = sshReachabilityError
    ? t('hosts.access.reachability.refreshFailed')
    : t('hosts.access.reachability.refreshAll')

  return (
    <div className={styles.catalog} data-compact={compact || undefined}>
      {(!compact || catalog.ssh.length > 0) && <AccessProfileSection
        compact={compact}
        icon={<FileKey2 size={16} />}
        title={t('hosts.access.ssh.title')}
        count={catalog.ssh.length}
        actionLabel={t('hosts.access.ssh.add')}
        actionDisabled={busy}
        headerAction={compact ? undefined : (
          <Tooltip title={sshReachabilityError
            ? `${refreshReachabilityLabel} · ${sshReachabilityError}`
            : refreshReachabilityLabel}
          >
            <Button
              type="default"
              size="small"
              className={styles['section-refresh']}
              loading={sshReachabilityRefreshing}
              icon={<RefreshCw size={14} strokeWidth={2} aria-hidden="true" />}
              aria-label={refreshReachabilityLabel}
              data-error={sshReachabilityError ? 'true' : 'false'}
              disabled={busy || catalog.ssh.length === 0 || sshReachabilityRefreshing}
              onClick={onRefreshSSHReachability}
            />
          </Tooltip>
        )}
        onAdd={onCreateSSH}
      >
        {catalog.ssh.length === 0 ? (
          <ProfileEmpty label={t('hosts.access.ssh.empty')} />
        ) : catalog.ssh.map((profile) => (
          <AccessProfileRow
            key={profile.id}
            compact={compact}
            name={profile.name || `${profile.username}@${profile.address}`}
            type="SSH"
            detail={`${profile.username}@${profile.address}:${profile.port}`}
            isDefault={profile.is_default}
            busy={busy}
            reachability={sshReachability[profile.id]}
            showReachability={!compact}
            deleteDisabled={profile.is_default && catalog.ssh.length > 1}
            onEdit={() => onEditSSH(profile)}
            onManageEnvironments={onManageSSHEnvironments && (() => onManageSSHEnvironments(profile.id))}
            noteTarget={{kind: 'ssh_profile', id: profile.id}}
            onDelete={() => onDeleteSSH(profile)}
            onSetDefault={() => onSetDefaultSSH(profile)}
          />
        ))}
      </AccessProfileSection>}

      {(!compact || catalog.files.length > 0) && <AccessProfileSection
        compact={compact}
        icon={<FolderSync size={16} />}
        title={t('hosts.access.file.title')}
        count={catalog.files.length}
        actionLabel={t('hosts.access.file.add')}
        actionDisabled={busy}
        onAdd={onCreateFile}
      >
        {catalog.files.length === 0 ? (
          <ProfileEmpty label={t('hosts.access.file.empty')} />
        ) : catalog.files.map((profile) => {
          const projection = projectFileAccessProfile(profile)
          const ssh = projection.routeDependency
            ? sshById.get(projection.routeDependency.profileId)
            : undefined
          const detail = ssh
            ? t('hosts.access.file.boundTo', { name: ssh.name || ssh.address })
            : profile.engine === 'sftp'
              ? t('hosts.access.file.missingSSH')
              : projection.endpoint ?? t('hosts.access.file.unsupportedEditor')
          return (
            <AccessProfileRow
              key={profile.id}
              compact={compact}
              name={profile.name}
              type={projection.technology.shortLabel ?? projection.technology.id.toUpperCase()}
              typeLabel={projection.technology.label}
              detail={detail}
              isDefault={profile.is_default}
              busy={busy}
              editDisabled={!projection.technology.editable}
              deleteDisabled={profile.is_default && catalog.files.length > 1}
              onEdit={() => onEditFile(profile)}
              noteTarget={{kind: 'file_profile', id: profile.id}}
              onDelete={() => onDeleteFile(profile)}
              onSetDefault={() => onSetDefaultFile(profile)}
            />
          )
        })}
      </AccessProfileSection>}

      {(!compact || catalog.remote_desktops.length > 0) && <AccessProfileSection
        compact={compact}
        icon={<MonitorPlay size={16} />}
        title={t('hosts.access.desktop.title')}
        count={catalog.remote_desktops.length}
        actionLabel={t('hosts.access.desktop.add')}
        actionDisabled={busy}
        onAdd={onCreateRemoteDesktop}
      >
        {catalog.remote_desktops.length === 0 ? (
          <ProfileEmpty label={t('hosts.access.desktop.empty')} />
        ) : catalog.remote_desktops.map((profile) => {
          const projection = projectRemoteDesktopAccessProfile(profile)
          const ssh = projection.routeDependency
            ? sshById.get(projection.routeDependency.profileId)
            : undefined
          const detail = projection.routeDependency
            ? `${projection.endpoint} · ${ssh?.name || t('hosts.access.file.missingSSH')}`
            : compact ? projection.endpoint : `${projection.endpoint} · ${t('remoteDesktop.route.direct')}`
          return (
            <AccessProfileRow
              key={profile.id}
              compact={compact}
              name={profile.name}
              type={projection.technology.label}
              detail={detail}
              isDefault={profile.is_default}
              busy={busy}
              deleteDisabled={profile.is_default && catalog.remote_desktops.length > 1}
              onEdit={() => onEditRemoteDesktop(profile)}
              noteTarget={{kind: 'desktop_profile', id: profile.id}}
              onDelete={() => onDeleteRemoteDesktop(profile)}
              onSetDefault={() => onSetDefaultRemoteDesktop(profile)}
            />
          )
        })}
      </AccessProfileSection>}
    </div>
  )
}

function AccessProfileSection({
  compact = false,
  icon,
  title,
  count,
  actionLabel,
  actionDisabled = false,
  headerAction,
  onAdd,
  children,
}: {
  compact?: boolean
  icon: ReactNode
  title: string
  count: number
  actionLabel?: string
  actionDisabled?: boolean
  headerAction?: ReactNode
  onAdd?: () => void
  children: ReactNode
}) {
  const titleId = useId()
  return (
    <section className={styles.section} aria-labelledby={compact ? titleId : undefined}>
      <header className={styles['section-header']}>
        {!compact && <span className={styles['section-icon']} aria-hidden="true">{icon}</span>}
        {compact ? <h4 id={titleId}>{title}</h4> : <strong>{title}</strong>}
        {!compact && <small>{count}</small>}
        {!compact && (headerAction || (actionLabel && onAdd)) ? (
          <span className={styles['section-actions']}>
            {headerAction}
            {actionLabel && onAdd ? (
              <Button
                type="default"
                size="small"
                className={styles['section-add']}
                icon={<Plus size={13} strokeWidth={2.2} aria-hidden="true" />}
                disabled={actionDisabled}
                onClick={onAdd}
              >
                {actionLabel}
              </Button>
            ) : null}
          </span>
        ) : null}
      </header>
      {compact ? <ul className={styles.rows}>{children}</ul> : <div className={styles.rows}>{children}</div>}
    </section>
  )
}

function AccessProfileRow({
  compact = false,
  noteTarget,
  name,
  type,
  typeLabel = type,
  detail,
  isDefault,
  busy,
  deleteDisabled = false,
  editDisabled = false,
  onEdit,
  onManageEnvironments,
  onDelete,
  onSetDefault,
  reachability,
  showReachability = false,
}: {
  compact?: boolean
  noteTarget: NoteReference
  name: string
  type: string
  typeLabel?: string
  detail: string
  isDefault: boolean
  busy: boolean
  deleteDisabled?: boolean
  editDisabled?: boolean
  onEdit: () => void
  onManageEnvironments?: () => void
  onDelete?: () => void
  onSetDefault: () => void
  reachability?: HostReachability
  showReachability?: boolean
}) {
  const { t } = useTranslation()
  if (compact) {
    return <CompactAccessProfileRow noteTarget={noteTarget} name={name} protocol={typeLabel} detail={detail}
      isDefault={isDefault} busy={busy} editDisabled={editDisabled} deleteDisabled={deleteDisabled}
      onEdit={onEdit} onDelete={onDelete} onSetDefault={onSetDefault} />
  }
  const setDefaultLabel = `${t('hosts.access.setDefault')} ${name}`
  const deleteDisabledReason = t('hosts.access.switchDefaultBeforeDelete')
  return (
    <div className={styles.row} data-default={isDefault ? 'true' : 'false'}>
      <Tooltip title={typeLabel}>
        <span className={styles['row-kind']} aria-label={typeLabel}>{type}</span>
      </Tooltip>
      <span className={styles['row-copy']}>
        <span>
          <strong>{name}</strong>
          {isDefault ? <em><CircleCheck size={10} />{t('hosts.access.default')}</em> : null}
        </span>
        <small>{detail}</small>
      </span>
      <span className={styles['row-controls']}>
        <span className={styles['row-status']}>
          {showReachability ? <ProfileReachability state={reachability} /> : null}
        </span>
        <span className={styles['row-actions']} data-environments={!!onManageEnvironments || undefined}>
          {!isDefault ? (
            <Tooltip title={setDefaultLabel}>
              <Button
                type="text"
                size="small"
                icon={<CircleCheck size={14} />}
                aria-label={setDefaultLabel}
                disabled={busy}
                onClick={onSetDefault}
              />
            </Tooltip>
          ) : null}
          {onManageEnvironments && (
            <Tooltip title={t('commandEnvironmentManager.manage')}>
              <Button type="text" size="small" aria-haspopup="dialog" icon={<SquareTerminal size={14} aria-hidden="true" />}
                aria-label={`${t('commandEnvironmentManager.title')} ${name}`} disabled={busy}
                onClick={onManageEnvironments} />
            </Tooltip>
          )}
          <RelatedNotesButton target={noteTarget} disabled={busy} />
          <Tooltip title={t('app.edit')}>
            <Button
              type="text"
              size="small"
              icon={<Pencil size={14} />}
              aria-label={`${t('app.edit')} ${name}`}
              disabled={busy || editDisabled}
              onClick={onEdit}
            />
          </Tooltip>
          {onDelete ? (
            <Tooltip title={deleteDisabled ? deleteDisabledReason : t('app.delete')}>
              <span
                role={deleteDisabled ? 'note' : undefined}
                tabIndex={deleteDisabled ? 0 : undefined}
                aria-label={deleteDisabled ? deleteDisabledReason : undefined}
              >
                <Button
                  danger
                  type="text"
                  size="small"
                  icon={<Trash2 size={14} />}
                  aria-label={`${t('app.delete')} ${name}`}
                  disabled={busy || deleteDisabled}
                  onClick={onDelete}
                />
              </span>
            </Tooltip>
          ) : null}
        </span>
      </span>
    </div>
  )
}

function ProfileReachability({
  state,
}: {
  state?: HostReachability
}) {
  const { t } = useTranslation()
  const status = state?.status ?? 'unknown'
  const latency = status === 'online' ? state?.latency_ms : undefined
  const statusLabel = t(`hosts.access.reachability.${status}`)
  return (
    <span
      className={styles['row-reachability']}
      data-status={status}
    >
      <span className={styles['row-reachability-state']}>
        <i aria-hidden="true" />
        <span>{statusLabel}</span>
      </span>
      {latency !== undefined ? (
        <>
          {' '}
          <span className={styles['row-reachability-latency']}>
            {t('hosts.access.reachability.latencyValue', { latency })}
          </span>
        </>
      ) : null}
    </span>
  )
}

function ProfileEmpty({ label }: { label: string }) {
  return <div className={styles.empty}>{label}</div>
}
