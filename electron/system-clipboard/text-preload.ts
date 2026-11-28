import { ipcRenderer } from 'electron'
import { textClipboardChannels as channels, type TermousBridge } from '#common/contracts'

export function createTextClipboardBridge(): NonNullable<TermousBridge['clipboard']> {
  return {
    readText: () => ipcRenderer.invoke(channels.read),
    writeText: text => ipcRenderer.invoke(channels.write, text),
  }
}
