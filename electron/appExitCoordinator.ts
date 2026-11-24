import type { CoreShutdownReason } from './coreProcess'

export type { CoreShutdownReason } from './coreProcess'

export type AppExitSource =
  | 'main_window'
  | 'diagnostics'
  | 'tray'
  | 'window_all_closed'
  | 'before_quit'

export type AppWindowRole = 'main' | 'splash' | 'update'

export interface AppExitResult {
  mode: 'application_exit'
  source: AppExitSource
  coreStopped: boolean
}

export type UpdateInstallResult =
  | { status: 'ready_to_install' }
  | { status: 'core_shutdown_failed' }
  | { status: 'application_exit_in_progress' }

export interface AppBeforeQuitEvent {
  preventDefault(): void
}

export interface AppExitCoordinatorDependencies {
  shutdownCore(reason: CoreShutdownReason, source?: AppExitSource): Promise<boolean>
  prepareForExit(): void
  flushLogs?(): Promise<unknown>
  recoverAfterFailedUpdateInstall?(canResume: () => Promise<boolean>): Promise<boolean>
  showRecoveryFailure?(): boolean
  closeAllWindows(): void
  quitApplication(): void
  reportError?(event: string, error: unknown): void
}

export class AppExitCoordinator {
  private readonly dependencies: AppExitCoordinatorDependencies
  private appExitPromise: Promise<AppExitResult> | null = null
  private updateInstallPromise: Promise<UpdateInstallResult> | null = null
  private updateRecoveryPromise: Promise<boolean> | null = null
  private applicationExitCoreStopPromise: Promise<boolean> | null = null
  private exitRequested = false
  private nativeQuitAllowed = false
  private windowTeardownStarted = false
  private preparedForExit = false
  private windowsClosed = false
  private quitRequested = false
  private logFlushPromise: Promise<void> | null = null

  constructor(dependencies: AppExitCoordinatorDependencies) {
    this.dependencies = dependencies
  }

  requestApplicationExit(source: AppExitSource): Promise<AppExitResult> {
    if (this.appExitPromise) {
      return this.appExitPromise
    }
    // 退出请求必须同步生效，避免等待 Core 收口期间又创建或显示窗口。
    this.exitRequested = true
    const pending = this.performApplicationExit(source).then((result) => {
      if (!result.coreStopped) {
        this.exitRequested = false
        this.appExitPromise = null
        this.applicationExitCoreStopPromise = null
      }
      return result
    })
    this.appExitPromise = pending
    return pending
  }

  prepareUpdateInstall(): Promise<UpdateInstallResult> {
    if (this.appExitPromise || this.nativeQuitAllowed || this.updateRecoveryPromise) {
      return Promise.resolve({ status: 'application_exit_in_progress' })
    }
    if (this.updateInstallPromise) {
      return this.updateInstallPromise
    }
    const pending = this.performUpdateInstall().finally(() => {
      if (this.updateInstallPromise === pending && !this.nativeQuitAllowed) {
        this.updateInstallPromise = null
      }
    })
    this.updateInstallPromise = pending
    return pending
  }

  handleBeforeQuit(event: AppBeforeQuitEvent) {
    if (this.logFlushPromise) {
      event.preventDefault()
      void this.requestApplicationExit('before_quit')
      return false
    }
    if (this.nativeQuitAllowed) {
      this.windowTeardownStarted = true
      this.prepareForExitOnce()
      this.closeAllWindowsOnce()
      return true
    }
    event.preventDefault()
    void this.requestApplicationExit('before_quit')
    return false
  }

  canCloseWindow(role: AppWindowRole) {
    return (
      role === 'update'
      || (this.exitRequested && this.nativeQuitAllowed)
      || this.windowTeardownStarted
    )
  }

  isExitCommitted() {
    return (
      this.nativeQuitAllowed
      && (this.exitRequested || this.windowTeardownStarted)
    )
  }

  isApplicationExiting() {
    return this.exitRequested || this.windowTeardownStarted
  }

  handleUpdateInstallerFailure(error: unknown): Promise<boolean> {
    if (this.updateRecoveryPromise) {
      return this.updateRecoveryPromise
    }
    this.dependencies.reportError?.('update-installer-launch-failed', error)
    // 安装器失败后可能重新启动 Core；恢复完成前必须重新拦截原生退出。
    this.nativeQuitAllowed = false
    this.updateInstallPromise = null
    const pending = this.performFailedUpdateRecovery().finally(() => {
      if (this.updateRecoveryPromise === pending) {
        this.updateRecoveryPromise = null
      }
    })
    this.updateRecoveryPromise = pending
    return pending
  }

