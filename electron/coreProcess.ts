import type { DesktopChannel } from '#common/desktop-identity'
import { corePolicy } from './platform/corePolicy'
import { grantWorkflowForeground } from './desktopAutomation/foreground'
import { createPermissionChannel, permissionFailure } from './desktop-permissions/channel'
import { app, BrowserWindow } from 'electron'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:net'
import type {
  AppConfig,
  CoreFatalEvent,
  CoreStatus,
  CoreStartupSnapshot,
  DataPortabilityRestartResult,
  DesktopPermissionAction,
} from '#common/contracts'
import { AsyncSingleflight } from './asyncSingleflight'
import {
  clearObservedChildProcess,
  hasChildProcessExited,
  stopOwnedChildProcess,
} from './childProcessLifecycle'
import {
  runManagedCorePortAttempts,
  spawnManagedCoreProcess,
  waitForManagedCoreStartupOutput,
  waitForManagedCoreFailureExit,
} from './coreProcessLaunch'
import { CoreStartupError, CoreStartupState } from './coreStartupState'
import { sanitizeCoreStartupText } from './coreStartupProtocol'
import { fetchCoreRuntimeProbe } from './coreRuntimeProbe'
import { awaitCoreShutdown } from './coreShutdown'
import { coreHeartbeatIntervalMs, coreHeartbeatTimeoutMs, coreRequestTimeoutMs, coreReadyTimeoutMs } from './coreLifecyclePolicy'

export type CoreShutdownReason = 'frontend_exit' | 'application_update'

export type CoreRuntimeConfig = Required<AppConfig>
export type CoreRestartResult = Omit<DataPortabilityRestartResult, 'config'> & {
  config: CoreRuntimeConfig
}
export type { CoreFatalEvent } from '#common/contracts'

type CoreProcessState = Omit<CoreStatus, 'config'> & {
  config: CoreRuntimeConfig
}

const maxPortSwitches = 3
const failedChildGracefulExitTimeoutMs = 2_000
const failedChildForceExitTimeoutMs = 2_000
const coreStartupFailureMessage = '核心服务启动失败，请查看错误详情和日志后重试。'

export interface CoreProcessManagerOptions {
  channel: DesktopChannel
  logger?: {
    info(message: string, fields?: Record<string, unknown>): void
    warn(message: string, fields?: Record<string, unknown>): void
    error(message: string, fields?: Record<string, unknown>): void
  }
}

export class CoreProcessManager {
  private child: ChildProcessWithoutNullStreams | null = null
  private permissions?: ReturnType<typeof createPermissionChannel>
  private initializePromise: Promise<CoreRuntimeConfig> | null = null
  private config: CoreRuntimeConfig
  private readonly policy: ReturnType<typeof corePolicy>
  private fatal: CoreFatalEvent | null = null
  private heartbeatTimer: NodeJS.Timeout | null = null
  private heartbeatGeneration = 0
  private heartbeatInFlightGeneration: number | null = null
  private lastHeartbeatAt = performance.now()
  private shuttingDown = false
  private exitRequested = false
  private shutdownPreparing = false
  private shutdownFailure = ''
  private readonly stoppingChildren = new WeakSet<ChildProcessWithoutNullStreams>()
  private runtimeReady = false
  private readonly shutdownSingleflight = new AsyncSingleflight<boolean>()
  private readonly restoreRestartSingleflight = new AsyncSingleflight<CoreRestartResult>()
  private readonly statusListeners = new Set<(snapshot: CoreStartupSnapshot) => void>()
  private readonly startup = new CoreStartupState((snapshot) => this.publishStartupStatus(snapshot), () => performance.now())
  private readonly options: CoreProcessManagerOptions

  constructor(options: CoreProcessManagerOptions) {
    this.options = options
    this.policy = corePolicy(options.channel, process.env, process.platform, process.execPath, process.env.APP_ROOT || process.cwd())
    this.config = { apiBaseUrl: this.policy.apiBaseUrl, apiToken: this.policy.apiToken, version: app.getVersion(), managed: false }
  }

