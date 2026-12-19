import { registerWorkflowExchange } from './workflow-exchange/ipc'
import { registerDesktopPermissions } from './desktop-permissions/ipc'
import { registerCodingAgentFileReferenceIPC } from './coding-agent/fileReferenceIPC'
import { SkillInstallHistory } from './skills/installHistory'
import { createSessionSkillTarget } from './skills/sessionTarget'
import { prepareCodingAgentShutdown, readCodingAgentExitActivity, type CodingAgentShutdownIntent } from './coding-agent/shutdown'
import { desktopChannel, identity, initializeDesktopEnvironment, registerDevelopmentLease } from './platform/environment'
import { prepareNativeNotifications } from './platform/nativeNotifications'
import { nativeNotificationOptions } from './notifications/nativeOptions'
import { registerFileSystemClipboardIPC } from './fileSystemClipboardIPC'
import { createCommandWindowOwner } from './commandWindow'
import { registerSystemClipboardCapabilities } from './system-clipboard/lifecycle'
import { registerTextClipboardIPC } from './system-clipboard/text-ipc'
import { DesktopSettingsRuntime, registerSettingsIPC } from './settings/runtime'
import { RemoteControlRuntime } from './remoteControl/runtime'
import { DetachedWindows } from './detached-windows/manager'
import { DesktopAutomationRuntime } from './desktopAutomation/runtime'
import { DesktopIndicatorRuntime } from './desktopIndicator/runtime'
import { reportDesktopReclaimFailure } from './desktopIndicator/feedback'
import { registerDesktopFilesIPC } from './desktopFilesIPC'
import { registerDeviceSharingIPC } from './device-sharing/ipc'
import { RemoteCore } from './remoteControl/core'
import { createProcessLogger, type LogLevel } from './platform/logging/runtime'
import { notificationSettingsAdapter, updateSettingsAdapter, loginItemSettingsAdapter } from './settings/adapters'
import { appDebugModeArgument, settingsIPCChannels } from '#common/contracts'
import { notificationIPCChannels } from '#common/contracts'
import { NotificationRuntime } from './notifications/runtime'
import { NotificationPreferencesStore } from './notifications/preferences'
import { NotificationSubscription } from './notifications/subscription'
import { registerNotificationIPC } from './notifications/ipc'

import {
  app,
  BrowserWindow,
  Notification,
  crashReporter,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type WebContents,
} from 'electron'
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { chmod, lstat, open, rename, rm, stat } from 'node:fs/promises'
import { randomBytes, randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import type {
  AppExitDecision,
  AppExitPromptData,
  AppLanguage,
  AppTheme,
  CodingAgentExitActivity,
  CoreFatalEvent,
  CoreStartupSnapshot,
  DataPortabilityProgress,
} from '#common/contracts'
import { termousReleasePageUrl } from '#common/release-page'
import { AgentCoreRuntimeClient, registerAgentRuntimeIPC, AgentSupervisor, UtilityWorkerFactory, shutdownAgentServices } from './agent/host/index'
import { IntegrationHostSupervisor, registerIntegrationIPC } from './agent/integrations/index'
import { AgentSkillBundleSource } from './agent/skills/index'
import { SkillInstaller } from './skills/installer'
import { registerSkillInstallIPC } from './skills/ipc'
import { createLoginItemAdapter } from './loginItemIPC'
import { TerminalCompletionCoreClient } from './terminalCompletion/coreClient'
import { TerminalCompletionRuntime } from './terminalCompletion/runtime'
import { registerTerminalCompletionIPC } from './terminalCompletion/ipc'
import { AppExitCoordinator, type AppExitSource } from './appExitCoordinator'
import { registerAppExitPrompt } from './appExitPrompt'
import { CoreProcessManager, type CoreShutdownReason } from './coreProcess'
import { formatStartupDiagnostics } from './coreDiagnostics'
import { StartupPresentation, type StartupPresentationView } from './startupPresentation'
import { registerStartupIPC } from './startupIPC'
import { sanitizeCoreStartupText } from './coreStartupProtocol'
import { createReleaseEngine } from './releases/engine'
import { cloudOrigin } from './releases/client'
import { openExternalUrl, type ExternalUrlOpenResult } from './externalUrl'
import { TermousTrayController } from './tray'
import { windowChrome } from './platform/windowChrome'
import { ApplicationUpdateRuntime } from './updateRuntime'
import {
  UpdateOperationError,
  type UpdateEngine,
} from './updateManager'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.env.APP_ROOT = path.join(__dirname, '..')

initializeDesktopEnvironment(app)

export const VITE_DEV_SERVER_URL = desktopChannel === 'development' ? process.env['VITE_DEV_SERVER_URL'] : undefined
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, 'public') : RENDERER_DIST

const APP_NAME = identity.name
const APP_ID = identity.appId
// 原生通知 XML 由操作系统读取，两个渠道都使用 ASAR 之外的真实图标文件。
const APP_ICON = path.join(process.resourcesPath, 'icon.png')
const TRAY_ICON = desktopChannel === 'development' ? APP_ICON : path.join(process.env.VITE_PUBLIC, process.platform === 'win32' ? 'favicon.ico' : 'termous-icon.png')
const WEB_DEBUG_FILE = 'webDebug'
const DEVTOOLS_CHORD_WINDOW_MS = 900
const processLogger = createProcessLogger(() => app.getPath('logs'))
const APPEARANCE_CACHE_FILE = 'appearance.json'
const BACKUP_EXTENSION = '.tobp'
const BACKUP_MAX_BYTES = 1 << 30
const BACKUP_PASSWORD_MAX_BYTES = 1024
const BACKUP_SELECTION_TTL_MS = 10 * 60 * 1000
const SSH_KEY_FILE_MAX_BYTES = 1 << 20
const SSH_KEY_FILE_NAME_MAX_BYTES = 255
const SSH_PUBLIC_KEY_SUFFIX = '.pub'
const hasSingleInstanceLock = app.requestSingleInstanceLock()
if (!hasSingleInstanceLock) {
  app.exit(0)
}
if (hasSingleInstanceLock) {
  registerDevelopmentLease(app, reportElectronProcessEvent)
  app.on('second-instance', () => {
    showMainWindow()
  })
}
const coreProcess = new CoreProcessManager({ channel: desktopChannel, logger: {
  info: (event, fields = {}) => reportElectronProcessEvent(event, fields),
  warn: (event, fields = {}) => reportElectronProcessEvent(event, fields, 'warn'),
  error: (event, fields = {}) => reportElectronProcessEvent(event, fields, 'error'),
} })
let notificationDisposeIPC: (() => void) | null = null
let notificationPreferences: NotificationPreferencesStore | null = null
let notificationRuntime: NotificationRuntime | null = null
let notificationSubscription: NotificationSubscription | null = null
let nativeNotificationsSupported = false
let notificationWarningAt = 0
function warnNotification() {
  if (Date.now() - notificationWarningAt < 60_000) return
  notificationWarningAt = Date.now()
  reportElectronProcessEvent('notification-unavailable', { component: 'notifications' }, 'warn')
}

async function initializeNotifications() {
  if (notificationRuntime) return
  const preferences = new NotificationPreferencesStore(path.join(app.getPath('userData'), 'notification-preferences.json'), warnNotification)
  await preferences.load()
  notificationPreferences = preferences
  notificationRuntime = new NotificationRuntime({
    // 主界面和所有独立窗口共用应用级焦点，窗口间切换不按消息来源分别判断。
    background: () => Boolean(startupCompleted && win && !win.isDestroyed() && !exitCoordinator.isApplicationExiting() && !BrowserWindow.getFocusedWindow()),
    supported: () => nativeNotificationsSupported,
    preferences: () => preferences.get(), language: () => appLanguage,
    create: (title, body, id) => new Notification(nativeNotificationOptions(title, body, id, APP_ICON, process.platform)),
    activate: () => {
      showMainWindow()
      if (win && !win.isDestroyed()) win.webContents.send(notificationIPCChannels.activation)
    },
    warn: warnNotification,
    deliveryFailed: () => {
      nativeNotificationsSupported = false
      reportElectronProcessEvent('native-notification-registration-failed', { channel: desktopChannel, stage: 'delivery' }, 'warn')
    },
  })
  nativeNotificationsSupported = await prepareNativeNotifications(reportElectronProcessEvent)
  if (process.platform === 'win32' && nativeNotificationsSupported) {
    try {
      Notification.handleActivation(details => {
        if (details.type === 'click') notificationRuntime?.activateNative(new URLSearchParams(details.arguments).get('tag') || '')
      })
    } catch {
      nativeNotificationsSupported = false
      reportElectronProcessEvent('native-notification-registration-failed', { channel: desktopChannel, stage: 'activation_handler' }, 'warn')
    }
  }
  notificationDisposeIPC = registerNotificationIPC({ ipcMain, runtime: notificationRuntime, trusted: isTrustedMainIPCEvent })
  const runtime = notificationRuntime
  notificationSubscription = new NotificationSubscription({ config: () => coreProcess.initialize(), receive: (event) => runtime.accept(event), warn: warnNotification })
  void notificationSubscription.start()
}

const skillsDirectory = VITE_DEV_SERVER_URL
  ? path.join(__dirname, '..', '..', 'termous-skills', 'skills')
  : path.join(process.resourcesPath, 'agent', 'skills')
