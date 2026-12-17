import type {
  FileAccessProfile,
  FileAccessProfileCreateInput,
  FileAccessProfilePatchInput,
  FileAccessProfileReferences,
} from '#entities/file-access-profile'
import type { HostAccessCatalog, HostAsset, HostAssetInput, HostProvisionInput } from '#entities/host-asset'
import type { HostReachability } from '#entities/host'
import type {
  RemoteDesktopAccessProfile,
  RemoteDesktopAccessProfileInput,
} from '#entities/remote-desktop'
import type {
  ProvisionedSSHAccessProfile,
  SSHAccessProfile,
  SSHAccessProfileInput,
  SSHAccessProfileReferences,
} from '#entities/ssh-access-profile'

export interface HostProvisionGateway {
  provisionHost: (input: HostProvisionInput) => Promise<HostAccessCatalog>
}

export interface HostAccessManagementGateway {
  loadCatalog: (hostId: string) => Promise<HostAccessCatalog>
  listSSHProfiles: () => Promise<SSHAccessProfile[]>
  updateHostAsset: (
    id: string,
    expectedUpdatedAt: string,
    input: HostAssetInput,
  ) => Promise<HostAsset>
  createSSHProfile: (
    hostId: string,
    input: SSHAccessProfileInput,
  ) => Promise<ProvisionedSSHAccessProfile>
  updateSSHProfile: (
    id: string,
    expectedUpdatedAt: string,
    input: SSHAccessProfileInput,
  ) => Promise<SSHAccessProfile>
  deleteSSHProfile: (id: string, expectedUpdatedAt: string) => Promise<void>
  setDefaultSSHProfile: (
    id: string,
    expectedUpdatedAt: string,
  ) => Promise<SSHAccessProfile>
  inspectSSHProfileReferences: (id: string) => Promise<SSHAccessProfileReferences>
  createFileProfile: (input: FileAccessProfileCreateInput) => Promise<FileAccessProfile>
  updateFileProfile: (
    id: string,
    expectedUpdatedAt: string,
    input: FileAccessProfilePatchInput,
  ) => Promise<FileAccessProfile>
  inspectFileProfileReferences: (id: string) => Promise<FileAccessProfileReferences>
  deleteFileProfile: (id: string, expectedUpdatedAt: string) => Promise<void>
  setDefaultFileProfile: (
    id: string,
    expectedUpdatedAt: string,
  ) => Promise<FileAccessProfile>
  createRemoteDesktopProfile: (
    input: RemoteDesktopAccessProfileInput,
  ) => Promise<RemoteDesktopAccessProfile>
  updateRemoteDesktopProfile: (
    id: string,
    expectedUpdatedAt: string,
    input: RemoteDesktopAccessProfileInput,
  ) => Promise<RemoteDesktopAccessProfile>
  deleteRemoteDesktopProfile: (id: string, expectedUpdatedAt: string) => Promise<void>
  saveRemoteDesktopTargetAuth: (
    id: string,
    expectedUpdatedAt: string,
    password: string,
  ) => Promise<RemoteDesktopAccessProfile>
  deleteRemoteDesktopTargetAuth: (
    id: string,
    expectedUpdatedAt: string,
  ) => Promise<RemoteDesktopAccessProfile>
  setDefaultRemoteDesktopProfile: (
    id: string,
    expectedUpdatedAt: string,
  ) => Promise<RemoteDesktopAccessProfile>
}

export interface SSHProfileReachabilityGateway {
  loadSSHProfileReachability: () => Promise<HostReachability[]>
  refreshSSHProfileReachability: (
    sshProfileIds?: string[],
    force?: boolean,
  ) => Promise<HostReachability[]>
  sshProfileReachabilityEventsUrl: () => string
}

export type HostAccessWorkspaceGateway = HostAccessManagementGateway & SSHProfileReachabilityGateway

export type HostAccessProfileKind = 'ssh' | 'file' | 'remote_desktop'

export type HostAccessProfileEditorIntent =
  | { kind: 'ssh'; mode: 'create'; endpoint?: { address: string; port: number } }
  | { kind: 'ssh'; mode: 'edit'; profileId: string }
  | { kind: 'file'; mode: 'create' }
  | { kind: 'file'; mode: 'edit'; profileId: string }
  | { kind: 'remote_desktop'; mode: 'create'; protocol?: 'rdp' | 'vnc'; endpoint?: { address: string; port: number; username?: string; domain?: string } }
  | { kind: 'remote_desktop'; mode: 'edit'; profileId: string }
