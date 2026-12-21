import type { DeviceShareTask, DeviceShareTaskAction } from './device-sharing'
import type { RemoteResult } from './remote-result'

export const remoteFileTransferCapability = 'remote-file-transfer-v1'
export const remoteFileTransferChannel = 'remote-file-transfer:request'

export interface RemoteTransferParent {
  generation: string
  connection_id: string
  connection_generation: string
}

export interface RemoteTransferTask extends Omit<DeviceShareTask, 'phase'> {
  phase?: DeviceShareTask['phase'] | 'preparing'
  direction: 'send' | 'receive'
  peer_id: string
  connection_id: string
}

export interface RemoteTransferSnapshot {
  available: boolean
  tasks: RemoteTransferTask[]
}

export interface RemoteTransferDirectory {
  path: string
  default: boolean
}

export interface RemoteTransferDestination {
  path?: string
  name?: string
}

export interface RemoteFileTransferBridge {
  view(parent: RemoteTransferParent): Promise<RemoteResult<RemoteTransferSnapshot>>
  destination(parent: RemoteTransferParent): Promise<RemoteResult<RemoteTransferDestination>>
  send(parent: RemoteTransferParent, source?: 'drop' | 'clipboard'): Promise<RemoteResult<RemoteTransferTask | null>>
  action(parent: RemoteTransferParent, id: string, action: DeviceShareTaskAction): Promise<RemoteResult<RemoteTransferTask>>
  delete(parent: RemoteTransferParent, id: string): Promise<RemoteResult<{ deleted: boolean }>>
  reveal(parent: RemoteTransferParent, id: string, file?: string): Promise<RemoteResult<{ selected: boolean }>>
  directory(generation: string): Promise<RemoteResult<RemoteTransferDirectory>>
  changeDirectory(generation: string, mode: 'choose' | 'default'): Promise<RemoteResult<RemoteTransferDirectory | null>>
  openDirectory(generation: string): Promise<RemoteResult<{ selected: boolean }>>
}