const skillsSource = new AgentSkillBundleSource({
  mode: VITE_DEV_SERVER_URL ? 'development' : 'production',
  rootDirectory: skillsDirectory,
})
const skillInstaller = new SkillInstaller(skillsSource, skillsDirectory, new SkillInstallHistory(path.join(app.getPath('userData'), 'skill-installations.json')))
// Worker 入口可位于 ASAR，操作系统工作目录必须是归档之外的真实目录。
const workerWorkingDirectory = desktopChannel === 'production' ? process.resourcesPath : process.env.APP_ROOT
const integrationHost: IntegrationHostSupervisor = new IntegrationHostSupervisor({
  modulePath: path.join(MAIN_DIST, 'agent-integrations.js'), cwd: workerWorkingDirectory,
  configuration: async () => {
    const config = await coreProcess.initialize()
    return { baseURL: config.apiBaseUrl, token: config.apiToken ?? '', supervisor: agentSupervisor.completionLease().supervisor_instance_id }
  },
  report: code => reportElectronProcessEvent('agent-integrations-host', { error_code: code }, 'warn'),
})
const agentSupervisor = new AgentSupervisor({
  integrations: integrationHost,
  core: new AgentCoreRuntimeClient({
    getConfig: () => coreProcess.initialize(),
  }),
  workerFactory: new UtilityWorkerFactory({
    modulePath: path.join(MAIN_DIST, 'agent-worker.js'),
    cwd: workerWorkingDirectory,
  }),
  skills: skillsSource,
  logger: {
    info: (event, details = {}) => reportElectronProcessEvent(event, details),
    error: (event, details = {}) => reportElectronProcessEvent(event, details, 'error'),
  },
})
const terminalCompletionCore = new TerminalCompletionCoreClient({
  getConfig: () => coreProcess.initialize(),
  getLease: () => agentSupervisor.completionLease(),
})
const terminalCompletionRuntime = new TerminalCompletionRuntime({
  bootstrap: (request, signal) => terminalCompletionCore.bootstrap(request, signal),
  workerFactory: new UtilityWorkerFactory({
    modulePath: path.join(MAIN_DIST, 'terminal-completion-worker.js'),
    cwd: workerWorkingDirectory, serviceName: 'Termous Terminal Command Suggestion',
  }),
  onFinished: (summary) => reportElectronProcessEvent('terminal-ai-completion-finished', summary),
})
const trayController = new TermousTrayController({
  appName: APP_NAME,
  macTemplatePath: path.join(process.env.VITE_PUBLIC, 'termousTemplate.png'),
  iconCandidates: [TRAY_ICON, APP_ICON],
  getWindow: () => win,
  showMainWindow,
  openUpdateWindow: () => {
    updateRuntime?.openWindow()
  },
  quitApp: quitFromTray,
})

let win: BrowserWindow | null
let splashWin: BrowserWindow | null = null
let updateRuntime: ApplicationUpdateRuntime | null = null
let appExitPrompt: ReturnType<typeof registerAppExitPrompt> | null = null
let appTheme: AppTheme = 'dark'
let remoteControlRuntime: RemoteControlRuntime | undefined
let appLanguage: AppLanguage = 'zh-CN'
let mainWindowReady = false
let startupReadyRequested = false
let startupCompleted = false
let splashReadyForDisplay = false
let splashFocusRequested = false
let splashUnavailable = false
let splashAcknowledgementTimer: NodeJS.Timeout | null = null
let splashAcknowledged = false
let rendererStartupFailure: CoreFatalEvent | null = null
let observedStartupAttempt = ''
const startupPresentation = new StartupPresentation({ onChange: onStartupPresentationChanged })

const exitCoordinator = new AppExitCoordinator({
  shutdownCore: shutdownAgentRuntimeAndCore,
  prepareForExit: prepareApplicationExit,
  flushLogs: () => processLogger.flush(),
  recoverAfterFailedUpdateInstall: recoverApplicationAfterFailedUpdateInstall,
  showRecoveryFailure: showStartupFailure,
  closeAllWindows: closeAllApplicationWindows,
  quitApplication: () => app.quit(),
  reportError: (event, error) => {
    reportElectronProcessEvent(event, {
      message: error instanceof Error ? error.name : 'UnknownError',
    }, 'error')
  },
})

interface PendingBackupSelection {
  id: string
  ownerId: number
  sourcePath: string
  fileName: string
  sizeBytes: number
  expiresAt: number
}

interface SSHKeyFileContentInput {
  suggestedName?: unknown
  content?: unknown
}

interface SSHKeyPairFileInput {
  suggestedName?: unknown
  privateKey?: unknown
  publicKey?: unknown
}

class SSHKeyFileOperationError extends Error {}

const pendingBackupSelections = new Map<string, PendingBackupSelection>()
const rendererRecoveryCooldownMs = 30_000

function reportElectronProcessEvent(event: string, details: Record<string, unknown>, level: LogLevel = 'info') {
  processLogger.report(event, details, level)
}

function startLocalCrashReporter() {
  try {
    crashReporter.start({
      productName: APP_NAME,
      uploadToServer: false,
      globalExtra: {
        runtime: VITE_DEV_SERVER_URL ? 'development' : 'production',
      },
    })
  } catch (error) {
    reportElectronProcessEvent('crash-reporter-start-failed', {
      message: error instanceof Error ? error.message : String(error),
    }, 'warn')
  }
}

function isRecoverableRendererFailure(reason: string) {
  return reason === 'abnormal-exit'
    || reason === 'crashed'
    || reason === 'oom'
    || reason === 'memory-eviction'
}

function registerRendererHealth(target: BrowserWindow) {
  const contents = target.webContents
  let disposed = false
  let lastRecoveryAt = 0
  let pendingRecoveryReason = ''
  let recoveryTimer: NodeJS.Timeout | null = null

  const clearRecoveryTimer = () => {
    if (!recoveryTimer) {
      return
    }
    clearTimeout(recoveryTimer)
    recoveryTimer = null
  }
  const disposeRecovery = () => {
    if (disposed) {
      return
    }
    disposed = true
    pendingRecoveryReason = ''
    clearRecoveryTimer()
  }
  // 同一窗口只保留一个恢复任务，冷却期内的后续故障合并处理，避免连续 reload。
  const scheduleRecovery = (reason: string) => {
    if (disposed) {
      return
    }
    pendingRecoveryReason = reason
    const now = Date.now()
    const delay = Math.max(0, rendererRecoveryCooldownMs - (now - lastRecoveryAt))
    if (recoveryTimer) {
      reportElectronProcessEvent('renderer-recovery-coalesced', {
        reason,
        retry_after_ms: delay,
      })
      return
    }
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null
      if (disposed || target.isDestroyed() || contents.isDestroyed()) {
        pendingRecoveryReason = ''
        return
      }
      const recoveryReason = pendingRecoveryReason
      pendingRecoveryReason = ''
      lastRecoveryAt = Date.now()
      try {
        contents.reload()
        reportElectronProcessEvent('renderer-recovery-requested', {
          reason: recoveryReason,
        })
      } catch (error) {
        reportElectronProcessEvent('renderer-recovery-failed', {
          reason: recoveryReason,
          message: error instanceof Error ? error.message : String(error),
        }, 'error')
      }
    }, delay)
    reportElectronProcessEvent('renderer-recovery-scheduled', {
      reason,
      delay_ms: delay,
    })
  }

  contents.on('render-process-gone', (_event, details) => {
    reportElectronProcessEvent('render-process-gone', {
      reason: details.reason,
      exit_code: details.exitCode,
    }, 'error')
    if (!isRecoverableRendererFailure(details.reason)) {
      return
    }
    scheduleRecovery(details.reason)
  })
  contents.on('unresponsive', () => {
    reportElectronProcessEvent('renderer-unresponsive', {}, 'warn')
  })
  contents.on('responsive', () => {
    reportElectronProcessEvent('renderer-responsive', {})
  })
  contents.once('destroyed', disposeRecovery)
  target.once('closed', disposeRecovery)
}

// 个别显卡驱动异常时允许显式进入软件渲染安全模式，默认继续保留硬件加速性能。
if (process.env.TERMOUS_DISABLE_GPU === '1') {
  app.disableHardwareAcceleration()
}
startLocalCrashReporter()

app.on('child-process-gone', (_event, details) => {
  reportElectronProcessEvent('child-process-gone', {
    type: details.type,
    reason: details.reason,
    exit_code: details.exitCode,
    service_name: details.serviceName,
    system_error_code: details.systemErrorCode,
    name: details.name,
  }, 'error')
})

function emitPortabilityProgress(sender: WebContents, progress: DataPortabilityProgress) {
  if (!sender.isDestroyed()) {
    sender.send('portability:progress', progress)
  }
}

function validateBackupPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.trim() === '' || Buffer.byteLength(password, 'utf8') > BACKUP_PASSWORD_MAX_BYTES) {
    throw new Error('备份密码不能为空且不能超过 1024 字节')
  }
}

function pruneBackupSelections(ownerId?: number) {
  const now = Date.now()
  for (const [id, selection] of pendingBackupSelections) {
    if (selection.expiresAt <= now || selection.ownerId === ownerId) {
      pendingBackupSelections.delete(id)
    }
  }
}

async function portabilityResponseError(response: Response) {
  try {
    const body = await response.json() as { error?: { message?: string } }
    if (body.error?.message) {
      return new Error(body.error.message)
    }
  } catch {
    // 非 JSON 错误响应统一使用通用消息。
  }
  return new Error(`数据操作失败（${response.status}）`)
}

async function writeFileChunk(handle: Awaited<ReturnType<typeof open>>, value: Uint8Array) {
  let offset = 0
  while (offset < value.byteLength) {
    const result = await handle.write(value, offset, value.byteLength - offset)
    if (result.bytesWritten <= 0) {
      throw new Error('写入备份文件失败')
    }
    offset += result.bytesWritten
  }
}

function sshKeyFileError(code: string) {
  return new SSHKeyFileOperationError(code)
}

function normalizeSSHKeyFileError(error: unknown, fallback: string) {
  if (error instanceof SSHKeyFileOperationError) {
    return error
  }
  if ((error as NodeJS.ErrnoException | undefined)?.code === 'EEXIST') {
    return sshKeyFileError('ssh_key_file_conflict')
  }
  return sshKeyFileError(fallback)
}

function isTrustedRendererURL(url: string) {
  try {
    const actual = new URL(url)
    if (VITE_DEV_SERVER_URL) {
      return actual.origin === new URL(VITE_DEV_SERVER_URL).origin
    }
    actual.hash = ''
    actual.search = ''
    return actual.href === pathToFileURL(path.join(RENDERER_DIST, 'index.html')).href
  } catch {
    return false
  }
}

