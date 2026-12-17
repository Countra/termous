import { ipcRenderer } from 'electron'
import { remoteFileTransferChannel as channel, type RemoteFileTransferBridge } from '#common/contracts'

export const remoteFileTransferBridge: RemoteFileTransferBridge = {
  view: parent => ipcRenderer.invoke(channel, 'view', parent),
  destination: parent => ipcRenderer.invoke(channel, 'destination', parent),
  send: parent => ipcRenderer.invoke(channel, 'send', parent),
  action: (parent, id, action) => ipcRenderer.invoke(channel, 'action', parent, id, action),
  delete: (parent, id) => ipcRenderer.invoke(channel, 'delete', parent, id),
  reveal: (parent, id, file) => ipcRenderer.invoke(channel, 'reveal', parent, id, file),
  directory: generation => ipcRenderer.invoke(channel, 'directory', { generation }),
  changeDirectory: (generation, mode) => ipcRenderer.invoke(channel, mode, { generation }),
  openDirectory: generation => ipcRenderer.invoke(channel, 'open_directory', { generation }),
}
