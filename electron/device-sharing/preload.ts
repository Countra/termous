import { ipcRenderer } from 'electron'
import { deviceShareChannels as channels, type DeviceSharingBridge } from '#common/contracts'

export function createDeviceSharingBridge(): DeviceSharingBridge {
  return {
    view: generation => ipcRenderer.invoke(channels.view, generation),
    status: generation => ipcRenderer.invoke(channels.status, generation),
    refresh: generation => ipcRenderer.invoke(channels.refresh, generation),
    watchPeers: (generation, watchID, after) => ipcRenderer.invoke(channels.watchPeers, generation, watchID, after),
    stopPeerWatch: (generation, watchID) => ipcRenderer.invoke(channels.stopPeerWatch, generation, watchID),
    pick: (generation, kind) => ipcRenderer.invoke(channels.pick, generation, kind),
    release: (generation, id) => ipcRenderer.invoke(channels.release, generation, id),
    publish: (generation, input) => ipcRenderer.invoke(channels.publish, generation, input),
    visibility: (generation, id, audience) => ipcRenderer.invoke(channels.visibility, generation, id, audience),
    revoke: (generation, id) => ipcRenderer.invoke(channels.revoke, generation, id),
    inspect: (generation, item) => ipcRenderer.invoke(channels.inspect, generation, item),
    readText: (generation, item, offset) => ipcRenderer.invoke(channels.readText, generation, item, offset),
    editText: (generation, id, value) => ipcRenderer.invoke(channels.editText, generation, id, value),
    download: (generation, item, requestID, files) => ipcRenderer.invoke(channels.download, generation, item, requestID, files),
    taskAction: (generation, id, action) => ipcRenderer.invoke(channels.taskAction, generation, id, action),
    deleteTask: (generation, id) => ipcRenderer.invoke(channels.deleteTask, generation, id),
    revealTask: (generation, id, fileID) => ipcRenderer.invoke(channels.revealTask, generation, id, fileID),
  }
}