function isTrustedMainIPCEvent(event: IpcMainInvokeEvent | IpcMainEvent) {
  const target = win
  const senderWindow = BrowserWindow.fromWebContents(event.sender)
  const senderFrame = event.senderFrame
  return Boolean(
    target
    && !target.isDestroyed()
    && senderWindow === target
    && senderFrame
    && senderFrame === event.sender.mainFrame
    && isTrustedRendererURL(senderFrame.url)
  )
}

function trustedIPCWindow(event: IpcMainInvokeEvent) {
  const target = win
  if (
    !target ||
    !isTrustedMainIPCEvent(event)
  ) {
    throw sshKeyFileError('ssh_key_ipc_sender_not_allowed')
  }
  return target
}

function validateSSHKeyText(value: unknown, field: 'private' | 'public') {
  if (typeof value !== 'string' || !/\S/.test(value)) {
    throw sshKeyFileError(`ssh_${field}_key_required`)
  }
  if (Buffer.byteLength(value, 'utf8') > SSH_KEY_FILE_MAX_BYTES) {
    throw sshKeyFileError(`ssh_${field}_key_too_large`)
  }
  return value
}

function normalizeSuggestedKeyName(value: unknown, fallback: string) {
  if (value !== undefined && typeof value !== 'string') {
    throw sshKeyFileError('ssh_key_file_name_invalid')
  }
  if (typeof value === 'string' && Buffer.byteLength(value, 'utf8') > SSH_KEY_FILE_NAME_MAX_BYTES) {
    throw sshKeyFileError('ssh_key_file_name_invalid')
  }
  const input = typeof value === 'string' ? value.trim() : ''
  const withoutControls = Array.from(input, (character) => {
    const codePoint = character.codePointAt(0) ?? 0
    return codePoint < 32 || codePoint === 127 ? '_' : character
  }).join('')
  const sanitized = withoutControls.replace(/[\\/:*?"<>|]/g, '_').replace(/[. ]+$/g, '')
  return sanitized && sanitized !== '.' && sanitized !== '..' ? sanitized : fallback
}

async function pathExists(targetPath: string) {
  try {
    await lstat(targetPath)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false
    }
    throw error
  }
}

async function assertSSHKeyTargetsAvailable(targetPaths: string[]) {
  for (const targetPath of targetPaths) {
    if (await pathExists(targetPath)) {
      throw sshKeyFileError('ssh_key_file_conflict')
    }
  }
}

async function writeSSHKeyPartialFile(targetPath: string, content: string, mode: number) {
  const partialPath = path.join(path.dirname(targetPath), `.${path.basename(targetPath)}.${randomUUID()}.partial`)
  const buffer = Buffer.from(content, 'utf8')
  let handle: Awaited<ReturnType<typeof open>> | null = null
  try {
    handle = await open(partialPath, 'wx', mode)
    await writeFileChunk(handle, buffer)
    await handle.sync()
    await handle.close()
    handle = null
    if (process.platform !== 'win32') {
      await chmod(partialPath, mode)
    }
    return partialPath
  } catch (error) {
    if (handle) {
      await handle.close().catch(() => undefined)
    }
    await rm(partialPath, { force: true }).catch(() => undefined)
    throw normalizeSSHKeyFileError(error, 'ssh_key_file_write_failed')
  } finally {
    buffer.fill(0)
  }
}

async function saveSSHKeyFile(targetPath: string, content: string, mode: number) {
  await assertSSHKeyTargetsAvailable([targetPath])
  let partialPath = await writeSSHKeyPartialFile(targetPath, content, mode)
  try {
    await assertSSHKeyTargetsAvailable([targetPath])
    await rename(partialPath, targetPath)
    partialPath = ''
  } catch (error) {
    if (partialPath) {
      await rm(partialPath, { force: true }).catch(() => undefined)
    }
    throw normalizeSSHKeyFileError(error, 'ssh_key_file_write_failed')
  }
}

async function saveSSHKeyPairFiles(privatePath: string, privateKey: string, publicKey: string) {
  const publicPath = `${privatePath}${SSH_PUBLIC_KEY_SUFFIX}`
  await assertSSHKeyTargetsAvailable([privatePath, publicPath])
  let privatePartialPath = ''
  let publicPartialPath = ''
  let privateCommitted = false
  let publicCommitted = false
  try {
    privatePartialPath = await writeSSHKeyPartialFile(privatePath, privateKey, 0o600)
    publicPartialPath = await writeSSHKeyPartialFile(publicPath, publicKey, 0o644)
    await assertSSHKeyTargetsAvailable([privatePath, publicPath])
    await rename(privatePartialPath, privatePath)
    privatePartialPath = ''
    privateCommitted = true
    await rename(publicPartialPath, publicPath)
    publicPartialPath = ''
    publicCommitted = true
    return publicPath
  } catch (error) {
    const cleanupTargets = [
      ...(privatePartialPath ? [privatePartialPath] : []),
      ...(publicPartialPath ? [publicPartialPath] : []),
      ...(privateCommitted ? [privatePath] : []),
      ...(publicCommitted ? [publicPath] : []),
    ]
    const cleanupResults = await Promise.allSettled(cleanupTargets.map((targetPath) => rm(targetPath, { force: true })))
    if (cleanupResults.some((result) => result.status === 'rejected')) {
      throw sshKeyFileError('ssh_key_pair_rollback_failed')
    }
    throw normalizeSSHKeyFileError(error, 'ssh_key_pair_write_failed')
  }
}

function isAppTheme(value: unknown): value is AppTheme {
  return value === 'dark' || value === 'light'
}

function readTrayLanguage(value: unknown, fallback: AppLanguage): AppLanguage {
  if (
    value
    && typeof value === 'object'
    && 'language' in value
    && value.language === 'en-US'
  ) {
    return 'en-US'
  }
  if (
    value
    && typeof value === 'object'
    && 'language' in value
    && value.language === 'zh-CN'
  ) {
    return 'zh-CN'
  }
  return fallback
}

function appearanceCachePath() {
  return path.join(app.getPath('userData'), APPEARANCE_CACHE_FILE)
}

function readCachedAppTheme(): AppTheme {
  try {
    const cached = JSON.parse(readFileSync(appearanceCachePath(), 'utf8')) as { theme?: unknown }
    if (isAppTheme(cached.theme)) {
      return cached.theme
    }
  } catch {
    // 缓存缺失或损坏时使用系统主题，后端设置加载后会重新同步。
  }
  return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
}

function writeCachedAppTheme(theme: AppTheme) {
  try {
    mkdirSync(path.dirname(appearanceCachePath()), { recursive: true })
    writeFileSync(appearanceCachePath(), JSON.stringify({ theme, language: appLanguage }), 'utf8')
    return true
  } catch {
    return false
  }
}

function isTrustedSplashIPCEvent(event: IpcMainEvent | IpcMainInvokeEvent) {
  const target = splashWin
  if (!target || target.isDestroyed() || event.sender !== target.webContents
    || event.senderFrame !== event.sender.mainFrame) return false
  try {
    const url = new URL(event.senderFrame.url)
    url.search = ''
    url.hash = ''
    return url.href === pathToFileURL(path.join(process.env.VITE_PUBLIC, 'startup.html')).href
  } catch {
    return false
  }
}

function readCachedAppLanguage(): AppLanguage {
  try {
    const cached = JSON.parse(readFileSync(appearanceCachePath(), 'utf8')) as { language?: unknown }
    if (cached.language === 'zh-CN' || cached.language === 'en-US') return cached.language
  } catch {
    // 旧缓存只有主题时，启动窗口暂用系统语言，工作区加载后会更新。
  }
  return app.getLocale().startsWith('zh') ? 'zh-CN' : 'en-US'
}

function createSplashWindow() {
  if (exitCoordinator.isApplicationExiting()) {
    return
  }
  if (splashWin && !splashWin.isDestroyed()) {
    return
  }
  if (splashUnavailable) return
  splashReadyForDisplay = false
  splashFocusRequested = false
  splashAcknowledged = false
  const target = new BrowserWindow({
    width: 400,
    height: 236,
    useContentSize: true,
    frame: false,
    show: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    closable: false,
    skipTaskbar: true,
    hasShadow: true,
    title: `${APP_NAME} Startup`,
    backgroundColor: appTheme === 'dark' ? '#181c24' : '#f7f8fa',
    webPreferences: {
      preload: path.join(__dirname, 'startup-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  splashWin = target
  target.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  target.webContents.on('will-navigate', (event) => event.preventDefault())
  target.webContents.on('preload-error', () => markSplashUnavailable(target, 'preload'))
  target.webContents.on('render-process-gone', () => markSplashUnavailable(target, 'renderer'))
  target.center()
  target.once('ready-to-show', () => {
    if (splashWin !== target || startupCompleted) {
      return
    }
    splashReadyForDisplay = true
    showSplashWindow()
  })
  target.webContents.once('did-finish-load', () => {
    if (splashWin === target) {
      applyStartupWindowState()
      if (!splashReadyForDisplay) {
        splashReadyForDisplay = true
        showSplashWindow()
      }
    }
  })
  target.on('closed', () => {
    if (splashWin === target) {
      splashWin = null
      startupPresentation.setWindowVisible(false)
      splashReadyForDisplay = false
      splashFocusRequested = false
    }
  })
  void target
    .loadFile(path.join(process.env.VITE_PUBLIC, 'startup.html'), { query: { theme: appTheme, locale: appLanguage } })
    .catch(() => {
      if (splashWin !== target) {
        return
      }
      markSplashUnavailable(target, 'load')
    })
}

function startupWindowState() {
  return { view: startupPresentation.getView(), theme: appTheme, locale: appLanguage }
}

function markSplashUnavailable(target: BrowserWindow, reason: string) {
  if (splashWin !== target) return
  reportElectronProcessEvent('startup-window-unavailable', { reason }, 'error')
  splashUnavailable = true
  closeSplashWindow()
  startupPresentation.skipPresentation()
  tryCompleteStartup()
}

function applyStartupWindowState() {
  const target = splashWin
  if (!target || target.isDestroyed() || target.webContents.isLoading()) {
    return
  }
  target.webContents.send('startup:changed', startupWindowState())
}

function onStartupPresentationChanged(view: StartupPresentationView) {
  applyStartupWindowState()
  const target = splashWin
  if (target && !target.isDestroyed()) {
    const expanded = view.phase === 'error' || view.attention !== null
      || Boolean(view.databases?.some((database) => database.status === 'failed'))
    const workArea = screen.getDisplayMatching(target.getBounds()).workArea
    const width = Math.min(expanded ? 560 : 400, workArea.width)
    const height = Math.min(view.phase === 'error' ? 420 : expanded ? 320 : 236, workArea.height)
    const current = target.getContentSize()
    if (current[0] !== width || current[1] !== height) {
      target.setContentSize(width, height)
      const bounds = target.getBounds()
      target.setPosition(
        Math.max(workArea.x, Math.min(bounds.x, workArea.x + workArea.width - bounds.width)),
        Math.max(workArea.y, Math.min(bounds.y, workArea.y + workArea.height - bounds.height)),
      )
    }
  }
  tryCompleteStartup()
}

function observeCoreStartup(snapshot: CoreStartupSnapshot) {
  if (snapshot.attemptId !== observedStartupAttempt) {
    observedStartupAttempt = snapshot.attemptId
    rendererStartupFailure = null
    if (startupCompleted) {
      startupCompleted = false
      startupReadyRequested = false
      splashUnavailable = false
      win?.hide()
      createSplashWindow()
    }
  }
  const target = win
  if (target && !target.isDestroyed()) target.webContents.send('core:status-changed', snapshot)
  refreshStartupPresentation(snapshot)
}

function refreshStartupPresentation(snapshot = coreProcess.getStartupStatus()) {
  startupPresentation.update(snapshot)
  startupPresentation.setFailure(rendererStartupFailure)
  startupPresentation.setWorkspaceReady(startupReadyRequested && mainWindowReady)
}

function showStartupFailure() {
  if (!coreProcess.getFatal() && !rendererStartupFailure) return false
  startupCompleted = false
  win?.hide()
  createSplashWindow()
  refreshStartupPresentation()
  showSplashWindow(true)
  tryCompleteStartup()
  return Boolean(splashWin || win)
}

function closeSplashWindow() {
  if (splashAcknowledgementTimer) {
    clearTimeout(splashAcknowledgementTimer)
    splashAcknowledgementTimer = null
  }
  if (splashWin && !splashWin.isDestroyed()) {
    splashWin.destroy()
  }
  splashWin = null
  startupPresentation.setWindowVisible(false)
  splashReadyForDisplay = false
  splashFocusRequested = false
}

function showSplashWindow(focus = false) {
  if (exitCoordinator.isApplicationExiting()) return
  const target = splashWin
  if (!target || target.isDestroyed() || startupCompleted) {
    return
  }
  if (focus) {
    splashFocusRequested = true
  }
  if (!splashReadyForDisplay) {
    return
  }
  target.show()
  startupPresentation.setWindowVisible(true)
  if (!splashAcknowledged && !splashAcknowledgementTimer) {
    // 页面脚本或 preload 加载失败时，不能永久等待无法发送的展示确认。
    splashAcknowledgementTimer = setTimeout(() => {
      splashAcknowledgementTimer = null
      if (!splashAcknowledged) markSplashUnavailable(target, 'acknowledgement_timeout')
    }, 5_000)
  }
  if (splashFocusRequested) {
    target.focus()
    splashFocusRequested = false
  }
  tryCompleteStartup()
}

function prepareApplicationExit() {
  notificationSubscription?.close()
  notificationRuntime?.close()
  notificationDisposeIPC?.()
  notificationDisposeIPC = null
  notificationRuntime = null
  notificationSubscription = null
  closeSplashWindow()
  trayController.destroy()
}

function askAppExit(prompt: AppExitPromptData) {
  return appExitPrompt?.ask(prompt) ?? showNativeExitPrompt(prompt)
}

async function shutdownAgentRuntimeAndCore(reason: CoreShutdownReason, source?: AppExitSource) {
  let coreStopped = false
  let runtimeShutdownStarted = false
  let intent: CodingAgentShutdownIntent | null = null
  const allowMinimizeToTray = source === 'main_window'
  const updateOrigin = reason === 'application_update' ? BrowserWindow.getFocusedWindow() : null
  const confirm = async (activity: CodingAgentExitActivity, activityChanged: boolean) => {
    const decision = await askAppExit({ kind: 'confirm', reason, allowMinimizeToTray, activity, activityChanged })
    if (decision === 'minimize_to_tray') {
      appExitPrompt?.dismiss()
      if (win && !win.isDestroyed()) win.hide()
    }
    return decision === 'confirm'
  }
  try {
    const config = coreProcess.getConfig()
    if (config.managed && !coreProcess.getFatal()) {
      while (!intent) {
        try {
          intent = await prepareCodingAgentShutdown(coreProcess.getConfig(), { confirmWhenIdle: allowMinimizeToTray, confirm })
          if (!intent) return false
        } catch (error) {
          reportElectronProcessEvent('coding-agent-shutdown-check-failed', {
            error_name: error instanceof Error ? error.name : 'UnknownError',
          }, 'warn')
          const decision = await askAppExit({ kind: 'check_failed', reason, allowMinimizeToTray: false })
          if (decision !== 'confirm') return false
        }
      }
    } else if (allowMinimizeToTray) {
      let activity = { active: 0, pending: 0 }
      if (coreProcess.getStartupStatus().phase === 'external') {
        // 开发终端拥有外部 Core 的生命周期，桌面退出只读取活动摘要。
        try {
          activity = await readCodingAgentExitActivity(config)
        } catch (error) {
          reportElectronProcessEvent('external-coding-agent-exit-summary-unavailable', {
            error_name: error instanceof Error ? error.name : 'UnknownError',
          }, 'warn')
        }
      }
      if (!await confirm(activity, false)) return false
    }
    runtimeShutdownStarted = true
    coreStopped = await performAgentRuntimeAndCoreShutdown(reason, intent?.renew)
    return coreStopped
  } finally {
    try {
      // 对话框或退出请求自身异常时也必须恢复 Worker，不能只处理布尔失败结果。
      if (!coreStopped) {
        if (intent) await intent.release().catch(() => reportElectronProcessEvent('coding-agent-shutdown-intent-release-failed', {}, 'warn'))
        if (runtimeShutdownStarted) await recoverAgentRuntimeAfterFailedShutdown(true)
      }
    } finally {
      appExitPrompt?.dismiss()
      if (!coreStopped && updateOrigin && !updateOrigin.isDestroyed() && updateOrigin.isVisible()) updateOrigin.focus()
    }
  }
}

async function showNativeExitPrompt(prompt: AppExitPromptData): Promise<AppExitDecision> {
  const english = appLanguage === 'en-US'
  const update = prompt.reason === 'application_update'
  let action: string
  let message: string
  let detail: string
  if (prompt.kind === 'check_failed') {
    action = english ? 'Retry' : '重试'
    message = english ? 'Could not check Coding Agent activity' : '无法核对 Coding Agent 状态'
    detail = english ? 'Termous is still running. Retry the check to continue.' : 'Termous 仍在运行。请重试检查。'
  } else if (prompt.kind === 'shutdown_failed') {
    action = english ? 'Discard unsaved changes and exit' : '放弃未保存修改并退出'
    message = english ? 'Unable to exit safely' : '暂时无法安全退出'
    detail = [english ? 'Some file changes may still be unsaved.' : '部分文件修改可能尚未保存。', prompt.detail].filter(Boolean).join('\n\n')
  } else {
    action = update ? (english ? 'Continue update' : '继续更新') : (english ? 'Exit and disconnect' : '退出并断开')
    message = update ? (english ? 'Continue installing the update?' : '继续安装更新？') : (english ? 'Close Termous?' : '关闭 Termous？')
    detail = english ? 'Connections will close. Transfers and port forwards may be interrupted.' : '退出将断开连接，传输和端口转发可能中断。'
    const { active, pending } = prompt.activity
    const activeSummary = english ? `${active} running ${active === 1 ? 'task' : 'tasks'}` : `${active} 个任务在运行`
    const pendingSummary = english ? `${pending} ${pending === 1 ? 'request' : 'requests'} awaiting a response` : `${pending} 项待答或待确认`
    const activity = [active > 0 && activeSummary, pending > 0 && pendingSummary].filter(Boolean).join(english ? ' and ' : '，')
    if (activity) {
      const prefix = prompt.activityChanged
        ? (english ? 'Coding Agent activity changed. It now has ' : 'Coding Agent 状态已更新，当前有 ')
        : (english ? 'Coding Agent has ' : 'Coding Agent 有 ')
      detail += `\n\n${prefix}${activity}${english ? '.' : '。'}`
    }
  }
  const options: Electron.MessageBoxOptions = {
    type: 'warning', title: APP_NAME, message, detail, buttons: [english ? 'Cancel' : '取消', action],
    defaultId: 0, cancelId: 0, noLink: true,
  }
  const owner = BrowserWindow.getFocusedWindow()
  const { response } = owner && !owner.isDestroyed()
    ? await dialog.showMessageBox(owner, options)
    : await dialog.showMessageBox(options)
  if (response !== 1) return 'cancel'
  return prompt.kind === 'shutdown_failed' ? 'discard' : 'confirm'
}

async function performAgentRuntimeAndCoreShutdown(reason: CoreShutdownReason, renewCodingIntent?: () => Promise<void>) {
  await skillInstaller.suspend()
  let agentRuntimeStopped = await terminalCompletionRuntime.stop()
  try {
    await shutdownAgentServices(agentSupervisor, integrationHost)
  } catch (error) {
    agentRuntimeStopped = false
    reportElectronProcessEvent('agent-runtime-shutdown-failed', {
      error_name: error instanceof Error ? error.name : 'UnknownError',
    }, 'error')
  }
  if (!agentRuntimeStopped && reason === 'application_update') {
    return false
  }
  await renewCodingIntent?.()
  let coreStopped = await coreProcess.shutdownGracefully(reason)
  while (!coreStopped && reason === 'frontend_exit') {
    const choice = await askAppExit({
      kind: 'shutdown_failed', reason, allowMinimizeToTray: false, detail: coreProcess.getShutdownFailure(),
    })
    if (choice === 'cancel') break
    await renewCodingIntent?.()
    coreStopped = await coreProcess.shutdownGracefully(reason, choice === 'discard')
  }
  return coreStopped
}

async function recoverAgentRuntimeAfterFailedShutdown(exitWasBlocked = false) {
  if (!exitWasBlocked && exitCoordinator.isApplicationExiting()) return
  skillInstaller.resume()
  terminalCompletionRuntime.resume()
  const status = await agentSupervisor.initialize()
  if (status.state === 'offline') {
    reportElectronProcessEvent('agent-runtime-recovery-failed', {
      error_code: status.error_code ?? 'AGENT_RUNTIME_UNAVAILABLE',
    }, 'error')
  }
}

async function restartCoreAfterRestore() {
  if (!await terminalCompletionRuntime.stop()) {
    terminalCompletionRuntime.resume()
    throw new Error('TERMINAL_AI_WORKER_TERMINATION_TIMEOUT')
  }
  try {
    await shutdownAgentServices(agentSupervisor, integrationHost)
  } catch (error) {
    reportElectronProcessEvent('agent-runtime-restore-shutdown-failed', {
      error_name: error instanceof Error ? error.name : 'UnknownError',
    }, 'error')
    await recoverAgentRuntimeAfterFailedShutdown()
    throw error
  }
  try {
    return await coreProcess.restartAfterRestore()
  } finally {
    if (!exitCoordinator.isApplicationExiting() && !coreProcess.getFatal()) {
      await agentSupervisor.initialize()
      terminalCompletionRuntime.resume()
    }
  }
}

async function recoverApplicationAfterFailedUpdateInstall(canResume: () => Promise<boolean>) {
  await coreProcess.recoverAfterFailedUpdateInstall()
  if (!await canResume()) return false
  await agentSupervisor.initialize()
  if (!await canResume()) return false
  skillInstaller.resume()
  terminalCompletionRuntime.resume()
  trayController.initialize()
  await initializeNotifications()
  if (!await canResume()) return false
  if (win && !win.isDestroyed()) {
    win.webContents.reload()
  }
  return true
}

function closeAllApplicationWindows() {
  updateRuntime?.closeWindow()
  closeSplashWindow()
  const target = win
  if (target && !target.isDestroyed()) {
    target.close()
  }
  for (const openWindow of BrowserWindow.getAllWindows()) {
    if (!openWindow.isDestroyed()) {
      openWindow.destroy()
    }
  }
}

function revealMainWindow() {
  if (exitCoordinator.isApplicationExiting() || !win || win.isDestroyed()) {
    return
  }
  if (win.isMinimized()) {
    win.restore()
  }
  win.show()
  win.focus()
}

function tryCompleteStartup() {
  if (startupCompleted || exitCoordinator.isApplicationExiting()) {
    return
  }
  const failed = Boolean(coreProcess.getStartupStatus().failure || rendererStartupFailure)
  // 启动窗加载失败才交由主窗口展示错误；renderer ready 不能代表 Core 启动成功。
  if (failed) {
    if (splashUnavailable && mainWindowReady) {
      startupCompleted = true
      revealMainWindow()
    }
    return
  }
  if (startupPresentation.getView().canComplete && startupReadyRequested && mainWindowReady) {
    startupCompleted = true
    revealMainWindow()
    closeSplashWindow()
    updateRuntime?.notifyStartupReady()
  }
}

function isAppDebugMode() {
  if (VITE_DEV_SERVER_URL) {
    return true
  }
  const candidates = [
    path.join(process.cwd(), WEB_DEBUG_FILE),
    path.join(path.dirname(process.execPath), WEB_DEBUG_FILE),
    path.join(process.env.APP_ROOT, WEB_DEBUG_FILE),
  ]
  return Array.from(new Set(candidates)).some((candidate) => existsSync(candidate))
}

function openDevTools(target: BrowserWindow) {
  if (!target.webContents.isDevToolsOpened()) {
    target.webContents.openDevTools({ mode: 'detach' })
  }
}

function registerDevToolsShortcut(target: BrowserWindow) {
  let firstFAt = 0
  target.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.isAutoRepeat) {
      return
    }
    const isDevToolsChord = input.control && input.shift && input.alt && input.key.toLowerCase() === 'f'
    if (!isDevToolsChord) {
      firstFAt = 0
      return
    }
    event.preventDefault()
    const now = Date.now()
    if (now - firstFAt <= DEVTOOLS_CHORD_WINDOW_MS) {
      firstFAt = 0
      openDevTools(target)
      return
    }
    firstFAt = now
  })
}

function createWindow() {
  if (exitCoordinator.isApplicationExiting()) {
    return
  }
  mainWindowReady = false
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1180,
    minHeight: 760,
    useContentSize: true,
    ...windowChrome(process.platform),
    autoHideMenuBar: true,
    backgroundColor: appTheme === 'dark' ? '#0f1116' : '#f4f5f7',
    title: APP_NAME,
    icon: APP_ICON,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      additionalArguments: isAppDebugMode() ? [appDebugModeArgument] : [],
    },
  })
  registerDevToolsShortcut(win)
  // 页面标题不能覆盖开发壳的系统窗口名称，两个环境在任务栏中保持可辨认。
  win.on('page-title-updated', event => event.preventDefault())
  registerRendererHealth(win)
  updateRuntime?.bindMainWindow(win)

  win.once('ready-to-show', () => {
    mainWindowReady = true
    startupPresentation.setWorkspaceReady(startupReadyRequested)
    if (startupCompleted) {
      revealMainWindow()
    } else {
      tryCompleteStartup()
    }
    if (win && isAppDebugMode()) {
      openDevTools(win)
    }
    const fatal = coreProcess.getFatal()
    if (fatal) {
      win?.webContents.send('core:fatal', fatal)
    }
  })
  win.on('close', (event) => {
    if (exitCoordinator.canCloseWindow('main')) {
      return
    }
    event.preventDefault()
    requestMainWindowClose()
  })
  win.on('closed', () => {
    win = null
    mainWindowReady = false
  })
  win.on('maximize', () => {
    win?.webContents.send('window:maximize-state', true)
  })
  win.on('unmaximize', () => {
    win?.webContents.send('window:maximize-state', false)
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    void openExternalUrl(url, (targetUrl) => shell.openExternal(targetUrl))
    return { action: 'deny' }
  })

  win.webContents.on('will-navigate', (event, url) => {
    const target = new URL(url)
    const allowed = VITE_DEV_SERVER_URL
      ? target.origin === new URL(VITE_DEV_SERVER_URL).origin
      : target.href === pathToFileURL(path.join(RENDERER_DIST, 'index.html')).href
    if (!allowed) {
      event.preventDefault()
    }
  })

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(RENDERER_DIST, 'index.html'))
  }
}

