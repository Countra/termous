import type { CodingAgentApprovalPreset, CodingAgentOptions, CodingAgentSettings } from '#common/coding-agent'

const fields = ['permissions', 'sandbox', 'approval', 'reviewer'] as const

export function fullAccessModeEnabled(settings: CodingAgentSettings): boolean {
  return settings.codex?.mode_availability?.full_access ?? true
}

export function selectsFullAccess(value: CodingAgentOptions): boolean {
  return value.permissions === ':danger-full-access' || value.sandbox === 'danger-full-access'
}

// 只匹配用户已编辑的完整预设；原生权限归类仍由适配器负责，不能拿配置缺省值补齐草稿。
export function permissionDraftPreset(value: CodingAgentOptions, presets: CodingAgentApprovalPreset[], fallback?: string): string | undefined {
  if (!fields.some((field) => value[field])) return fallback
  return presets.find((preset) => fields.every((field) => (value[field] || undefined) === (preset.options[field] || undefined)))?.id ?? 'custom'
}

export function replacePermissionDraft(value: CodingAgentOptions, preset: CodingAgentOptions): CodingAgentOptions {
  const result = { ...value }
  for (const field of fields) delete result[field]
  return { ...result, ...preset }
}
