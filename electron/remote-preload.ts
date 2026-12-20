import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { RemoteBootstrap, RemoteDisconnectPromptMessage, RemoteWindowBridge } from '#common/contracts'
import { appDebugModeArgument, remoteDisconnectChannels } from '#common/contracts'
import { createWorkflowFileBridge } from './workflow-exchange/preload'
import { remoteFileTransferBridge } from './remoteControl/directTransferPreload'
import { subscribeRemoteConnectionStatus } from './remoteControl/connectionStatusPreload'

const bridge: RemoteWindowBridge = {
  workflowFiles: createWorkflowFileBridge(true),
  remoteFileTransfer: remoteFileTransferBridge,
  connectionStatus: subscribeRemoteConnectionStatus,
  desktopReceiverPolicy: 'prefer_level_51',
  debugMode: process.argv.includes(appDebugModeArgument),
  disconnectPrompt: {
    setWorkflowDirty: dirty => ipcRenderer.send(remoteDisconnectChannels.workflowDirty, dirty),
    subscribe: callback => {
      const listener = (_event: IpcRendererEvent, value: RemoteDisconnectPromptMessage) => callback(value)
      ipcRenderer.on(remoteDisconnectChannels.prompt, listener)
      return () => ipcRenderer.removeListener(remoteDisconnectChannels.prompt, listener)
    },
    reply: (id, reply) => ipcRenderer.send(remoteDisconnectChannels.reply, id, reply),
  },
  desktopQualityDefaults: id => ipcRenderer.invoke('remote:desktop-quality-defaults', id),
  desktopICE: id => ipcRenderer.invoke('remote:desktop-ice', id),
  desktopDiagnostic: (id, value) => ipcRenderer.send('remote:desktop-diagnostic', id, value),
  reportDesktopActivity: (id, generation, value) => ipcRenderer.send('remote:desktop-activity', id, generation, value),
  onConnectionEnded: receive => {
    const listener = (_event: IpcRendererEvent, id: string) => receive(id)
    ipcRenderer.on('remote:connection-ended', listener)
    return () => ipcRenderer.removeListener('remote:connection-ended', listener)
  },
  onDesktopAudioAvailable: callback => {
    let active = true, observed = false
    const listener = (_event: IpcRendererEvent, available: boolean) => {
      observed = true
      if (active) callback(available)
    }
    ipcRenderer.on('remote:desktop-audio-available', listener)
    void ipcRenderer.invoke('remote:desktop-audio-available').then(available => {
      if (active && !observed) callback(available === true)
    }).catch(() => { if (active && !observed) callback(false) })
    return () => { active = false; ipcRenderer.removeListener('remote:desktop-audio-available', listener) }
  },
  windowControls: {
    minimize: () => ipcRenderer.invoke('remote:window-minimize'),
    toggleMaximize: () => ipcRenderer.invoke('remote:window-toggle-maximize'),
    isMaximized: () => ipcRenderer.invoke('remote:window-is-maximized'),
    onMaximizeState: callback => {
      const listener = (_event: IpcRendererEvent, maximized: boolean) => callback(maximized)
      ipcRenderer.on('remote:maximize-state', listener)
      return () => ipcRenderer.removeListener('remote:maximize-state', listener)
    },
  },
  agentUpload: (data, mime, id) => ipcRenderer.invoke('remote:agent-upload', data, mime, id),
  agentDownload: (content, id) => ipcRenderer.invoke('remote:agent-download', content, id),
  bootstrap: () => ipcRenderer.invoke('remote:bootstrap'),
  connection: () => ipcRenderer.invoke('remote:connection'),
  reconnect: resume => ipcRenderer.invoke('remote:reconnect', resume),
  request: (request, id) => ipcRenderer.invoke('remote:request', request, id),
  selectTransfer: (input, id) => ipcRenderer.invoke('remote:select-transfer', input, id),
  localTransfers: id => ipcRenderer.invoke('remote:local-transfers', id),
  localTransferAction: (id, action, connection) => ipcRenderer.invoke('remote:local-transfer-action', id, action, connection),
  send: (data, id) => ipcRenderer.invoke('remote:send', data, id),
  consume: (sequence, id) => ipcRenderer.send('remote:consume', sequence, id),
  disconnect: () => ipcRenderer.invoke('remote:disconnect'),
  close: () => ipcRenderer.invoke('remote:close'),
  subscribe: (callback, closed, connectionId) => {
    let active = true
    const frame = (_event: IpcRendererEvent, id: string, sequence: number, data: Uint8Array) => { if (active && id === connectionId) callback(sequence, data) }
    const stopped = (_event?: IpcRendererEvent, id = connectionId) => { if (active && id === connectionId) closed() }
    ipcRenderer.on('remote:frame', frame)
    ipcRenderer.on('remote:stream-closed', stopped)
    void ipcRenderer.invoke('remote:subscribe', connectionId).then(result => { if (!result.ok) stopped() }).catch(() => stopped())
    return () => { active = false; ipcRenderer.removeListener('remote:frame', frame); ipcRenderer.removeListener('remote:stream-closed', stopped) }
  },
  onAppearance: callback => {
    const listener = (_event: IpcRendererEvent, value: RemoteBootstrap) => callback(value)
    ipcRenderer.on('remote:appearance', listener)
    return () => ipcRenderer.removeListener('remote:appearance', listener)
  },
}

contextBridge.exposeInMainWorld('termousRemote', bridge)
