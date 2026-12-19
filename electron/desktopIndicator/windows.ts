import { BrowserWindow, screen, type IpcMainInvokeEvent } from 'electron'
import { pathToFileURL } from 'node:url'
import type { DesktopControlPoint, DesktopIndicatorState, DesktopWindowIndicator } from '#common/contracts'
import { badgeSize, barSize, cursorHotspot, cursorSize, indicatorBounds, popupCursor, sameBounds, windowPointerInOverlay } from './geometry.ts'
import { configureIndicatorWindow, raiseWindowsIndicator } from './platform.ts'

type Role = DesktopIndicatorState['role']
interface Entry {
  window: BrowserWindow
  url: string
  role: Role
  ready: boolean
  published?: string
  requestedBounds?: Electron.Rectangle
  boundsChanged?: boolean
  anchor?: string
  restackAt?: number
  stackingFailed?: boolean
}
const windowsStackingIntervalMs = 500
const windowStackingIntervalMs = 125
const desktopRoles = ['badge', 'bar'] as const
interface Options {
  preload: string; renderer: string; devURL?: string
  state(role: Role): DesktopIndicatorState
  windowIndicator(): DesktopWindowIndicator | undefined
  exitCommitted(): boolean
  warn(code: string): void
}

function applyBounds(entry: Entry, bounds: Electron.Rectangle) {
  if (entry.requestedBounds && sameBounds(entry.requestedBounds, bounds)) {
    if (!entry.boundsChanged) return false
    entry.boundsChanged = false
    // 仅对系统读回值容忍缩放取整，不吞掉鼠标自身移动的 1 DIP。
    if (sameBounds(entry.window.getBounds(), bounds, 1)) return false
  }
  entry.window.setBounds(bounds, false)
  entry.requestedBounds = bounds
  return true
}