function showMainWindow() {
  if (exitCoordinator.isApplicationExiting()) {
    return
  }
  if (!startupCompleted) {
    if (splashWin && !splashWin.isDestroyed()) {
      showSplashWindow(true)
    }
    return
  }
  if (!win || win.isDestroyed()) {
    createWindow()
  }
  revealMainWindow()
}

async function quitFromTray() {
  await exitCoordinator.requestApplicationExit('tray')
}

function requestMainWindowClose() {
  if (!win || win.isDestroyed()) return false
  if (exitCoordinator.isApplicationExiting()) return true
  if (appExitPrompt?.closeBehavior() === 'minimize_to_tray') {
    win.hide()
  } else {
    void exitCoordinator.requestApplicationExit('main_window')
  }
  return true
}

function registerWindowControls() {
  const currentWindow = () => BrowserWindow.getFocusedWindow() ?? win
  ipcMain.handle('window:minimize', () => {
    const focused = currentWindow()
    if (!focused) return false
    focused.minimize()
    return true
  })
  ipcMain.handle('window:toggle-maximize', () => {
    const focused = currentWindow()
    if (!focused) return false
    if (focused.isMaximized()) {
      focused.unmaximize()
      return false
    }
    focused.maximize()
    return true
  })
  ipcMain.handle('window:request-close', (event) => isTrustedMainIPCEvent(event) && requestMainWindowClose())
  ipcMain.handle('window:confirm-close', async (event) => {
    if (!isTrustedMainIPCEvent(event)) return false
    return (await exitCoordinator.requestApplicationExit('diagnostics')).coreStopped
  })
  ipcMain.handle('window:is-maximized', () => currentWindow()?.isMaximized() ?? false)
}

