import type { MenuProps } from 'antd'
import { ClipboardCopy, Copy, Download, Eye, HardDrive, ListRestart, Pencil, Scissors, Send, ShieldCheck, Trash2 } from 'lucide-react'
import type { TFunction } from 'i18next'
import { useContext, type ReactNode } from 'react'
import { DirectoryMountContext } from '#entities/mount'
import type { FileSession, RemoteFileEntry } from '#entities/file'
import {
  remoteFileActionDescriptors,
  type RemoteFileActionKey,
  type RemoteFileActionOptions,
} from '../model/remoteFileActions'

const icons: Record<RemoteFileActionKey, ReactNode> = {
  mountDirectory: <HardDrive size={14} />,
  openFile: <Eye size={14} />,
  download: <Download size={14} />,
  sendToHost: <Send size={14} />,
  copyToSystem: <ClipboardCopy size={14} />,
  copy: <Copy size={14} />,
  cut: <Scissors size={14} />,
  copyAbsolutePath: <ClipboardCopy size={14} />,
  permissions: <ShieldCheck size={14} />,
  rename: <Pencil size={14} />,
  advancedRename: <ListRestart size={14} />,
  delete: <Trash2 size={14} />,
}

const translationKeys: Record<RemoteFileActionKey, string> = {
  mountDirectory: 'mounts.mountDirectory',
  openFile: 'files.openFile',
  download: 'files.download',
  sendToHost: 'files.remoteCopy.action',
  copyToSystem: 'files.systemClipboard.copy',
  copy: 'files.copy',
  cut: 'files.cut',
  copyAbsolutePath: 'files.copyAbsolutePath',
  permissions: 'files.editPermissions',
  rename: 'files.rename',
  advancedRename: 'files.advancedRename.action',
  delete: 'app.delete',
}

export function buildRemoteFileActionMenu(
  entry: RemoteFileEntry,
  t: TFunction,
  options: RemoteFileActionOptions = {},
): MenuProps['items'] {
  return remoteFileActionDescriptors(entry, options).flatMap((action) => {
    const item: NonNullable<MenuProps['items']>[number] = {
      key: action.key,
      danger: action.danger,
      disabled: action.key === 'copyToSystem' && !!options.systemCopyUnavailable,
      icon: icons[action.key],
      label: action.key === 'copyToSystem'
        ? <span title={options.systemCopyUnavailable}>{t(translationKeys[action.key])}</span>
        : t(translationKeys[action.key]),
    }
    return action.dividerBefore
      ? [{ type: 'divider' as const }, item]
      : [item]
  })
}

export function useDirectoryMount(session: FileSession | undefined | null, path: string, enabled: boolean, t: TFunction) {
  const open = useContext(DirectoryMountContext)
  const profileId = session?.file_access_profile_id
  const request = enabled && profileId && open && session?.origin === 'app' && session.status === 'connected'
    ? (directory: string) => open({ sessionId: session.id, generation: session.connection_generation ?? 0, profileId, path: directory })
    : undefined
  const item = request && path ? {
    key: 'mountDirectory', icon: icons.mountDirectory, label: t(translationKeys.mountDirectory), onClick: () => request(path),
  } : undefined
  return {
    items: item ? [item] : [],
    available: (entry: RemoteFileEntry, selected: readonly string[]) => !!request && entry.kind === 'directory'
      && (!selected.includes(entry.path) || selected.length === 1),
    mount: (entry: RemoteFileEntry) => { if (entry.kind === 'directory') request?.(entry.path) },
  }
}
