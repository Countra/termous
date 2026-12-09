import type { RemoteResult } from './remote-result'

export const deviceShareChannels = {
  view: 'device-sharing:view',
  status: 'device-sharing:status',
  refresh: 'device-sharing:refresh',
  watchPeers: 'device-sharing:watch-peers',
  stopPeerWatch: 'device-sharing:stop-peer-watch',
  watchCatalog: 'device-sharing:watch-catalog',
  stopCatalogWatch: 'device-sharing:stop-catalog-watch',
  stopDetailRead: 'device-sharing:stop-detail-read',
  pick: 'device-sharing:pick',
  release: 'device-sharing:release',
  publish: 'device-sharing:publish',
  visibility: 'device-sharing:visibility',
  revoke: 'device-sharing:revoke',
  inspect: 'device-sharing:inspect',
  readText: 'device-sharing:read-text',
  editText: 'device-sharing:edit-text',
  download: 'device-sharing:download',
  taskAction: 'device-sharing:task-action',
  deleteTask: 'device-sharing:delete-task',
  revealTask: 'device-sharing:reveal-task',
  revealCompletion: 'device-sharing:reveal-completion',
} as const

export const deviceShareTextBytes = 4 * 1024 * 1024

export interface DeviceShareAudience {
  all: boolean
  device_ids: string[] | null
}

export interface DeviceSharePeer {
  id: string
  name: string
  platform?: string
  online: string
  capable: boolean
  path?: string
}

export interface DeviceSharePeerRoster {
  cursor: string
  peers: DeviceSharePeer[]
}

export interface DeviceShareCatalog {
  peers: DeviceSharePeer[]
  received: DeviceShareItem[]
  sources: { source_id: string; state: 'current' | 'syncing' | 'retrying' | 'offline'; error_code?: string }[]
}

export interface DeviceShareCatalogWatch {
  cursor: string
  catalog?: DeviceShareCatalog
}

export interface DeviceShareRates {
  upload_bytes_per_second: number
  download_bytes_per_second: number
}

export interface DeviceShareConnection extends DeviceShareRates {
  device_id: string
  device_name?: string
  platform?: string
  state: 'connecting' | 'connected' | 'reconnecting'
  path?: 'direct' | 'relay' | 'mixed'
}

export interface DeviceShareConnectionStatus extends DeviceShareRates {
  signaling_online: boolean
  // 每个对端设备一条，同设备的链路速率已汇总。
  connections: DeviceShareConnection[]
}

export interface DeviceShareRef {
  source_id: string
  share_id: string
  version?: string
}

export interface DeviceShareItem {
  id: string
  source_id: string
  version: string
  kind: 'text' | 'file'
  title: string
  size: string
  count: number
  created_at: string
  expires_at: string
  audience?: DeviceShareAudience
  state: string
  error_code?: string
  preparation?: { phase: 'queued' | 'checking' | 'waiting_resources'; prepared_bytes: string; total_bytes?: string }
}

export interface DeviceShareTask {
  id: string
  source_id: string
  share_id: string
  state: string
  phase?: 'checkpointing' | 'verifying' | 'saving'
  name: string
  bytes: string
  total_bytes: string
  speed_bps?: number
  receive_speed_bps?: number
  remaining_seconds?: number
  path?: string
  transport_policy?: string
  error_code?: string
  created_at?: string
  finished_at?: string
  saved_files?: { id: string; name: string }[]
}

export interface DeviceShareView {
  available: boolean
  catalog_watch?: boolean
  error_code?: string
  peers: DeviceSharePeer[]
  published: DeviceShareItem[]
  received: DeviceShareItem[]
  tasks: DeviceShareTask[]
}

export interface DeviceShareFile {
  id: string
  name: string
  size: string
  version: string
}

export interface DeviceShareSelection {
  id: string
  files: { name: string; size: number }[]
  text?: DeviceShareText
}

export interface DeviceShareText {
  text: string
  version?: string
  truncated: boolean
  total_bytes: string
  next_offset?: string
}

export interface DeviceShareTextEdit {
  request_id: string
  expected_version: string
  text: string
  audience?: DeviceShareAudience
}

export type DeviceShareFileKind = 'files' | 'text_file'
export type DeviceShareTaskAction = 'pause' | 'resume' | 'cancel' | 'reconcile'

export type DeviceSharePublish = {
  request_id: string
  audience: DeviceShareAudience
  ttl_hours: 1 | 24 | 168
} & ({ kind: 'text'; text: string } | { kind: DeviceShareFileKind; selection_id: string })

export interface DeviceSharingBridge {
  view(generation: string): Promise<RemoteResult<DeviceShareView>>
  status(generation: string): Promise<RemoteResult<DeviceShareConnectionStatus>>
  refresh(generation: string): Promise<RemoteResult<DeviceShareView>>
  watchPeers(generation: string, watchID: string, after?: string): Promise<RemoteResult<DeviceSharePeerRoster>>
  stopPeerWatch(generation: string, watchID: string): Promise<RemoteResult<void>>
  watchCatalog?(generation: string, watchID: string, after?: string): Promise<RemoteResult<DeviceShareCatalogWatch>>
  stopCatalogWatch?(generation: string, watchID: string): Promise<RemoteResult<void>>
  stopDetailRead?(generation: string, requestID: string): Promise<RemoteResult<void>>
  pick(generation: string, kind: DeviceShareFileKind): Promise<RemoteResult<DeviceShareSelection | null>>
  release(generation: string, selectionID: string): Promise<RemoteResult<void>>
  publish(generation: string, input: DeviceSharePublish): Promise<RemoteResult<DeviceShareItem>>
  visibility(generation: string, id: string, audience: DeviceShareAudience): Promise<RemoteResult<DeviceShareItem>>
  revoke(generation: string, id: string): Promise<RemoteResult<{ revoked: boolean }>>
  inspect(generation: string, item: DeviceShareRef, requestID?: string): Promise<RemoteResult<{ files: DeviceShareFile[] }>>
  readText(generation: string, item: DeviceShareRef, offset?: string, requestID?: string): Promise<RemoteResult<DeviceShareText>>
  editText(generation: string, id: string, value: DeviceShareTextEdit): Promise<RemoteResult<DeviceShareItem>>
  download(generation: string, item: DeviceShareRef, requestID: string, files?: string[]): Promise<RemoteResult<DeviceShareTask | null>>
  taskAction(generation: string, id: string, action: DeviceShareTaskAction): Promise<RemoteResult<DeviceShareTask>>
  deleteTask(generation: string, id: string): Promise<RemoteResult<{ deleted: boolean }>>
  revealTask(generation: string, id: string, fileID?: string): Promise<RemoteResult<{ selected: boolean }>>
  revealCompletion?(generation: string, target: import('./notification.ts').TransferCompletionTarget): Promise<RemoteResult<{ selected: boolean }>>
}
