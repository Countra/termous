import type { ProductTourStepBlueprint } from './productTourTypes.ts'
import { productTourAssistantSteps } from './productTourAssistantSteps.ts'
import { productTourWorkspaceSteps } from './productTourWorkspaceSteps.ts'

const desktop = '[data-tour="desktop-workspace"]'
const automation = '[data-tour="automation-workspace"]'
const account = '[data-tour="account-workspace"]'
const settings = '[role="tabpanel"][aria-hidden="false"]'

const featureSteps: ProductTourStepBlueprint[] = [
  { id: 'desktop', route: 'remote-desktop', desktopView: 'desktops', element: desktop },
  { id: 'desktopConnect', route: 'remote-desktop', desktopView: 'desktops', element: '[data-tour="topbar-connect"]', side: 'bottom', align: 'end' },
  { id: 'desktopTools', route: 'remote-desktop', desktopView: 'desktops', element: '[data-tour="desktop-tools"]', fallbackElement: desktop },
  { id: 'desktopFiles', route: 'remote-desktop', desktopView: 'desktops', element: '[data-tour="desktop-file-exchange"]', fallbackElement: '[data-tour="desktop-tools"]' },
  { id: 'desktopPresentation', route: 'remote-desktop', desktopView: 'desktops', element: `${desktop} [data-tour="desktop-presentation"]`, fallbackElement: desktop },
  { id: 'desktopQuality', route: 'remote-desktop', desktopView: 'desktops', element: '[data-tour="desktop-quality"]', fallbackElement: desktop },
  { id: 'settingsDesktop', route: 'settings', preparation: 'settingsDesktop', element: `${settings} [data-tour="settings-remote-desktop"]` },
  { id: 'automationEntry', route: 'remote-desktop', desktopView: 'desktops', element: '[data-tour="desktop-tools"]', fallbackElement: desktop },
  { id: 'automationLibrary', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-library"]', fallbackElement: automation },
  { id: 'automationEditor', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-editor"]', fallbackElement: automation },
  { id: 'automationChain', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-chain"]', fallbackElement: automation },
  { id: 'automationPreview', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-preview"]', fallbackElement: automation },
  { id: 'automationSource', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: `${automation} [data-tour="automation-source"]`, fallbackElement: automation },
  { id: 'automationTrial', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: `${automation} [data-tour="automation-trial"]`, fallbackElement: automation },
  { id: 'automationAnalysis', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-analysis"]', fallbackElement: automation },
  { id: 'automationExchange', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-functions"], [data-tour="automation-import"]', fallbackElement: automation },
  { id: 'automationVersions', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-functions"]', fallbackElement: automation },
  { id: 'automationHistory', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'runs', element: '[data-tour="automation-history"]', fallbackElement: automation },
  { id: 'automationWindow', route: 'remote-desktop', desktopView: 'workflow', workflowView: 'scripts', element: '[data-tour="automation-window"]', fallbackElement: automation },
  ...productTourAssistantSteps,
  ...productTourWorkspaceSteps,
  { id: 'account', route: 'account', element: account },
  { id: 'cloudSync', route: 'account', accountTab: 'sync', element: '[data-tour="account-sync"]', fallbackElement: account },
  { id: 'cloudDeviceName', route: 'account', accountTab: 'devices', element: '[data-tour="account-devices"]', fallbackElement: account },
  { id: 'cloudSecurity', route: 'account', accountTab: 'security', element: '[data-tour="account-security"]', fallbackElement: account },
  { id: 'cloudSessions', route: 'account', accountTab: 'security', element: '[data-tour="account-sessions"]', fallbackElement: account },
  { id: 'remoteDevices', route: 'account', accountTab: 'devices', element: '[data-tour="account-devices"]', fallbackElement: account },
  { id: 'remotePermissions', route: 'account', accountTab: 'devices', element: '[data-tour="remote-permissions"]', fallbackElement: account },
  { id: 'remoteAutomation', route: 'account', accountTab: 'devices', element: '[data-tour="remote-access"]', fallbackElement: account },
  { id: 'remoteViewing', route: 'workbench', element: '[data-tour="remote-connections"]', side: 'bottom', align: 'end' },
  { id: 'localConnections', route: 'account', accountTab: 'devices', element: '[data-tour="remote-local-connections"]', fallbackElement: account },
  { id: 'remoteConnections', route: 'workbench', element: '[data-tour="remote-connections"]', side: 'bottom', align: 'end' },
  { id: 'deviceSharing', route: 'workbench', element: '[data-tour="device-sharing"]', side: 'bottom', align: 'end' },
  { id: 'fileDelivery', route: 'workbench', element: '[data-tour="remote-connections"]', side: 'bottom', align: 'end' },
  { id: 'transferDirectory', route: 'settings', preparation: 'settingsConnection', element: `${settings} [data-tour="transfer-directory"]`, fallbackElement: `${settings} [data-tour="settings-connection"]` },
  { id: 'settingsUpdates', route: 'settings', preparation: 'settingsUpdates', element: `${settings} [data-tour="settings-updates"]` },
  { id: 'notifications', route: 'workbench', element: '[data-tour="notification-entry"]', side: 'bottom', align: 'end' },
]

export const productTourFeatureSteps = featureSteps.map((step) => ({ ...step, disableActiveInteraction: true }))
