import { decodeCommandEnvironment } from '#common/contracts'
import type {
  CommandBindingChange, CommandBindingList, CommandEnvironmentPreset, CommandEnvironmentValues, CommandExecutionContext,
  CommandTemplateBinding, CommandTemplateInfo,
} from '#entities/command-dispatch'

export function contextSummary(raw: CommandExecutionContext) {
  if (typeof raw?.session_id !== 'string' || !raw.session_id || typeof raw.context_id !== 'string' || !raw.context_id) {
    throw new Error('命令上下文标识无效')
  }
  return { ...decodeCommandEnvironment(raw), session_id: raw.session_id, context_id: raw.context_id }
}

function validRevision(n: unknown): n is number {
  return typeof n === 'number' && n > 0 && Number.isSafeInteger(n)
}

function checkPlatforms(value: CommandTemplateInfo['platforms']) {
  if (!Array.isArray(value) || !value.length || new Set(value).size !== value.length || !value.every(p => p === 'linux' || p === 'windows')) {
    throw new Error('执行环境平台无效')
  }
  return value
}

function binding(raw: CommandTemplateBinding): CommandTemplateBinding {
  if (typeof raw?.id !== 'string' || !raw.id || !validRevision(raw.revision) ||
    typeof raw.ssh_profile_id !== 'string' || !raw.ssh_profile_id ||
    raw.route_changed !== undefined && typeof raw.route_changed !== 'boolean') {
    throw new Error('执行环境关联无效')
  }
  return { id: raw.id, ssh_profile_id: raw.ssh_profile_id, revision: raw.revision,
    route_changed: raw.route_changed }
}

function templateBindings(raw: CommandTemplateBinding[]) {
  const items = raw.map(binding)
  if (new Set(items.map(item => item.id)).size !== items.length ||
    new Set(items.map(item => item.ssh_profile_id)).size !== items.length) {
    throw new Error('模板关联重复')
  }
  return items
}

export function bindingList(raw: CommandBindingList, change?: CommandBindingChange): CommandBindingList {
  if (!validRevision(raw.revision) || typeof raw.impact_token !== 'string' || !raw.impact_token) {
    throw new Error('执行环境关联版本无效')
  }
  const items = templateBindings(raw.items)
  if (change) {
    // 增删关联不改变模板内容版本。命令台会直接使用这份回执创建上下文。
    const active = new Set(items.filter(item => !item.route_changed).map(item => item.ssh_profile_id))
    const removed = new Set(change.remove)
    if (raw.revision !== change.expected_revision || change.add?.some(id => !active.has(id)) || items.some(item => removed.has(item.id))) {
      throw new Error('模板关联回执与确认范围不匹配')
    }
  }
  return { revision: raw.revision, impact_token: raw.impact_token, items }
}

// 只投影公开字段。列表、预览和关联确认不持有变量值或实际 PATH 条目。
export function templateSummary(raw: CommandTemplateInfo): CommandTemplateInfo {
  const summary = decodeCommandEnvironment(raw)
  if (!summary?.name || !summary.revision || typeof raw.id !== 'string' || !raw.id) throw new Error('模板摘要无效')
  return { id: raw.id, name: summary.name, revision: summary.revision, shell: summary.shell, cwd: summary.cwd,
    variable_names: summary.variable_names ?? [], platforms: checkPlatforms(raw.platforms), bindings: templateBindings(raw.bindings) }
}

export function presetSummary(raw: CommandEnvironmentPreset): CommandEnvironmentPreset {
  const summary = decodeCommandEnvironment(raw)
  if (!summary?.name || !summary.revision ||
    ((raw.template_id !== undefined || raw.template_revision !== undefined)
      && (typeof raw.template_id !== 'string' || !raw.template_id || !validRevision(raw.template_revision)))) {
    throw new Error('命令环境预设无效')
  }
  return { ...summary, ...binding(raw), name: summary.name,
    route_confirmation: typeof raw.route_confirmation === 'string' ? raw.route_confirmation : undefined,
    template_id: raw.template_id, template_revision: raw.template_revision,
    platforms: raw.platforms === undefined ? undefined : checkPlatforms(raw.platforms) }
}

export function environmentContent(raw: CommandEnvironmentValues) {
  if (raw.env != null && (typeof raw.env !== 'object' || Array.isArray(raw.env) || Object.values(raw.env).some(value => typeof value !== 'string'))
    || raw.path_entries != null && (!Array.isArray(raw.path_entries) || raw.path_entries.some(value => typeof value !== 'string'))) {
    throw new Error('命令环境预设内容无效')
  }
  return { env: raw.env, path_entries: raw.path_entries }
}
