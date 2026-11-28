import { Cpu, Gauge, Monitor, Settings2, ShieldCheck } from 'lucide-react'

export const codexSettingsTabs = {
  installation: { label: 'installation', icon: Cpu },
  general: { label: 'generalSettings', icon: Settings2 },
  defaults: { label: 'newSessionDefaults', icon: ShieldCheck },
  advanced: { label: 'contextSettings', icon: Gauge },
  display: { label: 'chatDisplay', icon: Monitor },
} as const

export type CodexSettingsTab = keyof typeof codexSettingsTabs
export const codexSettingsTabIds = Object.keys(codexSettingsTabs) as CodexSettingsTab[]
