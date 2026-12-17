export interface RemoteDeviceIdentity {
  id: string
  name?: string
  platform?: string
}

export interface RemoteTransferActivity {
  tasks: number
  transferring: boolean
}

export interface RemoteConnectionStatusRow {
  connection_id?: string
  connection_generation?: string
  operation_id?: string
  device: RemoteDeviceIdentity
  direction: 'inbound' | 'outbound'
  phase: 'connecting' | 'connected' | 'recovering' | 'closing'
  viewing?: boolean
  controlling?: boolean
  desktop_access?: boolean
  file_transfer?: boolean
  transfer_activity?: RemoteTransferActivity
  can_focus?: boolean
}

export interface RemoteConnectionCloseReceipt {
  connection_id: string
  closed: boolean
  notification: 'pending' | 'sent' | 'unconfirmed'
}

export interface RemoteConnectionStatusSnapshot {
  instance_id: string
  generation: string
  revision: number
  available: boolean
  signaling: 'online' | 'offline'
  connections: RemoteConnectionStatusRow[]
  close_results: RemoteConnectionCloseReceipt[]
}

export interface RemoteConnectionStatusState {
  snapshot: RemoteConnectionStatusSnapshot | null
  stale: boolean
}

export interface RemoteConnectionSelection {
  generation: string
  instance_id: string
  connection_id?: string
  connection_generation?: string
  operation_id?: string
}

export interface RemoteAccessLocation {
  generation: string
  deviceId: string
  connectionId: string
  desktopAccess: boolean
}

export interface RemoteConnectionDesktopActivity {
  viewing: boolean
  controlling: boolean
}

export function remoteConnectionKey(row: RemoteConnectionStatusRow) {
  return row.operation_id ? `attempt:${row.operation_id}` : `connection:${row.connection_id}`
}
