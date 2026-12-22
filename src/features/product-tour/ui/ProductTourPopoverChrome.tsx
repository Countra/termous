import {
  Activity,
  ArrowDownUp,
  Bookmark,
  Bot,
  Cable,
  CircleCheck,
  ClipboardList,
  CodeXml,
  Compass,
  DatabaseBackup,
  Download,
  FileCode2,
  FolderOpen,
  FolderDown,
  HardDrive,
  History,
  KeyRound,
  MonitorSmartphone,
  Network,
  NotebookPen,
  PanelRightOpen,
  Pencil,
  PlugZap,
  RefreshCw,
  Search,
  Send,
  Server,
  ServerCog,
  Settings2,
  Share2,
  ShieldCheck,
  SquareTerminal,
  Wand2,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { ProductTourStepId } from '../model/productTourSteps.ts'

const stepIcons = {
  welcome: Compass,
  vaultNav: KeyRound,
  vaultActions: Wand2,
  credentialEditor: ShieldCheck,
  hostsNav: Server,
  hostEditor: ServerCog,
  hostConnections: Network,
  hostEnvironments: ServerCog,
  fileProfiles: FolderOpen,
  topbarConnect: PlugZap,
  workbench: SquareTerminal,
  workbenchStatus: Activity,
  workbenchTools: PanelRightOpen,
  terminalCompletion: SquareTerminal,
  workbenchFiles: FolderOpen,
  workbenchNotes: NotebookPen,
  commandConsole: SquareTerminal,
  commandEnvironment: Settings2,
  files: FolderOpen,
  filesClipboard: ClipboardList,
  filesMountDirectory: HardDrive,
  filesBookmarks: Bookmark,
  filesLocalDirectory: FolderDown,
  filesTransfers: ArrowDownUp,
  mounts: HardDrive,
  mountDevelopment: CodeXml,
  mountsRuntime: ArrowDownUp,
  forwards: Cable,
  snippets: FileCode2,
  audit: ClipboardList,
  settings: Settings2,
  settingsTerminal: SquareTerminal,
  settingsMount: HardDrive,
  settingsMcp: PlugZap,
  settingsSkills: Download,
  settingsAgent: Bot,
  settingsData: DatabaseBackup,
  settingsUpdates: RefreshCw,
  finish: CircleCheck,
  desktop: PanelRightOpen,
  desktopConnect: PlugZap,
  desktopTools: Settings2,
  desktopFiles: ArrowDownUp,
  desktopPresentation: MonitorSmartphone,
  desktopQuality: Network,
  settingsDesktop: Settings2,
  automationEntry: Wand2,
  automationLibrary: FolderOpen,
  automationEditor: FileCode2,
  automationChain: Workflow,
  automationPreview: PanelRightOpen,
  automationSource: Search,
  automationTrial: Wand2,
  automationAnalysis: Wand2,
  automationExchange: ArrowDownUp,
  automationVersions: History,
  automationHistory: ClipboardList,
  automationWindow: PanelRightOpen,
  settingsModels: ServerCog,
  agent: Bot,
  agentContext: FolderOpen,
  agentEnvironment: SquareTerminal,
  agentHostDesktop: ShieldCheck,
  agentWorkspace: FolderOpen,
  agentExtensions: PlugZap,
  agentApproval: ShieldCheck,
  agentWindow: Bot,
  extensionsMcp: PlugZap,
  extensionsInstallation: Download,
  extensionsSkills: FileCode2,
  extensionsSearch: Compass,
  settingsNetwork: Network,
  account: KeyRound,
  cloudSync: ArrowDownUp,
  cloudDeviceName: MonitorSmartphone,
  cloudSecurity: ShieldCheck,
  cloudSessions: History,
  remoteDevices: Network,
  remoteViewing: MonitorSmartphone,
  remoteAutomation: Workflow,
  remotePermissions: ShieldCheck,
  localConnections: ServerCog,
  remoteConnections: MonitorSmartphone,
  deviceSharing: Share2,
  fileDelivery: Send,
  transferDirectory: FolderDown,
  notifications: ClipboardList,
  globalSearch: Search,
  notesLibrary: NotebookPen,
  noteEditing: Pencil,
  noteForwarding: Cable,
  codingAgent: CodeXml,
  codingAgentSessions: FolderOpen,
  codingAgentMessages: SquareTerminal,
  codingAgentReceipts: ClipboardList,
  codingAgentCrossDevice: MonitorSmartphone,
} satisfies Record<ProductTourStepId, LucideIcon>

export interface ProductTourPopoverDecoration {
  stepId: ProductTourStepId
  titleIcon: HTMLElement
  closeIcon: HTMLElement
  release: () => void
}

interface ProductTourPopoverChromeProps {
  decoration: ProductTourPopoverDecoration | null
}

export function ProductTourPopoverChrome({ decoration }: ProductTourPopoverChromeProps) {
  useEffect(() => () => decoration?.release(), [decoration])

  if (!decoration) {
    return null
  }
  const StepIcon = stepIcons[decoration.stepId]
  return (
    <>
      {createPortal(<StepIcon size={17} strokeWidth={1.9} />, decoration.titleIcon)}
      {createPortal(<X size={16} strokeWidth={2} aria-hidden="true" />, decoration.closeIcon)}
    </>
  )
}
