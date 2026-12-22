import { ipcRenderer, webUtils } from 'electron'
import { remoteFileTransferChannel as channel, type RemoteFileTransferBridge } from '#common/contracts'

// 仅允许当前弹窗在同一次系统事件中消费文件，页面不能指定本地路径。
let selection: { scope: string; source: string; paths: string[]; event: Event } | undefined

export function directTransferPanel(target: EventTarget | null) {
  return target instanceof Element ? target.closest('[role="dialog"]')?.querySelector<HTMLElement>('[data-termous-direct-transfer]') : null
}

function capture(event: DragEvent | ClipboardEvent) {
  selection = undefined
  if (!event.isTrusted || !(event.target instanceof Element)) return
  const scope = directTransferPanel(event.target)?.dataset.termousDirectTransfer
  if (!scope || event.target.closest('textarea, input:not([type="radio"]), [contenteditable="true"]')) return
  const files = ('dataTransfer' in event ? event.dataTransfer : event.clipboardData)?.files
  if (!files?.length || files.length > 128) return
  const paths = Array.from(files, file => webUtils.getPathForFile(file))
  if (paths.some(path => !path)) return
  const current = { scope, source: event.type === 'drop' ? 'drop' : 'clipboard', paths: [...new Set(paths)], event }
  selection = current
  setTimeout(() => { if (selection === current) selection = undefined }, 0)
}

window.addEventListener('drop', capture, true)
window.addEventListener('paste', capture, true)

export const remoteFileTransferBridge: RemoteFileTransferBridge = {
  view: parent => ipcRenderer.invoke(channel, 'view', parent),
  destination: parent => ipcRenderer.invoke(channel, 'destination', parent),
  send: (parent, source) => {
    if (source === undefined) return ipcRenderer.invoke(channel, 'send', parent)
    const current = selection
    selection = undefined
    if (!current || current.event.eventPhase === Event.NONE || current.source !== source ||
      current.scope !== JSON.stringify([parent.generation, parent.connection_id, parent.connection_generation])) {
      return Promise.resolve({ ok: false, code: 'share_file_selection_invalid' })
    }
    return ipcRenderer.invoke(channel, 'send', parent, source, current.paths)
  },
  action: (parent, id, action) => ipcRenderer.invoke(channel, 'action', parent, id, action),
  delete: (parent, id) => ipcRenderer.invoke(channel, 'delete', parent, id),
  reveal: (parent, id, file) => ipcRenderer.invoke(channel, 'reveal', parent, id, file),
  directory: generation => ipcRenderer.invoke(channel, 'directory', { generation }),
  changeDirectory: (generation, mode) => ipcRenderer.invoke(channel, mode, { generation }),
  openDirectory: generation => ipcRenderer.invoke(channel, 'open_directory', { generation }),
}
