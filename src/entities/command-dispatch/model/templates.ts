import type { CommandEnvironmentOwnership, CommandEnvironmentPreset, CommandEnvironmentValues } from './types.ts'

export interface CommandTemplateBinding {
  id: string
  revision: number
  ssh_profile_id: string
  route_changed?: boolean
}

export interface CommandTemplateInfo {
  ownership?: CommandEnvironmentOwnership
  id: string
  revision: number
  name: string
  cwd?: string
  shell?: string
  variable_names: string[]
  platforms: ('linux' | 'windows')[]
  bindings: CommandTemplateBinding[]
}

export interface CommandTemplateDetail extends CommandTemplateInfo, CommandEnvironmentValues {}

export interface CommandEnvironmentCatalog {
  route_tokens?: Record<string, string>
  templates: CommandTemplateInfo[]
  presets: CommandEnvironmentPreset[]
}

export interface CommandBindingList {
  revision: number
  impact_token: string
  items: CommandTemplateBinding[]
}

export interface CommandTemplateInput extends CommandEnvironmentValues {
  keep_manager?: boolean
  route_tokens?: Record<string, string>
  name: string
  expected_revision?: number
  impact_token?: string
  ssh_profile_ids?: string[]
}

export interface CommandBindingChange {
  keep_manager?: boolean
  route_tokens?: Record<string, string>
  expected_revision: number
  impact_token: string
  add?: string[]
  remove?: string[]
}
