import { ipcRenderer } from 'electron'
import { remoteWorkflowExchangeChannels, workflowExchangeChannels, type WorkflowFileBridge, type WorkflowFileProgress } from '#common/contracts'

export function createWorkflowFileBridge(remote = false): WorkflowFileBridge {
  const channels = remote ? remoteWorkflowExchangeChannels : workflowExchangeChannels
  return {
    run: (request, connectionId) => ipcRenderer.invoke(channels.run, request, remote ? connectionId : undefined),
    openDirectory: request => ipcRenderer.invoke(channels.openDirectory, request),
    cancel: id => ipcRenderer.invoke(channels.cancel, id),
    onProgress: listener => {
      const receive = (_event: Electron.IpcRendererEvent, value: WorkflowFileProgress) => listener(value)
      ipcRenderer.on(channels.progress, receive)
      return () => ipcRenderer.removeListener(channels.progress, receive)
    },
  }
}
