import type { PowerMonitor } from 'electron'

// 系统挂起与锁屏分别记录，解锁或唤醒单独发生时仍须遵守另一项限制。
export class DesktopAudioLifecycle {
  private locked = false
  private suspended = false
  private readonly onLock = () => this.update(true, this.suspended)
  private readonly onUnlock = () => this.update(false, this.suspended)
  private readonly onSuspend = () => this.update(this.locked, true)
  private readonly onResume = () => this.update(this.currentLock(), false)

  private readonly monitor: PowerMonitor
  private readonly changed: (available: boolean) => void

  constructor(monitor: PowerMonitor, changed: (available: boolean) => void) {
    this.monitor = monitor
    this.changed = changed
    monitor.on('lock-screen', this.onLock)
    monitor.on('unlock-screen', this.onUnlock)
    monitor.on('suspend', this.onSuspend)
    monitor.on('resume', this.onResume)
    this.locked = this.currentLock()
  }
  get available() { return !this.locked && !this.suspended }
  private currentLock() {
    const state = this.monitor.getSystemIdleState(1)
    if (state === 'locked') return true
    if (process.platform === 'linux' && state !== 'unknown') return false
    return this.locked
  }
  check() {
    this.update(this.currentLock(), this.suspended)
    return this.available
  }
  private update(locked: boolean, suspended: boolean) {
    const previous = this.available
    this.locked = locked
    this.suspended = suspended
    if (previous !== this.available) this.changed(this.available)
  }
  close() {
    this.monitor.removeListener('lock-screen', this.onLock)
    this.monitor.removeListener('unlock-screen', this.onUnlock)
    this.monitor.removeListener('suspend', this.onSuspend)
    this.monitor.removeListener('resume', this.onResume)
  }
}
