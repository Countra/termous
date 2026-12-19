import type { IpcMain, IpcMainInvokeEvent, Shell } from 'electron'
import { desktopPermissionChannels, type DesktopPermissionAction, type DesktopPermissionResult } from '#common/contracts'
import { permissionFailure } from './channel.ts'

interface PermissionIPC {
  ipc: Pick<IpcMain, 'handle'>
  shell: Pick<Shell, 'openExternal' | 'openPath'>
  trusted(event: IpcMainInvokeEvent): boolean
  focused(): boolean
  inspect(action: DesktopPermissionAction, input: boolean): Promise<DesktopPermissionResult>
}

export function registerDesktopPermissions({ ipc, shell, trusted, focused, inspect }: PermissionIPC) {
  const current = (event: IpcMainInvokeEvent) => !event.sender.isDestroyed() && trusted(event)
  ipc.handle(desktopPermissionChannels.inspect, async (event, action: unknown, input: unknown) => {
    if (!current(event) || typeof input !== 'boolean'
      || (action !== 'check' && action !== 'recheck' && action !== 'request_screen' && action !== 'request_input')
      || (action !== 'check' && (!input || !focused()))) return permissionFailure('invalid')
    const value = await inspect(action, input)
    return current(event) ? value : permissionFailure('unavailable')
  })
  ipc.handle(desktopPermissionChannels.openSettings, async (event, kind: unknown) => {
    if (!current(event) || !focused() || (kind !== 'screen' && kind !== 'input')) return false
    const panel = kind === 'screen' ? 'Privacy_ScreenCapture' : 'Privacy_Accessibility'
    try {
      await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?' + panel)
      return true
    } catch {
      if (!current(event) || !focused()) return false
      return shell.openPath('/System/Applications/System Settings.app').then(error => !error, () => false)
    }
  })
}