  initialize() {
    if (this.exitRequested) return Promise.resolve(this.config)
    if (!this.initializePromise) {
      // 先登记 Promise 再发布同步状态，订阅者重入 initialize 时仍只启动一个 Core。
      this.initializePromise = Promise.resolve().then(() => {
        if (this.exitRequested) return this.config
        this.runtimeReady = false
        this.startup.begin(randomUUID(), Date.now())
        return this.initializeOnce()
      }).catch((error) => {
        if (!this.shuttingDown) this.raiseStartupFailure(error)
        return this.config
      })
    }
    return this.initializePromise
  }

  async desktopPermissions(action: DesktopPermissionAction, input: boolean) {
    const child = this.child
    if (!this.permissions || !this.config.managed || !child) return permissionFailure('unsupported')
    if (!this.runtimeReady || this.exitRequested || this.shuttingDown) return permissionFailure('unavailable')
    const result = await this.permissions(action, input)
    if (child !== this.child || this.shuttingDown || this.exitRequested) return permissionFailure('unavailable')
    return result
  }

  async grantWorkflowForeground() {
    if (process.platform !== 'win32' || this.exitRequested) return false
    const config = await this.initialize()
    if (this.exitRequested) return false
    return grantWorkflowForeground(config, this.resolveCorePath())
  }

  private async initializeOnce() {
    if (this.shouldUseExternalCore()) {
      this.startup.setExternal(Date.now())
      return this.config
    }
    const token = randomBytes(32).toString('base64url')
    const binaryPath = this.resolveCorePath()
    const binaryValidationError = this.validateCoreBinary(binaryPath)
    if (binaryValidationError) {
      this.raiseFatal(binaryValidationError)
      return this.config
    }
    const portStart = this.resolveManagedCorePortStart()
    const packaged = this.options.channel === 'production'
    const logDirectory = packaged ? app.getPath('logs') : undefined
    const attempts = await runManagedCorePortAttempts({
      portStart,
      maxPortSwitches,
      isStopping: () => this.shuttingDown,
      start: async (port) => {
        const apiBaseUrl = `http://127.0.0.1:${port}`
        await this.startManagedCore(binaryPath, apiBaseUrl, token, packaged, logDirectory)
      },
      stopFailedAttempt: () => this.finishFailedAttempt(),
    })
    if (attempts.status === 'cancelled') {
      return this.config
    }
    if (attempts.status === 'failed') {
      this.raiseStartupFailure(attempts.lastError)
      return this.config
    }
    const apiBaseUrl = `http://127.0.0.1:${attempts.port}`
    if (this.shuttingDown) {
      await this.stopChildOnly()
      return this.config
    }
    this.config = { apiBaseUrl, apiToken: token, version: process.env.VITE_TERMOUS_APP_VERSION ?? app.getVersion(), managed: true }
    this.runtimeReady = true
    this.startup.ready(Date.now())
    this.startHeartbeat()
    return this.config
  }

  getConfig() {
    return this.config
  }

  status(): CoreProcessState {
    return {
      config: this.config,
      fatal: this.fatal,
      pid: this.child?.pid,
      startup: this.getStartupStatus(),
    }
  }

  getFatal() {
    return this.fatal
  }

  getStartupStatus() {
    return this.startup.getSnapshot()
  }

  onStatusChanged(listener: (snapshot: CoreStartupSnapshot) => void) {
    this.statusListeners.add(listener)
    return () => { this.statusListeners.delete(listener) }
  }

  async getRuntimeVersion() {
    const config = await this.initialize()
    try {
      const runtime = await fetchCoreRuntimeProbe(config.apiBaseUrl, config.apiToken, coreRequestTimeoutMs)
      return runtime?.version ?? null
    } catch {
      return null
    }
  }

  getShutdownFailure() { return this.shutdownFailure }

  shutdownGracefully(reason: CoreShutdownReason = 'frontend_exit', force = false) {
    if (reason === 'frontend_exit') {
      this.exitRequested = true
      this.shuttingDown = true
    }
    return this.shutdownSingleflight.run(() => this.shutdownOnce(reason, force))
  }

