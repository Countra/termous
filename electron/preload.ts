import { codingAgentFileReferenceChannel } from '#common/coding-agent'
import { createWorkflowFileBridge } from './workflow-exchange/preload'
import { appDebugModeArgument, appExitChannels, decodeAppBuildInfo, notificationIPCChannels as notificationChannels } from '#common/contracts'
import { createSystemClipboardCapabilitiesBridge } from './system-clipboard/preload'
import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { createTextClipboardBridge } from './system-clipboard/text-preload'
import { fileURLToPath } from 'node:url'
import type {
  AgentQueuedTurnSteerRequest,
  AgentRuntimeCommandResult,
  AgentRuntimeRunRef,
  AgentRuntimeStatus,
  AgentRuntimeSteerRequest,
  AppExitPromptMessage,
  AppExitReply,
  CoreFatalEvent,
  CoreStartupSnapshot,
  DataPortabilityProgress,
  ExternalUrlOpenResult,
  FilePickerOptions,
  TermousBridge,
  TerminalAICompletionRequest,
  TerminalAICompletionCancel,
  TerminalAICompletionResult,
  TrayCommand,
  UpdateRuntimeSummary,
  UpdateRuntimeSummaryRefreshRequest,
  UpdateRuntimeSummaryReportContext,
  UpdateSnapshot,
  WindowCloseBehavior,
} from '#common/contracts'
import { agentRuntimeIPCChannels } from './agent/contracts/ipcChannels.ts'
import { desktopPermissionChannels, settingsIPCChannels, skillInstallIPCChannels } from '#common/contracts'
import { createDesktopFileBridge } from './desktopFilesPreload'
import { createDeviceSharingBridge } from './device-sharing/preload'
import { directTransferPanel, remoteFileTransferBridge } from './remoteControl/directTransferPreload'
import { subscribeRemoteConnectionStatus } from './remoteControl/connectionStatusPreload'
import { createDetachedOwnerBridge } from './detached-windows/preload'
import { terminalCompletionIPCChannels } from './terminalCompletion/ipc.ts'
import {
  normalizeRuntimeSummaryRefreshRequest,
} from './updateRuntimeSummaryRefresh'

const droppedFilePathTTL = 5000

let recentDroppedFiles = {
  paths: [] as string[],
  fileCount: 0,
  capturedAt: 0,
}

function uniquePaths(paths: string[]) {
  return Array.from(new Set(paths.map((item) => item.trim()).filter(Boolean)))
}

function fileListToPaths(files: ArrayLike<File>) {
  return uniquePaths(
    Array.from(files)
      .map((file) => webUtils.getPathForFile(file))
      .filter(Boolean),
  )
}

function cacheDroppedFilePaths(event: DragEvent) {
  if (!Array.from(event.dataTransfer?.types ?? []).includes('Files')) {
    return
  }
  event.preventDefault()
  if (directTransferPanel(event.target)) return
  const files = event.dataTransfer?.files ?? []
  const uriText = [
    event.dataTransfer?.getData('text/uri-list') ?? '',
    event.dataTransfer?.getData('text/plain') ?? '',
  ].join('\n')
  recentDroppedFiles = {
    paths: uniquePaths([...fileListToPaths(files), ...parseFileUriText(uriText)]),
    fileCount: files.length,
    capturedAt: Date.now(),
  }
}

function consumeRecentDroppedPaths(fileCount: number) {
  const snapshot = recentDroppedFiles
  if (Date.now() - snapshot.capturedAt > droppedFilePathTTL || snapshot.fileCount !== fileCount) {
    return []
  }
  recentDroppedFiles = { paths: [], fileCount: 0, capturedAt: 0 }
  return uniquePaths(snapshot.paths)
}

function parseFileUriText(text: string) {
  const paths: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const value = line.trim()
    if (!value || value.startsWith('#') || !value.startsWith('file://')) {
      continue
    }
    try {
      paths.push(fileURLToPath(value))
    } catch {
      // 拖放来源不可控，无法解析的 file URI 直接忽略。
    }
  }
  return uniquePaths(paths)
}

function preventFileDropNavigation(event: DragEvent) {
  if (Array.from(event.dataTransfer?.types ?? []).includes('Files')) {
    event.preventDefault()
  }
}