function registerCoreProcessControls() {
  const owner = createCommandWindowOwner(() => reportElectronProcessEvent('command_window_cleanup_failed', {}, 'warn'))
  ipcMain.handle('core:get-config', async event => {
    if (!isTrustedMainIPCEvent(event)) throw new Error('CORE_CONFIG_SENDER_INVALID')
    const config = await coreProcess.initialize()
    if (event.sender.isDestroyed() || !isTrustedMainIPCEvent(event)) throw new Error('CORE_CONFIG_SENDER_INVALID')
    return { ...config, commandWindowId: owner(event.sender, config) }
  })
  ipcMain.handle('core:status', () => coreProcess.status())
  ipcMain.handle('core:get-fatal', () => coreProcess.getFatal())
  ipcMain.handle('desktop-workflow:grant-foreground', event => isTrustedMainIPCEvent(event) && coreProcess.grantWorkflowForeground())
  coreProcess.onStatusChanged(observeCoreStartup)
  refreshStartupPresentation()
}

function registerAgentRuntimeControls() {
  void skillInstaller.recover().catch(() => reportElectronProcessEvent('skills-install-recovery-failed', {}, 'warn'))
  registerSkillInstallIPC({
    ipcMain,
    isTrustedSender: isTrustedMainIPCEvent,
    installer: skillInstaller,
    manage: { installer: skillInstaller, resolveSession: createSessionSkillTarget(() => coreProcess.initialize(), () => app.getPath('home')) },
    pickDirectory: async (event) => {
      const target = BrowserWindow.fromWebContents(event.sender)
      if (!target || target.isDestroyed()) return null
      const result = await dialog.showOpenDialog(target, {
        defaultPath: app.getPath('home'),
        properties: ['openDirectory', 'createDirectory'],
      })
      return result.canceled ? null : result.filePaths[0] ?? null
    },
  })
  registerTerminalCompletionIPC({ ipcMain, runtime: terminalCompletionRuntime, isTrustedSender: isTrustedMainIPCEvent })
  registerIntegrationIPC({ ipcMain, host: integrationHost, isTrustedSender: isTrustedMainIPCEvent,
    source: id => integrationHost.source(id) })
  registerAgentRuntimeIPC({
    ipcMain,
    isTrustedSender: isTrustedMainIPCEvent,
    supervisor: agentSupervisor,
    sendStatus: (status) => {
      const target = win
      if (target && !target.isDestroyed()) {
        target.webContents.send('agent-runtime:status', status)
      }
    },
  })
}

