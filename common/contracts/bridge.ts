import type { CodingAgentFileReferenceAction, CodingAgentFileReferenceResult } from '#common/coding-agent'
import type { AppExitBridge } from './app-exit'
import type {
  AgentRuntimeCommandResult,
  AgentQueuedTurnSteerRequest,
  AgentRuntimeRunRef,
  AgentRuntimeStatus,
  AgentRuntimeSteerRequest,
} from './agent-runtime'
import type {
  AppBuildInfo,
  RendererConfig,
  AppTheme,
  CoreFatalEvent,
  CoreStatus,
  SSHKeyFileSaveResult,
  SSHPrivateKeySelectionResult,
  TrayCommand,
  TrayMenuState,
} from './application'
import type {
  DataPortabilityExportDialogResult,
  DataPortabilityImportDialogResult,
  DataPortabilityImportSelectionResult,
  DataPortabilityProgress,
  DataPortabilityRestartResult,
} from './data-portability'
import type { ExternalUrlOpenResult } from './external'
import type { SkillInstallBridge } from './skill-install'
import type { DesktopSettingsBridge } from './settings-center'
import type { CoreStartupSnapshot } from './startup'
import type { TerminalAICompletionCancel, TerminalAICompletionRequest, TerminalAICompletionResult } from './terminal-ai-completion'
import type {
  UpdateApplicationInfo,
  UpdateInstallConfirmation,
  UpdateInstallSummaryState,
  UpdateRuntimeSummary,
  UpdateRuntimeSummaryRefreshRequest,
  UpdateRuntimeSummaryReportContext,
  UpdateSnapshot,
  UpdateWindowBootstrap,
} from './update'

export type FilePickerMode = 'files' | 'directories' | 'files-and-directories'

export interface FilePickerOptions {
  mode?: FilePickerMode
  multiple?: boolean
}

export interface OpenLocalDirectoryResult {
  ok: boolean
  error?: string
}

