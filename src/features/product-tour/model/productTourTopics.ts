import { productTourHighlights } from './productTourHighlights.ts'
import type { ProductTourStepId } from './productTourTypes.ts'

export const productTourBasics = {
  id: 'basics', version: 8,
  steps: ['welcome', 'vaultNav', 'hostsNav', 'topbarConnect', 'globalSearch', 'workbench', 'desktop', 'files', 'agent', 'account', 'notifications', 'settings', 'finish'],
} as const

export const productTourFeatureTopics = [
  { id: 'connections', version: 8, steps: ['vaultNav', 'vaultActions', 'credentialEditor', 'hostsNav', 'hostEditor', 'hostConnections', 'fileProfiles', 'topbarConnect', 'workbench', 'workbenchStatus', 'workbenchTools'] },
  { id: 'workstation', version: 1, steps: ['terminalCompletion', 'workbenchFiles', 'workbenchNotes', 'workbenchTools', 'workbenchStatus', 'commandConsole'] },
  { id: 'commands', version: 1, steps: ['hostEnvironments', 'commandConsole', 'commandEnvironment', 'snippets', 'agentEnvironment'] },
  { id: 'files', version: 7, steps: ['fileProfiles', 'files', 'filesClipboard', 'filesMountDirectory', 'filesBookmarks', 'filesLocalDirectory', 'filesTransfers', 'mounts', 'mountDevelopment', 'mountsRuntime', 'settingsMount'] },
  { id: 'notes', version: 1, steps: ['notesLibrary', 'noteEditing', 'noteForwarding', 'globalSearch'] },
  { id: 'desktop', version: 9, steps: ['desktop', 'desktopConnect', 'desktopTools', 'desktopFiles', 'desktopPresentation', 'desktopQuality', 'settingsDesktop', 'automationEntry'] },
  { id: 'automation', version: 8, steps: ['automationEntry', 'automationLibrary', 'automationEditor', 'automationChain', 'automationSource', 'automationPreview', 'automationTrial', 'automationAnalysis', 'automationExchange', 'automationVersions', 'automationHistory', 'automationWindow'] },
  { id: 'agent', version: 7, steps: ['settingsModels', 'settingsAgent', 'agentHostDesktop', 'agent', 'agentContext', 'agentEnvironment', 'agentWorkspace', 'agentExtensions', 'agentApproval', 'agentWindow', 'audit'] },
  { id: 'codingAgent', version: 2, steps: ['codingAgent', 'codingAgentSessions', 'codingAgentMessages', 'codingAgentReceipts', 'codingAgentCrossDevice'] },
  { id: 'extensions', version: 7, steps: ['extensionsMcp', 'extensionsInstallation', 'extensionsSkills', 'extensionsSearch', 'settingsNetwork', 'agentExtensions'] },
  { id: 'cloud', version: 7, steps: ['account', 'cloudSync', 'cloudDeviceName', 'cloudSecurity', 'cloudSessions', 'settingsData'] },
  { id: 'remote', version: 9, steps: ['account', 'remotePermissions', 'remoteAutomation', 'localConnections', 'remoteDevices', 'remoteConnections', 'remoteViewing', 'notifications'] },
  { id: 'sharing', version: 2, steps: ['deviceSharing', 'fileDelivery', 'notifications', 'transferDirectory'] },
  { id: 'tools', version: 8, steps: ['workbenchTools', 'forwards', 'snippets', 'settingsTerminal', 'settingsMcp', 'settingsSkills', 'settingsUpdates', 'audit'] },
] as const

// 入口分开展示，步骤定位、页面准备和进度记录仍共用同一个专题目录。
export const productTourTopics = [
  productTourBasics, productTourHighlights, ...productTourFeatureTopics,
] as const satisfies readonly { id: string; version: number; steps: readonly ProductTourStepId[] }[]

export type ProductTourTopicId = typeof productTourTopics[number]['id']

export function getProductTourTopic(id: ProductTourTopicId) {
  return productTourTopics.find((topic) => topic.id === id)!
}
