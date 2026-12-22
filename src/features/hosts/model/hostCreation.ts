import { hostAssetInputsEqual, type HostAssetInput } from '#entities/host-asset'
import { createSSHAccessProfileDraft } from '#entities/ssh-access-profile'
import { createFileAccessProfileDraft } from '#features/manage-file-access'
import { createRemoteDesktopAccessProfileDraft, createVNCTargetAuthDraft } from '#features/manage-remote-desktop'
import { hostCreationTemporaryHostId, projectHostCreationSSH } from './hostCreationProjection.ts'
import type {
  HostCreationConnectionKind,
  HostCreationDesktop,
  HostCreationDraft,
  HostCreationFile,
  HostCreationSSH,
} from './hostCreationTypes.ts'

export type * from './hostCreationTypes.ts'
export { validateHostCreationDraft } from './hostCreationValidation.ts'
export {
  hostCreationTemporaryHostId,
  normalizeHostProvisionInput,
  projectHostCreationSSH,
} from './hostCreationProjection.ts'

export function createHostAssetDraft(): HostAssetInput {
  return { name: '', platform: 'linux', icon_id: '', group_id: '', tags: [], favorite: false, note: '' }
}

export function createHostCreationDraft(): HostCreationDraft {
  return { clientRequestId: crypto.randomUUID(), host: createHostAssetDraft(), ssh: [], files: [], remoteDesktops: [] }
}

export function hostCreationFileCount(state: HostCreationDraft) {
  return state.ssh.length + state.files.length
}

export function isHostCreationDirty(state: HostCreationDraft) {
  return hostCreationFileCount(state) > 0 || state.remoteDesktops.length > 0
    || !hostAssetInputsEqual(state.host, createHostAssetDraft())
}

export function addHostCreationSSH(state: HostCreationDraft) {
  const id = `draft:${crypto.randomUUID()}`
  const item: HostCreationSSH = {
    id,
    draft: createSSHAccessProfileDraft(),
    fileName: 'SFTP',
    isDefault: state.ssh.length === 0,
    fileIsDefault: hostCreationFileCount(state) === 0,
  }
  return { draft: { ...state, ssh: [...state.ssh, item] }, id }
}

export function addHostCreationFile(state: HostCreationDraft) {
  const id = `draft:${crypto.randomUUID()}`
  const item: HostCreationFile = {
    id,
    draft: createFileAccessProfileDraft(hostCreationTemporaryHostId, projectHostCreationSSH(state)),
    isDefault: hostCreationFileCount(state) === 0,
  }
  return { draft: { ...state, files: [...state.files, item] }, id }
}

export function addHostCreationRemoteDesktop(state: HostCreationDraft) {
  const id = `draft:${crypto.randomUUID()}`
  const item: HostCreationDesktop = {
    id,
    draft: createRemoteDesktopAccessProfileDraft(state.ssh.find((profile) => profile.isDefault)?.id),
    targetAuthDraft: createVNCTargetAuthDraft(),
    isDefault: state.remoteDesktops.length === 0,
  }
  return { draft: { ...state, remoteDesktops: [...state.remoteDesktops, item] }, id }
}

export function updateHostCreationSSH(
  state: HostCreationDraft,
  id: string,
  patch: Partial<Pick<HostCreationSSH, 'draft' | 'fileName'>>,
): HostCreationDraft {
  return { ...state, ssh: state.ssh.map((item) => item.id === id ? { ...item, ...patch } : item) }
}

export function updateHostCreationFile(state: HostCreationDraft, id: string, draft: HostCreationFile['draft']): HostCreationDraft {
  return { ...state, files: state.files.map((item) => item.id === id ? { ...item, draft } : item) }
}

export function updateHostCreationRemoteDesktop(
  state: HostCreationDraft,
  id: string,
  patch: Partial<Pick<HostCreationDesktop, 'draft' | 'targetAuthDraft'>>,
): HostCreationDraft {
  return {
    ...state,
    remoteDesktops: state.remoteDesktops.map((item) => item.id === id ? { ...item, ...patch } : item),
  }
}

export function removeHostCreationConnection(
  state: HostCreationDraft,
  kind: HostCreationConnectionKind,
  id: string,
): { draft: HostCreationDraft; blockedBy?: { kind: HostCreationConnectionKind; id: string }[] } {
  if (kind === 'remote_desktop') {
    const remaining = state.remoteDesktops.filter((item) => item.id !== id)
    return { draft: { ...state, remoteDesktops: ensureDefault(remaining) } }
  }
  if (kind === 'file') {
    if (!state.files.some((item) => item.id === id)) return { draft: state }
    return { draft: ensureFileDefault({ ...state, files: state.files.filter((item) => item.id !== id) }) }
  }
  const blockedBy = [
    ...state.ssh
      .filter((item) => item.id !== id && item.draft.jump_ssh_profile_id.trim() === id)
      .map((item) => ({ kind: 'ssh' as const, id: item.id })),
    ...state.files
      .filter((item) => item.draft.engine === 'sftp' && item.draft.ssh_profile_id.trim() === id)
      .map((item) => ({ kind: 'file' as const, id: item.id })),
    ...state.remoteDesktops
      .filter((item) => item.draft.route === 'ssh_tunnel' && item.draft.ssh_profile_id.trim() === id)
      .map((item) => ({ kind: 'remote_desktop' as const, id: item.id })),
  ]
  // 活跃路由存在依赖时保留整份草稿；删除操作不能悄悄修改其他连接的路线。
  if (blockedBy.length > 0) return { draft: state, blockedBy }
  const remaining = state.ssh.filter((item) => item.id !== id)
  return { draft: ensureFileDefault({ ...state, ssh: ensureDefault(remaining) }) }
}

function ensureFileDefault(state: HostCreationDraft) {
  if (state.ssh.some((item) => item.fileIsDefault) || state.files.some((item) => item.isDefault)) return state
  const first = state.ssh[0] ?? state.files[0]
  return first ? setHostCreationDefault(state, 'file', first.id) : state
}

export function setHostCreationDefault(
  state: HostCreationDraft,
  kind: HostCreationConnectionKind,
  id: string,
): HostCreationDraft {
  if (kind === 'remote_desktop') {
    if (!state.remoteDesktops.some((item) => item.id === id)) return state
    return { ...state, remoteDesktops: state.remoteDesktops.map((item) => ({ ...item, isDefault: item.id === id })) }
  }
  if (kind === 'file') {
    if (!state.ssh.some((item) => item.id === id) && !state.files.some((item) => item.id === id)) return state
    return {
      ...state,
      ssh: state.ssh.map((item) => ({ ...item, fileIsDefault: item.id === id })),
      files: state.files.map((item) => ({ ...item, isDefault: item.id === id })),
    }
  }
  if (!state.ssh.some((item) => item.id === id)) return state
  return { ...state, ssh: state.ssh.map((item) => ({ ...item, isDefault: item.id === id })) }
}

function ensureDefault<T extends { isDefault: boolean }>(items: T[]): T[] {
  if (items.length === 0 || items.some((item) => item.isDefault)) return items
  return items.map((item, index) => index === 0 ? { ...item, isDefault: true } : item)
}