window.addEventListener('dragover', preventFileDropNavigation, true)
window.addEventListener('drop', cacheDroppedFilePaths, true)

const bridge = {
  codingAgentFiles: {
    openReference: (action, path) => ipcRenderer.invoke(codingAgentFileReferenceChannel, action, path),
    pathForFile: file => webUtils.getPathForFile(file),
  },
  debugMode: process.argv.includes(appDebugModeArgument),
  systemClipboard: createSystemClipboardCapabilitiesBridge(),
  detachedWindows: createDetachedOwnerBridge(),
  workflowFiles: createWorkflowFileBridge(),
  grantWorkflowForeground: () => ipcRenderer.invoke('desktop-workflow:grant-foreground'),
  fileSystemClipboard: {
    importClipboard: (request) => ipcRenderer.invoke('file-system-clipboard:import', request),
    status: () => ipcRenderer.invoke('file-system-clipboard:status'),
    copy: (request) => ipcRenderer.invoke('file-system-clipboard:copy', request),
    revoke: (id) => ipcRenderer.invoke('file-system-clipboard:revoke', id),
  },
  desktopFiles: createDesktopFileBridge(),
  deviceSharing: createDeviceSharingBridge(),
  remoteFileTransfer: remoteFileTransferBridge,
  remoteControl: {
    connectionStatus: subscribeRemoteConnectionStatus,
    viewConnection: target => ipcRenderer.invoke('remote:view-connection-status', target),
    stopConnection: target => ipcRenderer.invoke('remote:stop-connection-status', target),
    editPolicy: (generation, editor) => ipcRenderer.invoke('remote:edit-policy', generation, editor),
    closePolicyEditor: editor => ipcRenderer.invoke('remote:close-policy-editor', editor),
    changePolicy: (generation, editor, revision, change) => ipcRenderer.invoke('remote:change-policy', generation, editor, revision, change),
    selectPolicyDirectory: (generation, editor) => ipcRenderer.invoke('remote:select-policy-directory', generation, editor),
    openAgent: (generation, target) => ipcRenderer.invoke('remote:open-agent', generation, target),
    configureAgent: (generation, revision, enabled) => ipcRenderer.invoke('remote:configure-agent', generation, revision, enabled),
  configureHostDesktop: (generation, revision, observe, control, secureCapture, secureControl) => ipcRenderer.invoke('remote:configure-host-desktop', generation, revision, observe, control, secureCapture, secureControl),
  hostDesktopAccesses: generation => ipcRenderer.invoke('remote:host-desktop-accesses', generation),
  stopHostDesktopAccess: (generation, id) => ipcRenderer.invoke('remote:stop-host-desktop-access', generation, id),
    configureDesktops: (generation, revision, profiles, exchangeProfiles) => ipcRenderer.invoke('remote:configure-desktops', generation, revision, profiles, exchangeProfiles),
    desktopProfiles: () => ipcRenderer.invoke('remote:desktop-profiles'),
    open: (generation, id, name) => ipcRenderer.invoke('remote:open', generation, id, name),
    devices: generation => ipcRenderer.invoke('remote:devices', generation),
    policy: generation => ipcRenderer.invoke('remote:policy', generation),
    configure: (generation, revision, enabled, ids, accessMode) => ipcRenderer.invoke('remote:configure', generation, revision, enabled, ids, accessMode),
    hosts: () => ipcRenderer.invoke('remote:hosts'),
    addDirectory: (generation, revision, write) => ipcRenderer.invoke('remote:add-directory', generation, revision, write),
    removeDirectory: (generation, revision, id) => ipcRenderer.invoke('remote:remove-directory', generation, revision, id),
  },
  notifications: {
    pending: () => ipcRenderer.invoke(notificationChannels.pending),
    acknowledge: (id: string) => ipcRenderer.invoke(notificationChannels.acknowledge, id),
    onActivation: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on(notificationChannels.activation, listener)
      return () => { ipcRenderer.removeListener(notificationChannels.activation, listener) }
    },
  },
  getConfig: () => ipcRenderer.invoke('core:get-config'),
  getBuildInfo: async () => decodeAppBuildInfo(await ipcRenderer.invoke('app:get-build-info')),
  platform: process.platform,
  desktopPermissions: process.platform === 'darwin' ? {
    check: input => ipcRenderer.invoke(desktopPermissionChannels.inspect, 'check', input),
    recheck: () => navigator.userActivation?.isActive
      ? ipcRenderer.invoke(desktopPermissionChannels.inspect, 'recheck', true)
      : Promise.resolve({ screen: 'unavailable', input: 'unavailable', error: 'invalid' } as const),
    request: permission => {
      if (!navigator.userActivation?.isActive || (permission !== 'screen' && permission !== 'input')) {
        return Promise.resolve({ screen: 'unavailable', input: 'unavailable', error: 'invalid' } as const)
      }
      return ipcRenderer.invoke(desktopPermissionChannels.inspect, permission === 'screen' ? 'request_screen' : 'request_input', true)
    },
    openSettings: permission => navigator.userActivation?.isActive
      ? ipcRenderer.invoke(desktopPermissionChannels.openSettings, permission) : Promise.resolve(false),
  } : undefined,
  core: {
    status: () => ipcRenderer.invoke('core:status'),
    getFatal: () => ipcRenderer.invoke('core:get-fatal'),
    onStatusChanged: (callback: (snapshot: CoreStartupSnapshot) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, snapshot: CoreStartupSnapshot) => callback(snapshot)
      ipcRenderer.on('core:status-changed', listener)
      return () => ipcRenderer.removeListener('core:status-changed', listener)
    },
    onFatal: (callback: (event: CoreFatalEvent) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, fatal: CoreFatalEvent) => callback(fatal)
      ipcRenderer.on('core:fatal', listener)
      return () => ipcRenderer.removeListener('core:fatal', listener)
    },
  },
  skillInstall: {
    selectDirectory: (client) => ipcRenderer.invoke(skillInstallIPCChannels.selectDirectory, client),
    install: (request) => ipcRenderer.invoke(skillInstallIPCChannels.install, request),
    management: {
      inspectSession: session => ipcRenderer.invoke(skillInstallIPCChannels.inspectSession, session),
      history: () => ipcRenderer.invoke(skillInstallIPCChannels.history),
      prepare: selection => ipcRenderer.invoke(skillInstallIPCChannels.prepare, selection),
      remember: plan => ipcRenderer.invoke(skillInstallIPCChannels.remember, plan),
      relocate: id => ipcRenderer.invoke(skillInstallIPCChannels.relocate, id),
      remove: request => ipcRenderer.invoke(skillInstallIPCChannels.remove, request),
    },
  },
  settings: {
    get: async (module) => unwrapSettings(await ipcRenderer.invoke(settingsIPCChannels.get, module)),
    update: async (module, request) => unwrapSettings(await ipcRenderer.invoke(settingsIPCChannels.update, module, request)),
    onChanged: (callback) => {
      const listener = (_event: Electron.IpcRendererEvent, event: import('#common/contracts').SettingsEvent) => callback(event)
      ipcRenderer.on(settingsIPCChannels.changed, listener)
      return () => { ipcRenderer.removeListener(settingsIPCChannels.changed, listener) }
    },
  },
  agentRuntime: {
    getStatus: () => ipcRenderer.invoke(agentRuntimeIPCChannels.getStatus) as Promise<AgentRuntimeStatus>,
    start: (request: AgentRuntimeRunRef) =>
      ipcRenderer.invoke(agentRuntimeIPCChannels.start, request) as Promise<AgentRuntimeCommandResult>,
    stop: (request: AgentRuntimeRunRef) =>
      ipcRenderer.invoke(agentRuntimeIPCChannels.stop, request) as Promise<AgentRuntimeCommandResult>,
    steer: (request: AgentRuntimeSteerRequest) =>
      ipcRenderer.invoke(agentRuntimeIPCChannels.steer, request) as Promise<AgentRuntimeCommandResult>,
    wake: () =>
      ipcRenderer.invoke(agentRuntimeIPCChannels.wake) as Promise<AgentRuntimeCommandResult>,
    steerQueuedTurn: (request: AgentQueuedTurnSteerRequest) =>
      ipcRenderer.invoke(agentRuntimeIPCChannels.steerQueuedTurn, request) as Promise<AgentRuntimeCommandResult>,
    onStatus: (callback: (status: AgentRuntimeStatus) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        status: AgentRuntimeStatus,
      ) => callback(status)
      ipcRenderer.on(agentRuntimeIPCChannels.status, listener)
      return () => ipcRenderer.removeListener(agentRuntimeIPCChannels.status, listener)
    },
  },
  agentIntegrations: {
    prepare: session => ipcRenderer.invoke('agent-integrations:prepare', session),
    releasePreparation: session => ipcRenderer.invoke('agent-integrations:release-preparation', session),
    status: () => ipcRenderer.invoke('agent-integrations:status'),
    reconnect: request => ipcRenderer.invoke('agent-integrations:reconnect', request),
    login: request => ipcRenderer.invoke('agent-integrations:login', request),
    test: request => ipcRenderer.invoke('agent-integrations:test', request),
    cancel: requestID => ipcRenderer.invoke('agent-integrations:cancel', requestID),
  },
  terminalAICompletion: {
    generate: (request: TerminalAICompletionRequest) => ipcRenderer.invoke(terminalCompletionIPCChannels.generate, request) as Promise<TerminalAICompletionResult>,
    cancel: (request: TerminalAICompletionCancel) => ipcRenderer.invoke(terminalCompletionIPCChannels.cancel, request) as Promise<void>,
  },
  startup: {
    ready: (result?: { failed?: boolean; message?: string; attemptId?: string }) => ipcRenderer.invoke('startup:ready', result) as Promise<boolean>,
  },
  diagnostics: {
    copyStartupDiagnostics: () => ipcRenderer.invoke('diagnostics:copy-startup') as Promise<boolean>,
    openLogsDirectory: () => ipcRenderer.invoke('diagnostics:open-logs'),
  },
  appearance: {
    setTheme: (theme: 'dark' | 'light') => ipcRenderer.invoke('appearance:set-theme', theme) as Promise<boolean>,
  },
  portability: {
    exportBackup: (password: string) => ipcRenderer.invoke('portability:export', password),
    selectBackup: () => ipcRenderer.invoke('portability:select-import'),
    inspectBackup: (selectionId: string, password: string) => ipcRenderer.invoke('portability:inspect', selectionId, password),
    restartAfterRestore: () => ipcRenderer.invoke('portability:restart-after-restore'),
    onProgress: (callback: (progress: DataPortabilityProgress) => void) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        progress: DataPortabilityProgress,
      ) => callback(progress)
      ipcRenderer.on('portability:progress', listener)
      return () => ipcRenderer.removeListener('portability:progress', listener)
    },
  },
  clipboard: createTextClipboardBridge(),
  external: {
    openUrl: (url: string) =>
      ipcRenderer.invoke('external:open-url', url) as Promise<ExternalUrlOpenResult>,
  },
  windowControls: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize') as Promise<boolean>,
    requestClose: () => ipcRenderer.invoke('window:request-close'),
    confirmClose: () => ipcRenderer.invoke('window:confirm-close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized') as Promise<boolean>,
    onMaximizeState: (callback: (maximized: boolean) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized)
      ipcRenderer.on('window:maximize-state', listener)
      return () => ipcRenderer.removeListener('window:maximize-state', listener)
    },
  },
  appExit: {
    setCloseBehavior: (behavior: WindowCloseBehavior) => ipcRenderer.send(appExitChannels.setCloseBehavior, behavior),
    reply: (id: string, reply: AppExitReply) => ipcRenderer.send(appExitChannels.reply, id, reply),
    onPrompt: (callback: (message: AppExitPromptMessage) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, message: AppExitPromptMessage) => callback(message)
      ipcRenderer.on(appExitChannels.prompt, listener)
      return () => ipcRenderer.removeListener(appExitChannels.prompt, listener)
    },
  },
  tray: {
    updateState: (state: unknown) => ipcRenderer.invoke('tray:update-state', state) as Promise<boolean>,
    onCommand: (callback: (command: TrayCommand) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, command: TrayCommand) => callback(command)
      ipcRenderer.on('tray:command', listener)
      return () => ipcRenderer.removeListener('tray:command', listener)
    },
  },
  files: {
    pickPaths: (options?: FilePickerOptions) =>
      ipcRenderer.invoke('files:pick-paths', options) as Promise<string[]>,
    pickFiles: () => ipcRenderer.invoke('files:pick-paths', { mode: 'files', multiple: true }) as Promise<string[]>,
    pickDirectory: () =>
      ipcRenderer.invoke('files:pick-paths', { mode: 'directories', multiple: false }) as Promise<string[]>,
    openDirectory: (localPath: string) =>
      ipcRenderer.invoke('files:open-directory', localPath) as Promise<{ ok: boolean; error?: string }>,
    pathsFromFileList: (files: ArrayLike<File>) => {
      const paths = fileListToPaths(files)
      return Promise.resolve(paths.length > 0 ? paths : consumeRecentDroppedPaths(files.length))
    },
    consumeDroppedFilePaths: (fileCount?: number) => {
      if (typeof fileCount === 'number') {
        return Promise.resolve(consumeRecentDroppedPaths(fileCount))
      }
      const snapshot = recentDroppedFiles
      recentDroppedFiles = { paths: [], fileCount: 0, capturedAt: 0 }
      return Promise.resolve(uniquePaths(snapshot.paths))
    },
  },
  updates: {
    getState: () => ipcRenderer.invoke('app-update:get-state') as Promise<UpdateSnapshot>,
    openWindow: () =>
      ipcRenderer.invoke('app-update:open-window') as Promise<boolean>,
    reportRuntimeSummary: (
      summary: UpdateRuntimeSummary,
      context?: UpdateRuntimeSummaryReportContext,
    ) =>
      ipcRenderer.invoke(
        'app-update:report-runtime-summary',
        summary,
        context,
      ) as Promise<UpdateRuntimeSummary>,
    onRuntimeSummaryRequested: (
      callback: (request: UpdateRuntimeSummaryRefreshRequest) => void,
    ) => {
      const listener = (
        _event: Electron.IpcRendererEvent,
        value: unknown,
      ) => {
        const request = normalizeRuntimeSummaryRefreshRequest(value)
        if (request) {
          callback(request)
        }
      }
      ipcRenderer.on('app-update:runtime-summary-requested', listener)
      return () => ipcRenderer.removeListener('app-update:runtime-summary-requested', listener)
    },
    subscribe: (callback: (snapshot: UpdateSnapshot) => void) => {
      let active = true
      let stateSequence = -1
      const merge = (snapshot: UpdateSnapshot) => {
        if (!active || snapshot.state_seq < stateSequence) {
          return
        }
        stateSequence = snapshot.state_seq
        callback(snapshot)
      }
      const listener = (_event: Electron.IpcRendererEvent, snapshot: UpdateSnapshot) => {
        merge(snapshot)
      }
      ipcRenderer.on('app-update:state-changed', listener)
      void ipcRenderer.invoke('app-update:subscribe')
        .then((snapshot: UpdateSnapshot) => merge(snapshot))
        .catch(() => {
          console.error('[termous:update] Failed to subscribe to update status')
        })
      return () => {
        active = false
        ipcRenderer.removeListener('app-update:state-changed', listener)
        void ipcRenderer.invoke('app-update:unsubscribe').catch(() => {
          console.error('[termous:update] Failed to unsubscribe from update status')
        })
      }
    },
  },
  sshKeys: {
    selectPrivateKey: () => ipcRenderer.invoke('ssh-keys:select-private-key'),
    savePublicKey: (input: { suggestedName: string; content: string }) =>
      ipcRenderer.invoke('ssh-keys:save-public-key', input),
    saveKeyPair: (input: { suggestedName: string; privateKey: string; publicKey: string }) =>
      ipcRenderer.invoke('ssh-keys:save-key-pair', input),
  },
} satisfies TermousBridge

contextBridge.exposeInMainWorld('termous', bridge)

function unwrapSettings(result: import('#common/contracts').SettingsIPCResult) {
  if (!result.ok) throw Object.assign(new Error(result.code), { code: result.code })
  return result.snapshot
}
