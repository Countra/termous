import { ipcMain } from 'electron'
import { desktopControlTargetKey, type AppConfig, type AppLanguage, type AppTheme, type DesktopControlSnapshot, type DesktopIndicatorState } from '#common/contracts'
import { DesktopIndicatorConnection } from './connection.ts'
import { DesktopIndicatorWindows } from './windows.ts'
import { installIndicatorIPC } from './ipc.ts'
import { indicatorSupported } from './platform.ts'

interface Options {
  config(): Promise<AppConfig>
  appearance(): { language: AppLanguage; theme: AppTheme }
  exitCommitted(): boolean
  preload: string; renderer: string; devURL?: string
  warn(code: string): void
  reclaimFailed(): void
}
export class DesktopIndicatorRuntime {
  private snapshot: DesktopControlSnapshot | null = null
  private revision = 0
  private windows?: DesktopIndicatorWindows
  private connection?: DesktopIndicatorConnection
  private uninstall?: () => void
  private closed = false
  constructor(private readonly options: Options) {}
  start() {
    if (this.closed || this.connection || !indicatorSupported()) return
    const control = () => this.snapshot?.controls.find(c => c.target.kind === 'host_desktop' && c.active) ?? null
    const windowIndicator = () => {
      if (process.platform !== 'win32') return undefined
      const window = this.snapshot?.window_indicator
      if (!window || window.activity) return window
      const lease = control()
      if (lease?.reference === window.control.reference && desktopControlTargetKey(lease.target) === desktopControlTargetKey(window.control.target)) return window
      return undefined
    }
    const state = (role: DesktopIndicatorState['role']): DesktopIndicatorState => ({ role, revision: this.revision, ...this.options.appearance(),
      instance_id: this.snapshot?.instance_id ?? '', control: role === 'window' || role === 'cursor' ? windowIndicator()?.control ?? null : control() })
    const windows = this.windows = new DesktopIndicatorWindows({ ...this.options, state, windowIndicator })
    this.connection = new DesktopIndicatorConnection({ config: this.options.config, warn: this.options.warn, snapshot: value => {
      if (this.closed) return
      this.snapshot = value
      this.revision++
      windows.update()
    } })
    this.uninstall = installIndicatorIPC({ ipc: ipcMain, own: event => windows.own(event), state: role => windows.state(role), snapshot: () => this.snapshot,
      reclaim: request => this.connection!.reclaim(request), failed: this.options.reclaimFailed })
    void this.connection.start()
  }
  close() {
    if (this.closed) return
    // 先阻止回调与 IPC，再释放连接；连接关闭的空快照不能更新已销毁窗口。
    this.closed = true
    this.uninstall?.()
    this.connection?.close()
    this.windows?.close()
    this.snapshot = null
  }
}
