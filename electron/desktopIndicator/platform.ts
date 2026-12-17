import { app, type BrowserWindow } from 'electron'
import type { DesktopIndicatorState } from '#common/contracts'

const indicatorWindowLevel = 'screen-saver'

export function indicatorSupported() {
  return process.platform !== 'linux' || (process.env.XDG_SESSION_TYPE !== 'wayland' && !process.env.WAYLAND_DISPLAY && app.commandLine.getSwitchValue('ozone-platform') !== 'wayland')
}
export function configureIndicatorWindow(window: BrowserWindow, role: DesktopIndicatorState['role'], warn: (code: string) => void) {
  if (role === 'badge' || role === 'bar') window.setAlwaysOnTop(true, indicatorWindowLevel)
  if (role !== 'bar') window.setIgnoreMouseEvents(true, role === 'badge' ? { forward: true } : undefined)
  if (process.platform === 'darwin') window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try { window.setContentProtection(true) }
    catch { warn('desktop_indicator_content_protection_unavailable') }
  }
}

export function raiseWindowsIndicator(window: BrowserWindow) {
  if (!window.isAlwaysOnTop()) {
    window.setAlwaysOnTop(true, indicatorWindowLevel)
    // 置顶状态通知可能同步触发隐藏或销毁。moveTop 会显示窗口，调用前重新确认。
    if (window.isDestroyed() || !window.isVisible()) return
  }
  // 同为置顶的窗口仍有先后顺序。Windows 上 moveTop 提升顺序但不激活窗口。
  window.moveTop()
}
