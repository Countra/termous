import type { Alignment, Side } from 'driver.js'

export type ProductTourStepId =
  | 'welcome'
  | 'vaultNav'
  | 'vaultActions'
  | 'credentialEditor'
  | 'hostsNav'
  | 'hostEditor'
  | 'hostConnections'
  | 'hostEnvironments'
  | 'fileProfiles'
  | 'topbarConnect'
  | 'workbench'
  | 'workbenchStatus'
  | 'workbenchTools'
  | 'terminalCompletion' | 'workbenchFiles' | 'workbenchNotes'
  | 'commandConsole'
  | 'commandEnvironment'
  | 'files'
  | 'filesBookmarks'
  | 'filesLocalDirectory'
  | 'filesTransfers'
  | 'filesMountDirectory'
  | 'filesClipboard'
  | 'mounts'
  | 'mountDevelopment'
  | 'mountsRuntime'
  | 'forwards'
  | 'snippets'
  | 'audit'
  | 'settings'
  | 'settingsTerminal'
  | 'settingsMount'
  | 'settingsMcp'
  | 'settingsSkills'
  | 'settingsAgent'
  | 'settingsData'
  | 'settingsUpdates'
  | 'finish'
  | 'desktop' | 'desktopConnect' | 'desktopTools' | 'desktopFiles' | 'desktopPresentation' | 'desktopQuality' | 'settingsDesktop'
  | 'automationEntry' | 'automationLibrary' | 'automationEditor' | 'automationChain' | 'automationPreview' | 'automationAnalysis'
  | 'automationSource' | 'automationTrial'
  | 'automationExchange' | 'automationVersions' | 'automationHistory' | 'automationWindow'
  | 'settingsModels' | 'agent' | 'agentContext' | 'agentEnvironment' | 'agentApproval' | 'agentWindow' | 'agentHostDesktop' | 'agentWorkspace' | 'agentExtensions'
  | 'extensionsMcp' | 'extensionsInstallation' | 'extensionsSkills' | 'extensionsSearch' | 'settingsNetwork'
  | 'globalSearch' | 'notesLibrary' | 'noteEditing' | 'noteForwarding'
  | 'codingAgent' | 'codingAgentSessions' | 'codingAgentMessages' | 'codingAgentReceipts' | 'codingAgentCrossDevice'
  | 'account' | 'cloudSync' | 'cloudDeviceName' | 'cloudSecurity' | 'cloudSessions' | 'notifications'
  | 'remoteDevices' | 'remotePermissions' | 'remoteConnections' | 'localConnections'
  | 'remoteViewing' | 'remoteAutomation'
  | 'deviceSharing' | 'fileDelivery' | 'transferDirectory'

type ProductTourRoute =
  | 'vault'
  | 'hosts'
  | 'workbench'
  | 'notes'
  | 'files'
  | 'mounts'
  | 'forwards'
  | 'snippets'
  | 'audit'
  | 'settings'
  | 'remote-desktop'
  | 'agent'
  | 'coding-agent'
  | 'account'

type ProductTourPreparation =
  | 'vaultCatalog'
  | 'credentialEditor'
  | 'hostCatalog'
  | 'hostEditor'
  | 'hostConnections'
  | 'settingsTerminal'
  | 'settingsMount'
  | 'settingsMcp'
  | 'settingsAgent'
  | 'settingsData'
  | 'settingsModels'
  | 'settingsConnection'
  | 'settingsDesktop'
  | 'settingsUpdates'
  | 'extensionsMcp'
  | 'extensionsSkills'
  | 'extensionsSearch'

export interface ProductTourStep {
  id: ProductTourStepId
  title: string
  description: string
  fallbackDescription?: string
  element?: string
  fallbackElement?: string
  route?: ProductTourRoute
  desktopView?: 'desktops' | 'workflow'
  workflowView?: 'scripts' | 'runs'
  accountTab?: 'sync' | 'devices' | 'security'
  preparation?: ProductTourPreparation
  disableActiveInteraction?: boolean
  side?: Side
  align?: Alignment
}

export interface ProductTourLabels {
  progress: string
  next: string
  previous: string
  done: string
  skip: string
  close: string
}

export type ProductTourTranslate = (
  key: string,
  options?: Record<string, unknown>,
) => string

export type ProductTourStepBlueprint = Omit<ProductTourStep, 'title' | 'description' | 'fallbackDescription'>