  private async performFailedUpdateRecovery() {
    if (
      this.appExitPromise
      || this.exitRequested
      || this.windowTeardownStarted
    ) {
      await this.finishFailedUpdateRecovery()
      return false
    }
    // 退出确认尚未完成时先等它收口；用户取消后继续恢复应用。
    const canResume = async () => {
      const coreStopped = await this.applicationExitCoreStopPromise
      return !coreStopped && !this.windowTeardownStarted
    }
    try {
      if (this.dependencies.recoverAfterFailedUpdateInstall) {
        // 恢复过程中可能重新创建托盘和通知，之后退出时需要重新清理。
        this.preparedForExit = false
        const recovered = await this.dependencies.recoverAfterFailedUpdateInstall(canResume)
        if (recovered && await canResume()) return true
      }
    } catch (recoveryError) {
      this.dependencies.reportError?.(
        'update-installer-failure-recovery-failed',
        recoveryError,
      )
    }
    // 只有明确接管错误展示并阻断工作区时才保留窗口，否则维持原有退出兜底。
    if (await canResume()) {
      try {
        if (this.dependencies.showRecoveryFailure?.()) {
          this.preparedForExit = false
          return false
        }
      } catch (error) {
        this.dependencies.reportError?.('update-recovery-error-window-failed', error)
      }
    }
    await this.finishFailedUpdateRecovery()
    return false
  }

  private async finishFailedUpdateRecovery() {
    if (!await this.stopCoreForApplicationExit()) {
      if (!this.appExitPromise) this.applicationExitCoreStopPromise = null
      return
    }
    this.nativeQuitAllowed = true
    this.windowTeardownStarted = true
    this.prepareForExitOnce()
    this.closeAllWindowsOnce()
    await this.flushLogs()
    this.quitApplicationOnce()
  }

  private async performApplicationExit(source: AppExitSource): Promise<AppExitResult> {
    let coreStopped = false
    const updateRecoveryPromise = this.updateRecoveryPromise
    const updateInstallPromise = this.updateInstallPromise
    if (updateRecoveryPromise) {
      // 恢复中的数据库处理可能很长；退出先中断所属 Core，再等待恢复链收口。
      const stopping = this.stopCoreForApplicationExit(source)
      await updateRecoveryPromise
      coreStopped = await stopping
    } else if (updateInstallPromise) {
      const updateResult = await updateInstallPromise
      coreStopped = this.updateInstallPromise === updateInstallPromise && updateResult.status === 'ready_to_install'
    }

    if (!coreStopped) {
      coreStopped = await this.stopCoreForApplicationExit(source)
    }
    if (!coreStopped) return { mode: 'application_exit', source, coreStopped: false }
    this.nativeQuitAllowed = true
    this.windowTeardownStarted = true
    this.prepareForExitOnce()
    this.closeAllWindowsOnce()
    await this.flushLogs()
    this.quitApplicationOnce()
    return { mode: 'application_exit', source, coreStopped }
  }

  private async performUpdateInstall(): Promise<UpdateInstallResult> {
    const coreStopped = await this.stopCore('application_update')
    if (!coreStopped) {
      return { status: 'core_shutdown_failed' }
    }

    this.nativeQuitAllowed = true
    this.prepareForExitOnce()
    await this.flushLogs()
    return { status: 'ready_to_install' }
  }

  private flushLogs(): Promise<void> {
    if (!this.dependencies.flushLogs) return Promise.resolve()
    if (this.logFlushPromise) return this.logFlushPromise
    let timer: ReturnType<typeof setTimeout>
    const deadline = new Promise<void>(resolve => { timer = setTimeout(resolve, 2000) })
    // 日志失败或输出端永久阻塞都不能改变退出、更新及失败恢复的决定。
    const flushing = Promise.resolve().then(() => this.dependencies.flushLogs!()).then(() => undefined, () => undefined)
    this.logFlushPromise = Promise.race([flushing, deadline]).finally(() => {
      clearTimeout(timer)
      this.logFlushPromise = null
    })
    return this.logFlushPromise
  }

  private async stopCore(reason: CoreShutdownReason, source?: AppExitSource) {
    try {
      return await this.dependencies.shutdownCore(reason, source)
    } catch (error) {
      this.dependencies.reportError?.('core-shutdown-failed', error)
      return false
    }
  }

  private stopCoreForApplicationExit(source?: AppExitSource) {
    if (!this.applicationExitCoreStopPromise) {
      this.applicationExitCoreStopPromise = this.stopCore('frontend_exit', source)
    }
    return this.applicationExitCoreStopPromise
  }

  private prepareForExitOnce() {
    if (this.preparedForExit) {
      return
    }
    this.preparedForExit = true
    try {
      this.dependencies.prepareForExit()
    } catch (error) {
      this.dependencies.reportError?.('application-exit-prepare-failed', error)
    }
  }

  private closeAllWindowsOnce() {
    if (this.windowsClosed) {
      return
    }
    this.windowsClosed = true
    try {
      this.dependencies.closeAllWindows()
    } catch (error) {
      this.dependencies.reportError?.('application-window-close-failed', error)
    }
  }

  private quitApplicationOnce() {
    if (this.quitRequested) {
      return
    }
    this.quitRequested = true
    try {
      this.dependencies.quitApplication()
    } catch (error) {
      this.dependencies.reportError?.('application-quit-request-failed', error)
    }
  }
}