export interface TermousBridge {
  codingAgentFiles?: {
    openReference: (action: CodingAgentFileReferenceAction, path: string) => Promise<CodingAgentFileReferenceResult>
    pathForFile: (file: File) => string
  }
  workflowFiles?: import('./workflow-exchange').WorkflowFileBridge
  grantWorkflowForeground?: () => Promise<boolean>
  debugMode?: boolean
  systemClipboard?: import('./system-clipboard').SystemClipboardCapabilitiesBridge
  detachedWindows?: import('./detached-window').DetachedOwnerBridge
  fileSystemClipboard?: import("./file-system-clipboard").FileSystemClipboardBridge
  desktopFiles?: import('./desktop-files').DesktopFileBridge
  desktopPermissions?: import('./desktop-permissions').DesktopPermissionsBridge
  remoteControl?: import('./remote-control').RemoteLauncher
  deviceSharing?: import('./device-sharing').DeviceSharingBridge
  remoteFileTransfer?: import('./remote-file-transfer').RemoteFileTransferBridge
  notifications?: import('./notification').NotificationBridge
  settings?: DesktopSettingsBridge
  skillInstall?: SkillInstallBridge
  getConfig: () => Promise<Partial<RendererConfig>>
  getBuildInfo: () => Promise<AppBuildInfo>
  platform: string
  core?: {
    status: () => Promise<CoreStatus>
    getFatal: () => Promise<CoreFatalEvent | null>
    onFatal: (callback: (event: CoreFatalEvent) => void) => () => void
    onStatusChanged: (callback: (snapshot: CoreStartupSnapshot) => void) => () => void
  }
  agentRuntime?: {
    getStatus: () => Promise<AgentRuntimeStatus>
    start: (request: AgentRuntimeRunRef) => Promise<AgentRuntimeCommandResult>
    stop: (request: AgentRuntimeRunRef) => Promise<AgentRuntimeCommandResult>
    steer: (request: AgentRuntimeSteerRequest) => Promise<AgentRuntimeCommandResult>
    wake: () => Promise<AgentRuntimeCommandResult>
    steerQueuedTurn: (request: AgentQueuedTurnSteerRequest) => Promise<AgentRuntimeCommandResult>
    onStatus: (callback: (status: AgentRuntimeStatus) => void) => () => void
  }
  agentIntegrations?: {
    prepare(session: string): Promise<unknown>
    releasePreparation(session: string): Promise<void>
    status(): Promise<import('./agent-integrations.ts').IntegrationConnectionStatus[]>
    reconnect(request: {source: string; revision: number; request_id: string; candidate_id?: string}): Promise<{tools: import('./agent-integrations.ts').IntegrationToolSummary[]; generation: string; source?: import('./agent-integrations.ts').AgentIntegrationSource} | {failure: import('./local-integrations.ts').IntegrationDiagnostic}>
    login(request: {source: string; revision: number; request_id: string; candidate_id?: string}): Promise<{revision: number} | {failure: import('./local-integrations.ts').IntegrationDiagnostic}>
    test(request: {source: string; revision: number; request_id: string; candidate_id?: string}): Promise<{tools: import('./agent-integrations.ts').IntegrationToolSummary[]; generation: string; source?: import('./agent-integrations.ts').AgentIntegrationSource} | {failure: import('./local-integrations.ts').IntegrationDiagnostic}>
    cancel(requestID: string): Promise<void>
  }
  terminalAICompletion?: {
    generate: (request: TerminalAICompletionRequest) => Promise<TerminalAICompletionResult>
    cancel: (request: TerminalAICompletionCancel) => Promise<void>
  }
  startup?: {
    ready: (result?: { failed?: boolean; message?: string; attemptId?: string }) => Promise<boolean>
  }
  diagnostics?: {
    copyStartupDiagnostics: () => Promise<boolean>
    openLogsDirectory: () => Promise<OpenLocalDirectoryResult>
  }
  appearance?: {
    setTheme: (theme: AppTheme) => Promise<boolean>
  }
  portability?: {
    exportBackup: (password: string) => Promise<DataPortabilityExportDialogResult>
    selectBackup: () => Promise<DataPortabilityImportSelectionResult>
    inspectBackup: (
      selectionId: string,
      password: string,
    ) => Promise<DataPortabilityImportDialogResult>
    restartAfterRestore: () => Promise<DataPortabilityRestartResult>
    onProgress: (callback: (progress: DataPortabilityProgress) => void) => () => void
  }
  clipboard?: {
    readText: () => Promise<string>
    writeText: (text: string) => Promise<boolean>
  }
  external?: {
    openUrl: (url: string) => Promise<ExternalUrlOpenResult>
  }
  windowControls?: {
    minimize: () => Promise<boolean>
    toggleMaximize: () => Promise<boolean>
    requestClose: () => Promise<boolean>
    confirmClose: () => Promise<boolean>
    isMaximized: () => Promise<boolean>
    onMaximizeState: (callback: (maximized: boolean) => void) => () => void
  }
  appExit?: AppExitBridge
  tray?: {
    updateState: (state: TrayMenuState) => Promise<boolean>
    onCommand: (callback: (command: TrayCommand) => void) => () => void
  }
  files?: {
    pickPaths: (options?: FilePickerOptions) => Promise<string[]>
    pickFiles: () => Promise<string[]>
    pickDirectory: () => Promise<string[]>
    openDirectory: (localPath: string) => Promise<OpenLocalDirectoryResult>
    pathsFromFileList: (files: ArrayLike<File>) => Promise<string[]>
    consumeDroppedFilePaths: (fileCount?: number) => Promise<string[]>
  }
  updates?: {
    getState: () => Promise<UpdateSnapshot>
    openWindow: () => Promise<boolean>
    reportRuntimeSummary: (
      summary: UpdateRuntimeSummary,
      context?: UpdateRuntimeSummaryReportContext,
    ) => Promise<UpdateRuntimeSummary>
    onRuntimeSummaryRequested: (
      callback: (request: UpdateRuntimeSummaryRefreshRequest) => void,
    ) => () => void
    subscribe: (callback: (snapshot: UpdateSnapshot) => void) => () => void
  }
  sshKeys?: {
    selectPrivateKey: () => Promise<SSHPrivateKeySelectionResult>
    savePublicKey: (input: {
      suggestedName: string
      content: string
    }) => Promise<SSHKeyFileSaveResult>
    saveKeyPair: (input: {
      suggestedName: string
      privateKey: string
      publicKey: string
    }) => Promise<SSHKeyFileSaveResult>
  }
}

export interface TermousUpdateWindowBridge {
  readonly platform?: string
  cancelDownload(): Promise<UpdateSnapshot>
  check(): Promise<UpdateSnapshot>
  close(reminder?: { choice: 'today' | 'version'; generation: number }): Promise<boolean>
  download(): Promise<UpdateSnapshot>
  getApplicationInfo(): Promise<UpdateApplicationInfo>
  getBootstrap(): Promise<UpdateWindowBootstrap<UpdateSnapshot>>
  getState(): Promise<UpdateSnapshot>
  install(confirmationToken: string): Promise<UpdateSnapshot>
  minimize(): Promise<boolean>
  onInstallSummaryChanged(
    callback: (state: UpdateInstallSummaryState) => void,
  ): () => void
  onBootstrapChanged(
    callback: (bootstrap: UpdateWindowBootstrap<UpdateSnapshot>) => void,
  ): () => void
  prepareInstall(): Promise<UpdateInstallConfirmation>
  subscribe(callback: (snapshot: UpdateSnapshot) => void): () => void
}