  private async shutdownOnce(reason: CoreShutdownReason | 'data_restore', force = false) {
    this.shuttingDown = true
    this.shutdownFailure = ''
    if (!this.child) {
      this.stopHeartbeat()
      return true
    }
    if (!this.config.managed || !this.runtimeReady) {
      try {
        await this.stopChildOnly()
        return true
      } catch (error) {
        this.shutdownFailure = error instanceof Error ? error.message : 'Core process cleanup failed.'
        if (reason === 'frontend_exit') this.exitRequested = false
        this.shuttingDown = this.exitRequested
        return false
      }
    }
    this.shutdownPreparing = true
    const child = this.child
    const result = await awaitCoreShutdown({
      maintenance: async () => {
        const headers = { 'X-Termous-Token': this.config.apiToken }
        const task = await this.fetchUrlWithTimeout(
          new URL('/api/v1/ai-service/runtime', this.config.apiBaseUrl).toString(), { headers }, coreRequestTimeoutMs,
          async (response) => {
            if (response.status === 404 || response.status === 503) return null
            if (!response.ok) throw new Error('runtime_status_unavailable')
            const value: unknown = await response.json()
            if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('runtime_status_invalid')
            const task: unknown = (value as { task?: unknown }).task
            if (task === undefined || task === null) return null
            if (typeof task !== 'object' || Array.isArray(task)) throw new Error('runtime_status_invalid')
            const fields = task as Record<string, unknown>
            if (typeof fields.id !== 'string' || !fields.id.trim() || typeof fields.phase !== 'string'
              || !fields.phase.trim() || typeof fields.cancellable !== 'boolean') throw new Error('runtime_status_invalid')
            return { id: fields.id, phase: fields.phase, cancellable: fields.cancellable }
          },
        )
        if (!task || ['complete', 'failed', 'cancelled'].includes(task.phase)) return false
        if (task.cancellable) {
          const cancelled = await this.fetchStatusWithTimeout(`/api/v1/ai-service/runtime/tasks/${encodeURIComponent(task.id)}`, { method: 'DELETE', headers })
          // 取消与进入写入阶段可能并发；冲突时继续等待，其他错误不能无限轮询。
          if (!cancelled.ok && cancelled.status !== 404 && cancelled.status !== 409) throw new Error('runtime_cancel_failed')
        }
        return true
      },
      request: async () => (await this.fetchStatusWithTimeout('/api/v1/runtime/shutdown', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Termous-Token': this.config.apiToken,
        },
        body: JSON.stringify({ reason, force }),
      })).ok,
      probe: () => fetchCoreRuntimeProbe(this.config.apiBaseUrl, this.config.apiToken, coreRequestTimeoutMs),
      exited: () => hasChildProcessExited(child),
      expectedPID: child.pid,
      now: () => performance.now(),
      wait: delay,
      committed: () => { this.shutdownPreparing = false; this.stopHeartbeat() },
    })
    this.shutdownPreparing = false
    if (result.status === 'stopped') {
      this.stopHeartbeat()
      this.child = clearObservedChildProcess(this.child, child)
      return true
    }
    this.shutdownFailure = result.message
    if (reason === 'frontend_exit') this.exitRequested = false
    this.shuttingDown = this.exitRequested
    this.startHeartbeat()
    return false
  }

  restartAfterRestore(): Promise<CoreRestartResult> {
    return this.restoreRestartSingleflight.run(() => this.restartAfterRestoreOnce())
  }

  private async restartAfterRestoreOnce(): Promise<CoreRestartResult> {
    await this.initialize()
    this.assertNotExiting()
    if (!this.config.managed) {
      return { restarted: false, requires_manual_restart: true, config: this.config }
    }
    if (!await this.shutdownOnce('data_restore')) {
      throw new Error(this.shutdownFailure || '核心服务未能安全退出')
    }
    this.assertNotExiting()
    this.child = null
    this.initializePromise = null
    this.fatal = null
    this.shuttingDown = false
    const config = await this.initialize()
    this.assertNotExiting()
    const fatal = this.getFatal() as CoreFatalEvent | null
    if (fatal) {
      throw new Error(fatal.message)
    }
    return { restarted: true, requires_manual_restart: false, config }
  }

  async recoverAfterFailedUpdateInstall(): Promise<CoreRuntimeConfig> {
    this.assertNotExiting()
    if (!this.config.managed) {
      // 外部 Core 不受桌面进程管理，安装失败后只需恢复本地生命周期标记。
      this.shuttingDown = false
      return this.config
    }
    if (this.child && !hasChildProcessExited(this.child)) {
      this.shuttingDown = false
      this.startHeartbeat()
      return this.config
    }

    this.child = null
    this.initializePromise = null
    this.fatal = null
    this.shuttingDown = false
    const config = await this.initialize()
    this.assertNotExiting()
    const fatal = this.getFatal() as CoreFatalEvent | null
    const recoveredChild = this.child as ChildProcessWithoutNullStreams | null
    if (
      fatal
      || !config.managed
      || !recoveredChild
      || hasChildProcessExited(recoveredChild)
    ) {
      throw new Error(fatal?.message ?? '核心服务恢复失败')
    }
    return config
  }

  private shouldUseExternalCore() { return this.policy.external }

  private resolveManagedCorePortStart() { return this.policy.port }

  private resolveCorePath() { return this.policy.binary }

  private validateCoreBinary(binaryPath: string): CoreFatalEvent | null {
    if (existsSync(binaryPath)) {
      return null
    }
    return {
      title: '后端连接异常',
      message: coreStartupFailureMessage,
      code: 'CORE_BINARY_NOT_FOUND',
    }
  }

  private describeStartupError(error: unknown) {
    if (error instanceof CoreStartupError) return error.message
    const startupError = error as NodeJS.ErrnoException | undefined
    if (startupError?.code === 'ENOENT') return '未找到核心服务程序，请检查应用安装文件。'
    if (startupError?.code === 'EACCES' || startupError?.code === 'EPERM') return '没有权限启动核心服务，请检查程序文件和安全软件设置。'
    return coreStartupFailureMessage
  }

  private assertNotExiting() {
    if (this.exitRequested) throw new Error('应用正在退出，已取消核心服务恢复')
  }

  private raiseStartupFailure(error: unknown) {
    const failure = this.startup.getPendingFailure()
      ?? (error instanceof CoreStartupError ? error.failure : {
        code: 'CORE_START_FAILED', message: this.describeStartupError(error),
      })
    this.raiseFatal({
      title: failure.code.startsWith('DB_') ? '数据库处理失败' : '后端连接异常',
      message: failure.message, code: failure.code, details: failure.details,
    })
  }

  private async startManagedCore(
    binaryPath: string,
    apiBaseUrl: string,
    token: string,
    packaged: boolean,
    logDirectory?: string,
  ) {
    const addr = new URL(apiBaseUrl)
    const host = addr.hostname || '127.0.0.1'
    const port = addr.port
    const portNumber = Number(port)
    const instanceId = randomUUID()
    this.startup.beginInstance(instanceId, Date.now())
    if (!await isPortAvailable(host, portNumber)) {
      throw new CoreStartupError({ code: 'CORE_BIND_FAILED', message: '核心服务端口被占用。' })
    }
    if (this.shuttingDown) {
      throw new Error('核心服务启动已取消')
    }
    let ready = false
    const child = spawnManagedCoreProcess({
      binaryPath,
      addr: `${host}:${port}`,
      token,
      packaged,
      logDirectory,
      environment: this.policy.environment,
      desktopPermissions: process.platform === 'darwin',
      parentPid: process.pid,
      startupInstance: instanceId,
      onStartupEvent: (event) => {
        if (this.startup.accept(event, Date.now()) && event.error && event.error.code !== 'CORE_BIND_FAILED') {
          this.raiseStartupFailure(new CoreStartupError(event.error))
        }
      },
      onStartupProtocolError: (reason) => {
        this.options.logger?.warn('core-startup-protocol-invalid', { instance_id: instanceId, reason })
      },
    })
    this.child = child
    this.permissions = process.platform === 'darwin' ? createPermissionChannel(child) : undefined
    this.startup.bindPID(child.pid)
    child.once('error', (error) => {
      if (this.child === child && !this.shuttingDown && !this.stoppingChildren.has(child) && ready) {
        this.raiseFatal({ title: '后端连接异常', message: sanitizeCoreStartupText(error.message, 2048), code: 'CORE_PROCESS_ERROR' })
      }
    })
    child.once('exit', (code, signal) => {
      if (this.child !== child) {
        return
      }
      this.child = null
      this.stopHeartbeat()
      if (!this.shuttingDown && !this.stoppingChildren.has(child) && ready) {
        this.raiseFatal({
          title: '后端连接异常',
          message: `Termous Core 已退出（code=${code ?? 'null'}, signal=${signal ?? 'null'}）`,
          code: 'CORE_PROCESS_EXITED',
        })
      }
    })
    if (!child.pid) {
      throw new Error('核心服务进程未创建')
    }
    await this.waitUntilReady(apiBaseUrl, token, child)
    if (this.child !== child || hasChildProcessExited(child)) {
      await waitForManagedCoreStartupOutput(child)
      throw new CoreStartupError(this.startup.getPendingFailure() ?? {
        code: 'CORE_PROCESS_EXITED', message: '核心服务在就绪确认时退出，请查看启动日志。',
      })
    }
    ready = true
  }

  private async waitUntilReady(
    apiBaseUrl: string,
    token: string,
    child: ChildProcessWithoutNullStreams,
  ) {
    const expectedPID = child.pid
    while (true) {
      if (this.shuttingDown) {
        throw new Error('核心服务启动已取消')
      }
      if (this.child !== child || hasChildProcessExited(child)) {
        // exit 可能先于 stderr 最后一个事件到达，有限等待输出排空以保留具体原因。
        await waitForManagedCoreStartupOutput(child)
        const failure = this.startup.getPendingFailure()
        if (failure) throw new CoreStartupError(failure)
        throw new CoreStartupError({
          code: 'CORE_PROCESS_EXITED', message: '核心服务在启动完成前退出，数据库处理结果尚未确认。',
          details: `code=${child.exitCode ?? 'null'}, signal=${child.signalCode ?? 'null'}`,
        })
      }
      const failure = this.startup.getPendingFailure()
      if (failure) throw new CoreStartupError(failure)
      this.startup.tick(Date.now())
      if (this.startup.hasReadyTimedOut(Date.now())) {
        throw new CoreStartupError({ code: 'CORE_START_TIMEOUT', message: `等待核心服务就绪超过 ${coreReadyTimeoutMs / 1000} 秒，请查看启动日志。` })
      }
      try {
        const status = await fetchCoreRuntimeProbe(apiBaseUrl, token, coreRequestTimeoutMs)
        // 探针返回时重新检查取消、所属进程和期限，迟到响应不能放行旧实例。
        if (this.shuttingDown || this.child !== child || hasChildProcessExited(child)
          || this.startup.hasReadyTimedOut(Date.now())) continue
        if (status && expectedPID !== undefined && status.pid === expectedPID) {
          const pendingFailure = this.startup.getPendingFailure()
          if (pendingFailure) throw new CoreStartupError(pendingFailure)
          if (status.shutdown_phase === 'closing' || status.shutdown_phase === 'closed') {
            throw new CoreStartupError({ code: 'CORE_START_FAILED', message: '核心服务在就绪确认前已开始关闭，请查看启动日志。' })
          }
          return
        }
      } catch (error) {
        if (error instanceof CoreStartupError) throw error
        // ready 轮询阶段允许短暂失败，直到超时；必须等到新进程自身响应。
      }
      await delay(250)
    }
  }

  private startHeartbeat() {
    this.stopHeartbeat()
    this.lastHeartbeatAt = performance.now()
    this.heartbeatTimer = setInterval(() => {
      void this.sendHeartbeat()
    }, coreHeartbeatIntervalMs)
    // 就绪和恢复后立即续约，不再消耗一个完整发送间隔。
    void this.sendHeartbeat()
  }

  private stopHeartbeat() {
    this.heartbeatGeneration += 1
    this.heartbeatInFlightGeneration = null
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  private async sendHeartbeat() {
    if ((this.shuttingDown && !this.shutdownPreparing) || !this.config.managed || !this.child || !this.runtimeReady) {
      return
    }
    const generation = this.heartbeatGeneration
    if (this.heartbeatInFlightGeneration === generation) return
    this.heartbeatInFlightGeneration = generation
    const child = this.child
    const config = this.config
    const stillCurrent = () => generation === this.heartbeatGeneration && this.child === child
      && this.config === config && (!this.shuttingDown || this.shutdownPreparing)
    try {
      const response = await this.fetchStatusWithTimeout('/api/v1/runtime/heartbeat', {
        method: 'POST',
        headers: { 'X-Termous-Token': this.config.apiToken },
      })
      if (!stillCurrent()) return
      if (response.ok) {
        this.lastHeartbeatAt = performance.now()
        return
      }
    } catch {
      // 单次请求失败允许重试，下面按最近一次成功心跳判定持续失联。
    } finally {
      if (this.heartbeatInFlightGeneration === generation) this.heartbeatInFlightGeneration = null
    }
    if (!stillCurrent()) return
    if (!this.shuttingDown && performance.now() - this.lastHeartbeatAt >= coreHeartbeatTimeoutMs) {
      this.raiseFatal({
        title: '后端连接异常',
        message: `Termous Core 连续 ${coreHeartbeatTimeoutMs / 1000} 秒无响应。`,
        code: 'CORE_HEARTBEAT_TIMEOUT',
      })
    }
  }

  private fetchStatusWithTimeout(pathname: string, init: RequestInit = {}) {
    return this.fetchUrlWithTimeout(new URL(pathname, this.config.apiBaseUrl).toString(), init, coreRequestTimeoutMs,
      (response) => ({ ok: response.ok, status: response.status }))
  }

  private async fetchUrlWithTimeout<T>(url: string, init: RequestInit, timeoutMs: number, consume: (response: Response) => T | Promise<T>) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await consume(await fetch(url, { ...init, signal: controller.signal }))
    } finally {
      clearTimeout(timeout)
      // 响应消费完成后再释放连接，期限同时覆盖响应头和 JSON 正文读取。
      controller.abort()
    }
  }

  private async stopChildOnly() {
    this.stopHeartbeat()
    const child = this.child
    if (!child) return
    // 自动清理只标记所属子进程，不能在异步结束时覆盖用户并发发出的退出意图。
    this.stoppingChildren.add(child)
    try {
      await stopOwnedChildProcess(child, {
        gracefulTimeoutMs: failedChildGracefulExitTimeoutMs,
        forceTimeoutMs: failedChildForceExitTimeoutMs,
      })
      this.child = clearObservedChildProcess(this.child, child)
    } finally {
      this.stoppingChildren.delete(child)
    }
  }

  private raiseFatal(event: CoreFatalEvent) {
    if (this.fatal) return
    this.startup.fail(event, Date.now())
    const failure = this.startup.getSnapshot().failure
    this.fatal = failure ? { ...event, ...failure } : event
    this.stopHeartbeat()
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send('core:fatal', this.fatal)
    }
  }

  private async finishFailedAttempt() {
    const child = this.child
    if (child && this.startup.getPendingFailure() && !this.shuttingDown) {
      // Core 先报告失败，再释放资源和刷新日志；Windows kill 会直接终止进程，需先留出自行退出窗口。
      const exited = await waitForManagedCoreFailureExit(child, () => this.shuttingDown)
      if (!exited && !this.shuttingDown) {
        this.options.logger?.warn('core-failure-cleanup-timeout-terminating-process', {
          instance_id: this.getStartupStatus().instanceId,
        })
      }
    }
    try {
      await this.stopChildOnly()
    } catch (error) {
      this.options.logger?.error('core-failure-process-cleanup-failed', {
        instance_id: this.getStartupStatus().instanceId,
        error: sanitizeCoreStartupText(error instanceof Error ? error.message : 'Unknown process cleanup error', 2048),
      })
      throw error
    }
  }

  private publishStartupStatus(snapshot: CoreStartupSnapshot) {
    const fields = {
      attempt_id: snapshot.attemptId, instance_id: snapshot.instanceId,
      phase: snapshot.phase, database_status: snapshot.database?.status,
      attention: snapshot.attention, error_code: snapshot.failure?.code,
    }
    if (snapshot.failure) this.options.logger?.error('core-startup-failed', fields)
    else if (snapshot.attention) this.options.logger?.warn('core-startup-taking-longer-than-expected', fields)
    else this.options.logger?.info('core-startup-status-changed', fields)
    for (const listener of this.statusListeners) {
      try {
        listener(structuredClone(snapshot))
      } catch {
        this.options.logger?.warn('core-startup-status-listener-failed', { attempt_id: snapshot.attemptId })
      }
    }
  }
}

function delay(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function isPortAvailable(host: string, port: number) {
  return new Promise<boolean>((resolve, reject) => {
    if (!Number.isInteger(port) || port <= 0) {
      reject(new Error('核心服务端口无效'))
      return
    }
    const server = createServer()
    server.unref()
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') resolve(false)
      else reject(error)
    })
    server.once('listening', () => {
      server.close(() => resolve(true))
    })
    server.listen(port, host)
  })
}