function registerStartupControls() {
  const dispose = registerStartupIPC({
    ipcMain,
    clipboard,
    isTrustedSplash: isTrustedSplashIPCEvent,
    isTrustedMain: isTrustedMainIPCEvent,
    getState: startupWindowState,
    presented: (acknowledgement) => {
      const view = startupPresentation.getView()
      if (view.attemptId !== acknowledgement.attemptId || view.presentationId !== acknowledgement.presentationId) return
      splashAcknowledged = true
      if (splashAcknowledgementTimer) {
        clearTimeout(splashAcknowledgementTimer)
        splashAcknowledgementTimer = null
      }
      startupPresentation.presented(acknowledgement)
    },
    diagnostics: () => formatStartupDiagnostics({
      snapshot: coreProcess.getStartupStatus(),
      fatal: coreProcess.getFatal() ?? rendererStartupFailure,
      appVersion: app.getVersion(),
      logDirectory: app.getPath('logs'),
    }),
    openLogs: async () => {
      const logDirectory = app.getPath('logs')
      mkdirSync(logDirectory, { recursive: true })
      const error = await shell.openPath(logDirectory)
      if (error) throw new Error('diagnostics_open_logs_failed')
    },
    exit: () => exitCoordinator.requestApplicationExit('diagnostics'),
  })
  app.once('will-quit', dispose)
  ipcMain.handle('startup:ready', (event, result?: unknown) => {
    if (!isTrustedMainIPCEvent(event)) return false
    const value = result && typeof result === 'object'
      ? result as { attemptId?: unknown; failed?: unknown; message?: unknown } : null
    if (value?.attemptId !== undefined && value.attemptId !== coreProcess.getStartupStatus().attemptId) return false
    if (value?.failed === true && !coreProcess.getFatal()) {
      rendererStartupFailure = {
        code: 'LOCAL_API_UNAVAILABLE',
        title: '工作区初始化失败',
        message: '无法完成工作区初始化，请查看日志了解具体原因。',
        ...(typeof value.message === 'string' && value.message.trim()
          ? { details: sanitizeCoreStartupText(value.message) } : {}),
      }
    }
    startupReadyRequested = true
    refreshStartupPresentation()
    tryCompleteStartup()
    return true
  })
}

function registerAppearanceControls() {
  ipcMain.handle('appearance:set-theme', (_event, theme: unknown) => {
    if (!isAppTheme(theme)) {
      return false
    }
    appTheme = theme
    nativeTheme.themeSource = theme
    if (splashWin && !splashWin.isDestroyed()) {
      splashWin.setBackgroundColor(theme === 'dark' ? '#181c24' : '#f7f8fa')
    }
    if (win && !win.isDestroyed()) {
      win.setBackgroundColor(theme === 'dark' ? '#0f1116' : '#f4f5f7')
    }
    updateRuntime?.updateAppearance(theme, appLanguage)
    remoteControlRuntime?.updateAppearance()
    applyStartupWindowState()
    return writeCachedAppTheme(theme)
  })
}

function registerTrayControls() {
  ipcMain.handle('tray:update-state', (_event, state: unknown) => {
    trayController.updateState(state ?? {})
    const nextLanguage = readTrayLanguage(state, appLanguage)
    if (nextLanguage !== appLanguage) {
      appLanguage = nextLanguage
      writeCachedAppTheme(appTheme)
      applyStartupWindowState()
    }
    updateRuntime?.updateAppearance(appTheme, appLanguage)
    remoteControlRuntime?.updateAppearance()
    return true
  })
}

function registerApplicationBuildControls() {
  ipcMain.handle('app:get-build-info', async (event) => {
    if (!isTrustedMainIPCEvent(event)) {
      throw new Error('app_build_info_sender_not_allowed')
    }
    return readApplicationBuildInfo()
  })
}

function registerExternalNavigationControls() {
  ipcMain.handle('external:open-url', async (event, url: unknown): Promise<ExternalUrlOpenResult> => {
    if (!isTrustedMainIPCEvent(event)) {
      return { ok: false, error: 'external_url_sender_not_allowed' }
    }
    return openExternalUrl(url, (targetUrl) => shell.openExternal(targetUrl))
  })
}

async function readApplicationBuildInfo() {
  const snapshot = updateRuntime?.getSnapshot()
  let coreVersion: string | null = null
  try {
    coreVersion = await coreProcess.getRuntimeVersion()
  } catch (error) {
    reportElectronProcessEvent('app-build-info-core-version-failed', {
      message: error instanceof Error ? error.name : 'UnknownError',
    }, 'warn')
  }
  return {
    product_name: APP_NAME,
    version: app.getVersion(),
    core_version: coreVersion,
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
    channel: desktopChannel,
    update_supported: Boolean(snapshot && snapshot.phase !== 'unsupported'),
    update_support_reason: snapshot?.support_reason
      ?? (updateRuntime ? null : 'update_runtime_unavailable'),
  }
}

async function readUpdateWindowApplicationInfo() {
  return {
    product_name: APP_NAME,
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    packaged: app.isPackaged,
    channel: desktopChannel,
  }
}

async function currentUpdateOrigin() {
  const core = new RemoteCore(() => coreProcess.initialize())
  try {
    return cloudOrigin(await core.request('/cloud/status'))
  } catch {
    throw new UpdateOperationError('UPDATE_CHECK_FAILED', '暂时无法获取云服务地址', true)
  }
}

function createApplicationUpdateEngine(): UpdateEngine {
  try {
    if (desktopChannel === 'production') return createReleaseEngine(
      currentUpdateOrigin, app.getPath('userData'), () => appLanguage,
      code => reportElectronProcessEvent('update_install_launch_failed', { code }, 'error'),
      async url => {
        const result = await openExternalUrl(url, target => shell.openExternal(target))
        if (!result.ok) throw new UpdateOperationError('UPDATE_DOWNLOAD_FAILED', '无法打开下载地址', true)
      },
    )
  } catch (error) {
    reportElectronProcessEvent('update-engine-initialize-failed', {
      message: error instanceof Error ? error.name : 'UnknownError',
    }, 'error')
  }
  const unavailable = () => Promise.reject(new UpdateOperationError(
    'UPDATE_UNSUPPORTED',
    '当前安装环境不支持应用内更新',
    false,
  ))
  let currentVersion = '0.0.0'
  try {
    currentVersion = app.getVersion() || currentVersion
  } catch {
    // 关于窗口仍需可用，无法读取版本时使用稳定占位版本。
  }
  return {
    currentVersion,
    support: {
      supported: false,
      reason: desktopChannel === 'development' ? 'development' : 'update_engine_unavailable',
    },
    checkForUpdates: unavailable,
    downloadUpdate: unavailable,
    cancelDownload: unavailable,
    installUpdate: unavailable,
  }
}

function registerFilePickers() {
  const currentWindow = () => BrowserWindow.getFocusedWindow() ?? win
  ipcMain.handle('files:pick-paths', async (_event, options?: { mode?: string; multiple?: boolean }) => {
    const properties: Array<'openFile' | 'openDirectory' | 'multiSelections'> = []
    const mode = options?.mode ?? 'files'
    if (mode === 'directories') {
      properties.push('openDirectory')
    } else if (mode === 'files-and-directories') {
      properties.push('openFile', 'openDirectory')
    } else {
      properties.push('openFile')
    }
    if (options?.multiple !== false) {
      properties.push('multiSelections')
    }
    const focused = currentWindow()
    const result = focused
      ? await dialog.showOpenDialog(focused, { properties })
      : await dialog.showOpenDialog({ properties })
    if (result.canceled) {
      return []
    }
    return result.filePaths
  })
  ipcMain.handle('files:open-directory', async (_event, localPath?: string) => {
    if (typeof localPath !== 'string' || localPath.trim() === '') {
      return { ok: false, error: 'invalid_directory' }
    }
    const targetPath = localPath.trim()
    if (!existsSync(targetPath)) {
      return { ok: false, error: 'directory_not_found' }
    }
    try {
      const targetStat = statSync(targetPath)
      const directoryPath = targetStat.isDirectory() ? targetPath : path.dirname(targetPath)
      if (!existsSync(directoryPath) || !statSync(directoryPath).isDirectory()) {
        return { ok: false, error: 'directory_not_found' }
      }
      const error = await shell.openPath(directoryPath)
      return { ok: !error, error }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : 'open_directory_failed' }
    }
  })
}

