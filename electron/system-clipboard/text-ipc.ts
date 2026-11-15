import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { textClipboardChannels as channels } from '#common/contracts'

export interface TextClipboard {
  readText(): Promise<string>
  writeText(text: string): Promise<void>
}

export function registerTextClipboardIPC(options: {
  ipcMain: Pick<IpcMain, 'handle' | 'removeHandler'>
  clipboard: TextClipboard
  trusted(event: IpcMainInvokeEvent): boolean
}) {
  const requireSender = (event: IpcMainInvokeEvent) => {
    if (!options.trusted(event) || event.sender.isDestroyed()) throw new Error('TEXT_CLIPBOARD_SENDER_INVALID')
  }
  options.ipcMain.handle(channels.read, async event => {
    requireSender(event)
    return await options.clipboard.readText()
  })
  options.ipcMain.handle(channels.write, async (event, text: unknown) => {
    requireSender(event)
    if (typeof text !== 'string') throw new Error('TEXT_CLIPBOARD_TEXT_INVALID')
    await options.clipboard.writeText(text)
    return true
  })
  return () => {
    options.ipcMain.removeHandler(channels.read)
    options.ipcMain.removeHandler(channels.write)
  }
}