export class DesktopIndicatorWindows {
  private entries: Entry[] = []
  private timer?: ReturnType<typeof setInterval>
  private retry?: ReturnType<typeof setTimeout>
  private windowRetry?: ReturnType<typeof setTimeout>
  private cursorRetry?: ReturnType<typeof setTimeout>
  private active = false
  private closed = false
  private nextStackingRefresh = 0
  private stackingFailed = false
  private badgeOnLeft = false
  private windowPointer?: DesktopControlPoint
  private windowReference?: string
  private targetDisplay?: number
  constructor(private readonly options: Options) {
    screen.on('display-added', this.displayChanged)
    screen.on('display-removed', this.displayChanged)
    screen.on('display-metrics-changed', this.displayChanged)
  }
  state(role: Role): DesktopIndicatorState {
    const state = this.options.state(role)
    if (role === 'badge') return { ...state, badgeOnLeft: this.badgeOnLeft }
    if (role === 'cursor') return { ...state, windowPointer: { x: cursorHotspot, y: cursorHotspot } }
    return role === 'window' ? { ...state, windowPointer: this.windowPointer } : state
  }
  update() {
    if (this.closed) return
    if (this.options.exitCommitted()) { this.close(); return }
    const control = this.options.state('bar').control
    const view = this.options.windowIndicator()
    this.active = Boolean(control || view)
    if (!this.active) {
      clearInterval(this.timer)
      this.timer = undefined
      this.stackingFailed = false
      this.windowReference = undefined
      this.targetDisplay = undefined
      this.windowPointer = undefined
      for (const e of this.entries) if (!e.window.isDestroyed()) e.window.hide()
      return
    }
    try {
      if (!this.retry) {
        if (control?.target.kind === 'host_desktop' && control.target.host.kind === 'screen') this.ensure('badge')
        if (control) this.ensure('bar')
        if (view && !this.windowRetry) this.ensure('window')
        if (popupCursor(view) && !this.cursorRetry) this.ensure('cursor')
      }
      this.position()
      // 只有活动期间校正层级。整屏保留原有鼠标跟踪，窗口使用 Core 的最新几何。
      if (this.active && this.entries.length) this.timer ??= setInterval(this.position, 34)
    } catch { this.failed() }
  }
  private ensure(role: Role) {
    if (this.entries.some(entry => entry.role === role)) return
    const size = role === 'badge' ? badgeSize : role === 'bar' ? barSize : role === 'cursor' ? cursorSize : { width: 1, height: 1 }
    const window = new BrowserWindow({ ...size, show: false, frame: false, transparent: true,
      resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
      focusable: role === 'bar', hasShadow: false, backgroundColor: '#00000000', title: 'Termous',
      ...(process.platform === 'darwin' ? { type: 'panel' as const } : {}),
      webPreferences: { preload: this.options.preload, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, backgroundThrottling: false },
    })
    const url = this.options.devURL ? new URL(this.options.devURL) : pathToFileURL(this.options.renderer)
    url.searchParams.set('surface', 'desktop-indicator')
    const entry: Entry = { window, url: url.toString(), role, ready: false }
    this.entries.push(entry)
    const failed = () => { if (this.entries.includes(entry)) this.failed(entry) }
    configureIndicatorWindow(window, role, this.options.warn)
    window.on('hide', () => { entry.requestedBounds = undefined })
    if (role === 'badge' || role === 'bar') {
      // 系统可能单独重排浮层。合并窗口事件，在下一轮定位时复核，避免静止时持续读取。
      const changed = () => { entry.boundsChanged = true }
      window.on('move', changed)
      window.on('resize', changed)
    }
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', event => event.preventDefault())
    window.webContents.on('will-redirect', event => event.preventDefault())
    window.webContents.on('will-attach-webview', event => event.preventDefault())
    window.on('close', event => {
      // 退出已获协调器确认时不阻止关窗，也不把正常退出当成崩溃重建。
      if (this.options.exitCommitted()) { this.close(); return }
      event.preventDefault()
      failed()
    })
    // destroy() 不触发 close；强制销毁也必须清除窗口引用，退出时不得重建。
    window.once('closed', failed)
    window.webContents.on('render-process-gone', failed)
    window.once('ready-to-show', () => { if (this.entries.includes(entry)) { entry.ready = true; this.update() } })
    void window.loadURL(entry.url).catch(failed)
  }
  own(event: IpcMainInvokeEvent): Role {
    const entry = this.entries.find(e => !e.window.isDestroyed() && e.window.webContents === event.sender
      && event.senderFrame === event.sender.mainFrame && event.senderFrame?.url === e.url)
    if (!entry) throw new Error('desktop_indicator_sender_denied')
    return entry.role
  }
  private publish(entry: Entry) {
    if (!entry.ready || entry.window.webContents.isDestroyed()) return
    const state = this.state(entry.role)
    const key = JSON.stringify({ ...state, revision: 0 })
    if (entry.published === key) return
    entry.published = key
    entry.window.webContents.send('desktop-indicator:state', state)
  }
  private position = () => {
    if (!this.active || this.closed || !this.entries.length) return
    if (this.options.exitCommitted()) { this.close(); return }
    try {
      const control = this.options.state('bar').control
      const scoped = control?.target.kind === 'host_desktop' && control.target.host.kind === 'window'
      const view = this.options.windowIndicator()
      const windowBounds = view && this.visibleWindowBounds(view)
      this.windowPointer = view && windowBounds ? windowPointerInOverlay(view, windowBounds) : undefined
      const reference = scoped ? control.reference : undefined
      if (this.windowReference !== reference) this.targetDisplay = undefined
      this.windowReference = reference
      if (scoped && view && view.control.reference === reference && windowBounds) {
        this.targetDisplay = screen.getDisplayMatching(windowBounds).id
      }
      const bounds = control ? this.desktopBounds(scoped) : undefined
      // 换边时让短标签也贴近鼠标，不需要逐帧传递鼠标坐标或测量文字。
      this.badgeOnLeft = bounds?.badgeOnLeft ?? false
      let stackingChanged = false
      for (const e of this.entries) {
        if (e.window.isDestroyed()) continue
        if (e.role === 'window') {
          this.positionWindow(e, view, windowBounds)
          continue
        }
        if (e.role === 'cursor') {
          // 主窗内的移动只重绘已有浮层，避免每个坐标都在目标上方平移一个原生窗口。
          const cursor = popupCursor(view)
          this.positionWindow(e, cursor, cursor && this.cursorBounds(cursor))
          continue
        }
        if (!bounds || (scoped && e.role === 'badge')) {
          e.window.hide()
          continue
        }
        if (applyBounds(e, bounds[e.role])) stackingChanged ||= e.role === 'bar'
        this.publish(e)
        if (e.ready && !e.window.isVisible()) {
          e.window.showInactive()
          stackingChanged = true
        }
      }
      this.refreshStacking(stackingChanged)
    } catch { this.failed() }
  }
  private displayChanged = () => {
    for (const entry of this.entries) entry.requestedBounds = undefined
    this.position()
  }
  private visibleWindowBounds(view: DesktopWindowIndicator) {
    const bounds = screen.screenToDipRect(null, view.bounds)
    const display = screen.getDisplayMatching(bounds).bounds
    if (bounds.x < display.x + display.width && bounds.x + bounds.width > display.x &&
      bounds.y < display.y + display.height && bounds.y + bounds.height > display.y) return bounds
    return undefined
  }
  private cursorBounds(cursor: DesktopControlPoint): Electron.Rectangle | undefined {
    const point = screen.screenToDipPoint(cursor)
    const { bounds } = screen.getDisplayNearestPoint(point)
    if (point.x < bounds.x || point.x >= bounds.x + bounds.width || point.y < bounds.y || point.y >= bounds.y + bounds.height) return
    return { x: point.x - cursorHotspot, y: point.y - cursorHotspot, ...cursorSize }
  }
  private desktopBounds(scoped: boolean) {
    if (scoped) {
      const display = screen.getAllDisplays().find(candidate => candidate.id === this.targetDisplay) ?? screen.getPrimaryDisplay()
      return indicatorBounds(display.workArea, display.workArea)
    }
    const point = screen.getCursorScreenPoint()
    return indicatorBounds(point, screen.getDisplayNearestPoint(point).workArea)
  }
  private positionWindow(entry: Entry, view?: Pick<DesktopWindowIndicator, 'media_source_id' | 'topmost'>, bounds?: Electron.Rectangle) {
    const { window } = entry
    if (!view || !bounds || bounds.width <= 0 || bounds.height <= 0) {
      if (window.isVisible()) window.hide()
      entry.stackingFailed = false
      entry.anchor = undefined
      entry.restackAt = 0
      return
    }
    try {
      const visible = window.isVisible()
      applyBounds(entry, bounds)
      if (!entry.ready) return
      this.publish(entry)
      const now = performance.now()
      const topmostChanged = window.isAlwaysOnTop() !== view.topmost
      const targetChanged = entry.anchor !== view.media_source_id
      // 平移只更新边框，层级按自己的节拍复核，避免拖动时每帧调整 Z 顺序。
      if (visible && !topmostChanged && !targetChanged && now < (entry.restackAt ?? 0)) return
      entry.restackAt = now + windowStackingIntervalMs
      if (topmostChanged) window.setAlwaysOnTop(view.topmost)
      if (!visible && entry.role === 'cursor') window.moveAbove(view.media_source_id)
      if (!visible) window.showInactive()
      window.moveAbove(view.media_source_id)
      entry.anchor = view.media_source_id
      entry.stackingFailed = false
    } catch {
      // 层级无法确认时隐藏目标高亮，收回入口仍由原有状态条提供。
      window.hide()
      if (!entry.stackingFailed) this.options.warn(entry.role === 'cursor' ? 'desktop_indicator_cursor_stacking_failed' : 'desktop_indicator_window_stacking_failed')
      entry.stackingFailed = true
    }
  }
  private refreshStacking(force: boolean) {
    if (process.platform !== 'win32' || !this.active) return
    const now = performance.now()
    if (!force && now < this.nextStackingRefresh) return
    this.nextStackingRefresh = now + windowsStackingIntervalMs
    // 先提升鼠标徽标，再提升收回条。两者重叠时优先显示可操作的收回条。
    let failed = false
    for (const role of desktopRoles) {
      const entry = this.entries.find(candidate => candidate.role === role)
      if (!entry?.ready || entry.window.isDestroyed() || !entry.window.isVisible()) continue
      // 调整失败时保留可操作的浮层，下一次刷新继续尝试。
      try { raiseWindowsIndicator(entry.window) } catch { failed = true }
    }
    const shouldWarn = failed && !this.stackingFailed
    this.stackingFailed = failed
    if (shouldWarn) this.options.warn('desktop_indicator_stacking_failed')
  }
  private failed(entry?: Entry) {
    if (this.closed) return
    if (this.options.exitCommitted()) { this.close(); return }
    this.options.warn('desktop_indicator_window_failed')
    if (entry?.role === 'cursor') {
      this.entries = this.entries.filter(candidate => candidate !== entry)
      if (!entry.window.isDestroyed()) entry.window.destroy()
      this.cursorRetry ??= setTimeout(() => { this.cursorRetry = undefined; this.update() }, 2000)
      return
    }
    if (entry?.role === 'window') {
      // 目标高亮可以独立重建，保留用于收回控制的状态条。
      this.entries = this.entries.filter(candidate => candidate !== entry)
      if (!entry.window.isDestroyed()) entry.window.destroy()
      this.windowRetry ??= setTimeout(() => { this.windowRetry = undefined; this.update() }, 2000)
      return
    }
    this.dispose()
    if (!this.retry) this.retry = setTimeout(() => { this.retry = undefined; this.update() }, 2000)
  }
  private dispose() {
    clearInterval(this.timer)
    this.timer = undefined
    this.stackingFailed = false
    const entries = this.entries
    this.entries = []
    for (const e of entries) if (!e.window.isDestroyed()) e.window.destroy()
  }
  close() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.retry)
    clearTimeout(this.windowRetry)
    clearTimeout(this.cursorRetry)
    screen.removeListener('display-added', this.displayChanged)
    screen.removeListener('display-removed', this.displayChanged)
    screen.removeListener('display-metrics-changed', this.displayChanged)
    this.dispose()
  }
}
