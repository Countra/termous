import {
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
  KeyRound,
  MonitorSmartphone,
  Network,
  NotebookPen,
  PanelRightOpen,
  Pencil,
  PlugZap,
  Search,
  Server,
  ServerCog,
  Settings2,
  ShieldCheck,
  SquareTerminal,
  Wand2,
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
  fileProfiles: FolderOpen,
  topbarConnect: PlugZap,
  workbench: SquareTerminal,
  workbenchTools: PanelRightOpen,
  files: FolderOpen,
  filesBookmarks: Bookmark,
  filesLocalDirectory: FolderDown,
  filesTransfers: ArrowDownUp,
  mounts: HardDrive,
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
  finish: CircleCheck,
  desktop: PanelRightOpen,
  desktopConnect: PlugZap,
  desktopTools: Settings2,
  desktopFiles: ArrowDownUp,
  desktopQuality: Network,
  settingsDesktop: Settings2,
  automationEntry: Wand2,
  automationLibrary: FolderOpen,
  automationEditor: FileCode2,
  automationPreview: PanelRightOpen,
  automationAnalysis: Wand2,
  automationExchange: ArrowDownUp,
  automationHistory: ClipboardList,
  automationWindow: PanelRightOpen,
  settingsModels: ServerCog,
  agent: Bot,
  agentContext: FolderOpen,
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
  remoteDevices: Network,
  remotePermissions: ShieldCheck,
  notifications: ClipboardList,
  globalSearch: Search,
  notesLibrary: NotebookPen,
  noteEditing: Pencil,
  noteForwarding: Cable,
  codingAgent: CodeXml,
  codingAgentSessions: FolderOpen,
  codingAgentMessages: SquareTerminal,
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