function registerSSHKeyFileControls() {
  ipcMain.handle('ssh-keys:select-private-key', async (event) => {
    const target = trustedIPCWindow(event)
    const selected = await dialog.showOpenDialog(target, {
      title: '导入 SSH 私钥',
      filters: [
        { name: 'SSH Private Key', extensions: ['pem', 'key', 'ppk'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['openFile'],
    })
    if (selected.canceled || selected.filePaths.length !== 1) {
      return { canceled: true }
    }
    const sourcePath = selected.filePaths[0]
    let handle: Awaited<ReturnType<typeof open>> | null = null
    let content: Buffer | null = null
    try {
      handle = await open(sourcePath, 'r')
      const sourceStat = await handle.stat()
      if (!sourceStat.isFile()) {
        throw sshKeyFileError('ssh_private_key_not_regular_file')
      }
      if (sourceStat.size <= 0) {
        throw sshKeyFileError('ssh_private_key_empty')
      }
      if (sourceStat.size > SSH_KEY_FILE_MAX_BYTES) {
        throw sshKeyFileError('ssh_private_key_too_large')
      }
      content = await handle.readFile()
      if (content.byteLength <= 0 || content.byteLength > SSH_KEY_FILE_MAX_BYTES) {
        throw sshKeyFileError(content.byteLength <= 0 ? 'ssh_private_key_empty' : 'ssh_private_key_too_large')
      }
      return {
        canceled: false,
        file_name: path.basename(sourcePath),
        private_key: content.toString('utf8'),
      }
    } catch (error) {
      throw normalizeSSHKeyFileError(error, 'ssh_private_key_read_failed')
    } finally {
      if (handle) {
        await handle.close().catch(() => undefined)
      }
      content?.fill(0)
    }
  })

  ipcMain.handle('ssh-keys:save-public-key', async (event, input: SSHKeyFileContentInput) => {
    const target = trustedIPCWindow(event)
    if (!input || typeof input !== 'object') {
      throw sshKeyFileError('ssh_public_key_save_input_invalid')
    }
    const content = validateSSHKeyText(input.content, 'public')
    const baseName = normalizeSuggestedKeyName(input.suggestedName, 'id_ssh')
    const suggestedName = baseName.toLowerCase().endsWith(SSH_PUBLIC_KEY_SUFFIX)
      ? baseName
      : `${baseName}${SSH_PUBLIC_KEY_SUFFIX}`
    const selected = await dialog.showSaveDialog(target, {
      title: '保存 SSH 公钥',
      defaultPath: suggestedName,
      filters: [{ name: 'SSH Public Key', extensions: ['pub'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    })
    if (selected.canceled || !selected.filePath) {
      return { canceled: true }
    }
    await saveSSHKeyFile(selected.filePath, content, 0o644)
    return { canceled: false, file_name: path.basename(selected.filePath) }
  })

  ipcMain.handle('ssh-keys:save-key-pair', async (event, input: SSHKeyPairFileInput) => {
    const target = trustedIPCWindow(event)
    if (!input || typeof input !== 'object') {
      throw sshKeyFileError('ssh_key_pair_save_input_invalid')
    }
    const privateKey = validateSSHKeyText(input.privateKey, 'private')
    const publicKey = validateSSHKeyText(input.publicKey, 'public')
    const suggestedName = normalizeSuggestedKeyName(input.suggestedName, 'id_ssh')
    const selected = await dialog.showSaveDialog(target, {
      title: '保存 SSH 密钥对',
      defaultPath: suggestedName,
      filters: [{ name: 'SSH Private Key', extensions: ['pem', 'key'] }],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    })
    if (selected.canceled || !selected.filePath) {
      return { canceled: true }
    }
    const publicPath = await saveSSHKeyPairFiles(selected.filePath, privateKey, publicKey)
    return {
      canceled: false,
      file_name: path.basename(selected.filePath),
      public_file_name: path.basename(publicPath),
    }
  })
}

function registerDataPortabilityControls() {
  const currentWindow = () => BrowserWindow.getFocusedWindow() ?? win
  ipcMain.handle('portability:export', async (event, password: unknown) => {
    validateBackupPassword(password)
    emitPortabilityProgress(event.sender, { operation: 'export', phase: 'selecting' })
    const focused = currentWindow()
    const options = {
      title: '导出 Termous 数据',
      defaultPath: `${randomUUID()}${BACKUP_EXTENSION}`,
      filters: [{ name: 'Termous Backup', extensions: ['tobp'] }],
      properties: ['showOverwriteConfirmation' as const],
    }
    const selected = focused ? await dialog.showSaveDialog(focused, options) : await dialog.showSaveDialog(options)
    if (selected.canceled || !selected.filePath) {
      return { canceled: true }
    }
    const finalPath = selected.filePath.toLowerCase().endsWith(BACKUP_EXTENSION)
      ? selected.filePath
      : `${selected.filePath}${BACKUP_EXTENSION}`
    const partialPath = `${finalPath}.partial`
    const config = await coreProcess.initialize()
    let handle: Awaited<ReturnType<typeof open>> | null = null
    try {
      await rm(partialPath, { force: true })
      handle = await open(partialPath, 'wx', 0o600)
      const response = await fetch(new URL('/api/v1/data-portability/exports', config.apiBaseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.apiToken ? { 'X-Termous-Token': config.apiToken } : {}),
        },
        body: JSON.stringify({ password }),
      })
      if (!response.ok) {
        throw await portabilityResponseError(response)
      }
      if (!response.body) {
        throw new Error('备份导出流不可用')
      }
      const totalHeader = Number(response.headers.get('content-length') ?? 0)
      const totalBytes = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : undefined
      const reader = response.body.getReader()
      let transferredBytes = 0
      let chunk = await reader.read()
      while (!chunk.done) {
        await writeFileChunk(handle, chunk.value)
        transferredBytes += chunk.value.byteLength
        emitPortabilityProgress(event.sender, {
          operation: 'export', phase: 'transferring', transferred_bytes: transferredBytes, total_bytes: totalBytes,
        })
        chunk = await reader.read()
      }
      emitPortabilityProgress(event.sender, {
        operation: 'export', phase: 'finalizing', transferred_bytes: transferredBytes, total_bytes: totalBytes,
      })
      await handle.sync()
      await handle.close()
      handle = null
      await rename(partialPath, finalPath)
      emitPortabilityProgress(event.sender, {
        operation: 'export', phase: 'complete', transferred_bytes: transferredBytes, total_bytes: transferredBytes,
      })
      return { canceled: false, file_name: path.basename(finalPath) }
    } catch (error) {
      if (handle) {
        await handle.close().catch(() => undefined)
      }
      await rm(partialPath, { force: true }).catch(() => undefined)
      throw error
    }
  })

  ipcMain.handle('portability:select-import', async (event) => {
    pruneBackupSelections(event.sender.id)
    const focused = currentWindow()
    const options = {
      title: '导入 Termous 数据',
      filters: [{ name: 'Termous Backup', extensions: ['tobp'] }],
      properties: ['openFile' as const],
    }
    const selected = focused ? await dialog.showOpenDialog(focused, options) : await dialog.showOpenDialog(options)
    if (selected.canceled || selected.filePaths.length !== 1) {
      return { canceled: true }
    }
    const sourcePath = selected.filePaths[0]
    if (!sourcePath.toLowerCase().endsWith(BACKUP_EXTENSION)) {
      throw new Error('请选择 Termous 备份文件')
    }
    const sourceStat = await stat(sourcePath)
    if (!sourceStat.isFile() || sourceStat.size <= 0 || sourceStat.size > BACKUP_MAX_BYTES) {
      throw new Error('备份文件不可用')
    }
    const selection: PendingBackupSelection = {
      id: randomUUID(),
      ownerId: event.sender.id,
      sourcePath,
      fileName: path.basename(sourcePath),
      sizeBytes: sourceStat.size,
      expiresAt: Date.now() + BACKUP_SELECTION_TTL_MS,
    }
    pendingBackupSelections.set(selection.id, selection)
    return {
      canceled: false,
      selection_id: selection.id,
      file_name: selection.fileName,
      size_bytes: selection.sizeBytes,
    }
  })

  ipcMain.handle('portability:inspect', async (event, selectionId: unknown, password: unknown) => {
    validateBackupPassword(password)
    if (typeof selectionId !== 'string' || selectionId.trim() === '') {
      throw new Error('备份文件选择已失效')
    }
    const selection = pendingBackupSelections.get(selectionId)
    if (!selection || selection.ownerId !== event.sender.id || selection.expiresAt <= Date.now()) {
      pendingBackupSelections.delete(selectionId)
      throw new Error('备份文件选择已失效')
    }
    const sourcePath = selection.sourcePath
    const sourceStat = await stat(sourcePath)
    if (!sourceStat.isFile() || sourceStat.size !== selection.sizeBytes || sourceStat.size <= 0 || sourceStat.size > BACKUP_MAX_BYTES) {
      pendingBackupSelections.delete(selectionId)
      throw new Error('备份文件已发生变化')
    }
    emitPortabilityProgress(event.sender, { operation: 'import', phase: 'transferring', transferred_bytes: 0, total_bytes: sourceStat.size })
    const boundary = `----termous-${randomBytes(18).toString('hex')}`
    const prefix = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="password"\r\n\r\n${password}\r\n` +
      `--${boundary}\r\nContent-Disposition: form-data; name="backup"; filename="backup.tobp"\r\n` +
      `Content-Type: application/vnd.termous.backup\r\n\r\n`,
      'utf8',
    )
    const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
    const totalLength = prefix.byteLength + sourceStat.size + suffix.byteLength
    const config = await coreProcess.initialize()
    const upload = async function* () {
      yield prefix
      let transferredBytes = 0
      for await (const chunk of createReadStream(sourcePath)) {
        const value = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        transferredBytes += value.byteLength
        emitPortabilityProgress(event.sender, {
          operation: 'import', phase: 'transferring', transferred_bytes: transferredBytes, total_bytes: sourceStat.size,
        })
        yield value
      }
      yield suffix
    }
    try {
      const request = {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': String(totalLength),
          ...(config.apiToken ? { 'X-Termous-Token': config.apiToken } : {}),
        },
        body: Readable.from(upload()) as unknown as BodyInit,
        duplex: 'half' as const,
      }
      const response = await fetch(new URL('/api/v1/data-portability/imports', config.apiBaseUrl), request)
      if (!response.ok) {
        throw await portabilityResponseError(response)
      }
      emitPortabilityProgress(event.sender, {
        operation: 'import', phase: 'finalizing', transferred_bytes: sourceStat.size, total_bytes: sourceStat.size,
      })
      const inspection = await response.json()
      emitPortabilityProgress(event.sender, {
        operation: 'import', phase: 'complete', transferred_bytes: sourceStat.size, total_bytes: sourceStat.size,
      })
      pendingBackupSelections.delete(selectionId)
      return { canceled: false, inspection }
    } finally {
      prefix.fill(0)
    }
  })

  ipcMain.handle('portability:restart-after-restore', () => restartCoreAfterRestore())
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !exitCoordinator.isExitCommitted()) {
    void exitCoordinator.requestApplicationExit('window_all_closed')
  }
})

app.on('before-quit', (event) => {
  exitCoordinator.handleBeforeQuit(event)
})

app.on('activate', () => {
  if ((!win || win.isDestroyed()) && !exitCoordinator.isApplicationExiting()) {
    if (!startupCompleted) {
      createSplashWindow()
    }
    createWindow()
  }
})

async function initializeApplication() {
  appTheme = readCachedAppTheme()
  appLanguage = readCachedAppLanguage()
  nativeTheme.themeSource = appTheme
  Menu.setApplicationMenu(null)
  registerCoreProcessControls()
  const closeClipboardCapabilities = registerSystemClipboardCapabilities(ipcMain, coreProcess, isTrustedMainIPCEvent)
  const closeTextClipboard = registerTextClipboardIPC({ ipcMain, clipboard, trusted: isTrustedMainIPCEvent })
  app.once('will-quit', closeTextClipboard)
  // before-quit 可能被退出协调器阻止；只有真正退出时才能永久移除桥接。
  app.once('will-quit', closeClipboardCapabilities)
  const detachedWindows = new DetachedWindows({
    trusted: isTrustedMainIPCEvent, host: () => win, reveal: revealMainWindow,
    appearance: () => ({ theme: appTheme, language: appLanguage }),
    renderer: path.join(RENDERER_DIST, 'index.html'), preload: path.join(__dirname, 'detached-preload.cjs'), devURL: VITE_DEV_SERVER_URL,
    debugMode: isAppDebugMode(),
  })
  app.once('will-quit', () => detachedWindows.close())
  const closeWorkflowExchange = registerWorkflowExchange({ ipc: ipcMain, config: () => coreProcess.initialize(), trusted: isTrustedMainIPCEvent,
    owner: origin => origin ? detachedWindows.workflowDialogOwner(origin) : win ?? undefined, language: () => appLanguage })
  app.once('will-quit', closeWorkflowExchange)

  const desktopAutomation = new DesktopAutomationRuntime({
    config: () => coreProcess.initialize(),
    appearance: () => ({ theme: appTheme, language: appLanguage }),
    preload: path.join(__dirname, 'desktop-automation-preload.cjs'),
    renderer: path.join(RENDERER_DIST, 'index.html'),
    devURL: VITE_DEV_SERVER_URL,
    warn: code => reportElectronProcessEvent(code, {}, 'warn'),
  })
  const desktopIndicator = new DesktopIndicatorRuntime({
    config: () => coreProcess.initialize(),
    exitCommitted: () => exitCoordinator.isExitCommitted(),
    appearance: () => ({ theme: appTheme, language: appLanguage }),
    preload: path.join(__dirname, 'desktop-indicator-preload.cjs'),
    renderer: path.join(RENDERER_DIST, 'index.html'),
    devURL: VITE_DEV_SERVER_URL,
    warn: code => reportElectronProcessEvent(code, {}, 'warn'),
    reclaimFailed: () => reportDesktopReclaimFailure(appLanguage, APP_ICON, code => reportElectronProcessEvent(code, {})),
  })
  desktopIndicator.start()
  app.once('will-quit', () => desktopIndicator.close())
  void desktopAutomation.start()
  app.once('will-quit', () => desktopAutomation.close())
  registerFileSystemClipboardIPC({
    ipc: ipcMain,
    core: new RemoteCore(() => coreProcess.initialize()),
    trusted: isTrustedMainIPCEvent,
    focused: event => !!BrowserWindow.fromWebContents(event.sender)?.isFocused(),
    warn: code => reportElectronProcessEvent(code, {}, 'warn'),
  })
  registerDesktopFilesIPC({ ipc: ipcMain, core: new RemoteCore(() => coreProcess.initialize()), trusted: isTrustedMainIPCEvent, focused: event => !!BrowserWindow.fromWebContents(event.sender)?.isFocused(), warn: code => reportElectronProcessEvent(code, {}, 'warn') })
  registerDeviceSharingIPC({
    ipc: ipcMain,
    core: new RemoteCore(() => coreProcess.initialize()),
    trusted: isTrustedMainIPCEvent,
    warn: code => reportElectronProcessEvent(code, {}, 'warn'),
  })
  remoteControlRuntime = new RemoteControlRuntime({
    core: new RemoteCore(() => coreProcess.initialize()),
    trusted: isTrustedMainIPCEvent,
    preload: path.join(__dirname, 'remote-preload.cjs'),
    renderer: path.join(RENDERER_DIST, 'index.html'),
    devURL: VITE_DEV_SERVER_URL,
    debugMode: isAppDebugMode(),
    icon: APP_ICON,
    appearance: () => ({ theme: appTheme, language: appLanguage }),
    warn: code => reportElectronProcessEvent(code, {}, 'warn'),
    diagnostic: (fields, level) => reportElectronProcessEvent('desktop.remote.connection', fields, level),
  })
  app.once('will-quit', () => remoteControlRuntime?.close())
  registerAgentRuntimeControls()
  registerStartupControls()
  registerAppearanceControls()
  appExitPrompt = registerAppExitPrompt({
    ipcMain,
    getWindow: () => startupCompleted ? win : null,
    isTrustedSender: isTrustedMainIPCEvent,
    isTrustedURL: isTrustedRendererURL,
    showNative: showNativeExitPrompt,
  })
  app.once('will-quit', appExitPrompt.dispose)
  registerWindowControls()
  registerTrayControls()
  registerApplicationBuildControls()
  const loginItemAdapter = createLoginItemAdapter({
    app,
    platform: process.platform,
    development: desktopChannel === 'development',
    executablePath: process.execPath,
    entryName: APP_ID,
  })
  registerExternalNavigationControls()
  registerFilePickers()
  registerCodingAgentFileReferenceIPC({ ipc: ipcMain, trusted: isTrustedMainIPCEvent, shell })
  registerSSHKeyFileControls()
  registerDataPortabilityControls()
  try {
    updateRuntime = await ApplicationUpdateRuntime.create({
      engine: createApplicationUpdateEngine(),
      exitCoordinator,
      getMainWindow: () => win,
      isTrustedMainSender: isTrustedMainIPCEvent,
      rendererFilePath: path.join(RENDERER_DIST, 'index.html'),
      updatePreloadPath: path.join(__dirname, 'update-preload.cjs'),
      devServerURL: VITE_DEV_SERVER_URL,
      iconPath: APP_ICON,
      initialTheme: appTheme,
      initialLanguage: appLanguage,
      getApplicationInfo: readUpdateWindowApplicationInfo,
      releasePageUrl: termousReleasePageUrl(app.getVersion()) ?? undefined,
      openReleasePage: async (url) => {
        const origin = await currentUpdateOrigin()
        const targetPath = '/releases' + new URL(url).pathname
        const result = await openExternalUrl(origin+targetPath, (target) => shell.openExternal(target))
        if (!result.ok) {
          reportElectronProcessEvent('update-release-page-open-failed', {
            error_code: result.error,
          }, 'warn')
        }
      },
      logger: {
        info: (event, details = {}) => reportElectronProcessEvent(event, details),
        error: (event, details = {}) => reportElectronProcessEvent(event, details, 'error'),
      },
    })
    trayController.updateUpdateStatus(updateRuntime.getSnapshot())
    updateRuntime.manager.subscribe((snapshot) => {
      trayController.updateUpdateStatus(snapshot)
    })
  } catch (error) {
    reportElectronProcessEvent('update-runtime-initialize-failed', {
      message: error instanceof Error ? error.name : 'UnknownError',
    }, 'error')
  }
  createSplashWindow()
  await initializeNotifications()
  const desktopSettings = new DesktopSettingsRuntime({
    notifications: notificationSettingsAdapter(() => notificationPreferences, () => nativeNotificationsSupported),
    updates: updateSettingsAdapter(() => updateRuntime),
    login_item: loginItemSettingsAdapter(loginItemAdapter),
  }, (event) => {
    if (win && !win.isDestroyed()) win.webContents.send(settingsIPCChannels.changed, event)
  })
  registerSettingsIPC({ ipcMain, runtime: desktopSettings, trusted: isTrustedMainIPCEvent })
  if (process.platform === 'darwin') {
    registerDesktopPermissions({
      ipc: ipcMain, shell,
      trusted: event => {
        // 同一窗口挂载的其他内容和开发服务器同源的其他入口均不得调用权限管道。
        if (!win || win.isDestroyed() || event.sender !== win.webContents || !isTrustedMainIPCEvent(event)) return false
        return !VITE_DEV_SERVER_URL || new URL(event.sender.mainFrame.url).pathname === new URL(VITE_DEV_SERVER_URL).pathname
      },
      focused: () => Boolean(win && !win.isDestroyed() && win.isVisible() && win.isFocused()),
      inspect: (action, input) => coreProcess.desktopPermissions(action, input),
    })
  }
  createWindow()
  trayController.initialize()
  void coreProcess.initialize().then(() => {
    if (exitCoordinator.isApplicationExiting()) return
    refreshStartupPresentation()
    if (coreProcess.getFatal()) return
    return agentSupervisor.initialize()
  }).catch((error) => {
    reportElectronProcessEvent('agent-runtime-initialize-failed', {
      error_name: error instanceof Error ? error.name : 'UnknownError',
    }, 'error')
  })
}

if (hasSingleInstanceLock) {
  void app.whenReady().then(initializeApplication)
}
