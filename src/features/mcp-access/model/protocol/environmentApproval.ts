import type { McpApprovalOperation } from '#entities/mcp-access'
import { McpAccessProtocolError, requireArray, requireNonNegativeInteger, requireRecord, requireString } from './base.ts'

const actions = new Set([
  'presets.create', 'presets.update', 'presets.delete', 'templates.create', 'templates.update', 'templates.delete',
  'templates.bindings.update', 'values.read',
])
const invalid = '执行环境审批摘要不完整'
type Environment = NonNullable<McpApprovalOperation['environment']>

function identifiers(value: unknown) {
  const items = requireArray(value, invalid).map(item => requireString(item, invalid))
  if (new Set(items).size !== items.length || items.some(item => !item.trim() || /[\r\n]/.test(item))) {
    throw new McpAccessProtocolError(invalid)
  }
  return items
}

function variables(value: unknown = []) {
  const keys = identifiers(value)
  if (keys.length > 64 || keys.some(key => !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key))) throw new McpAccessProtocolError(invalid)
  return keys
}

function validChanges(action: string, env: Environment) {
  const fields = Boolean(env.fields.length || env.env_set.length || env.env_unset.length)
  const bindings = Boolean(env.add.length || env.remove.length)
  const values = Boolean(env.names.length || env.include_path_entries)
  if (action === 'values.read') return values && !fields && !bindings
  if (values || (env.kind === 'preset' && bindings)) return false
  if (action === 'templates.bindings.update') return bindings && !fields
  // 关联目标均已校验唯一且属于影响范围，创建和删除还必须覆盖该范围的全部目标。
  if (action.endsWith('.create')) {
    return !env.remove.length && (env.kind !== 'template' || env.add.length === env.ssh_profile_ids.length)
  }
  if (action.endsWith('.delete')) {
    return !fields && !env.add.length && (env.kind !== 'template' || env.remove.length === env.ssh_profile_ids.length)
  }
  return fields && !bindings
}

export function environmentApprovalOperation(value: unknown): McpApprovalOperation {
  const empty = { remote_paths: [], local_paths: [], rename_mappings: [] }
  try {
    const operation = requireRecord(value, invalid)
    const action = requireString(operation.action, invalid)
    const data = requireRecord(operation.environment, invalid)
    const { kind, source, include_path_entries = false } = data
    if (operation.domain !== 'environments' || !actions.has(action) || data.action !== action ||
        (kind !== 'preset' && kind !== 'template') || (action !== 'values.read' && !action.startsWith(`${kind}s.`)) ||
        (source !== 'user' && source !== 'external' && source !== 'builtin_agent') || typeof include_path_entries !== 'boolean') {
      throw new McpAccessProtocolError(invalid)
    }
    const name = requireString(data.name, invalid)
    const creating = action.endsWith('.create')
    const id = creating && data.id === undefined ? undefined : requireString(data.id, invalid)
    const revision = requireNonNegativeInteger(data.revision, invalid)
    const ssh_profile_ids = identifiers(data.ssh_profile_ids)
    const profiles = new Set(ssh_profile_ids)
    const profile_names: Record<string, string> = Object.create(null)
    if (data.profile_names !== undefined) {
      const labels = requireRecord(data.profile_names, invalid)
      for (const [profile, value] of Object.entries(labels)) {
        const label = requireString(value, invalid)
        if (!profiles.has(profile) || !label.trim()) throw new McpAccessProtocolError(invalid)
        profile_names[profile] = label
      }
    }
    const { add: additions = [], remove: removals = [], fields: changed = [] } = data
    const add = identifiers(additions)
    const remove = identifiers(removals)
    const fields = identifiers(changed)
    const env_set = variables(data.env_set)
    const env_unset = variables(data.env_unset)
    const names = variables(data.names)
    const environment: Environment = {
      id, revision, kind, name, source, ssh_profile_ids, profile_names, add, remove, fields, env_set, env_unset, names, include_path_entries,
    }
    if (!name.trim() || id !== undefined && !id.trim() || !creating && !revision || kind === 'preset' && ssh_profile_ids.length !== 1 ||
        operation.resource_id !== undefined && operation.resource_id !== id ||
        fields.some(field => field === 'ssh_route' ? action !== 'presets.update' : !['name', 'cwd', 'shell', 'path_entries'].includes(field)) ||
        [...add, ...remove].some(profile => !profiles.has(profile)) ||
        add.some(profile => remove.includes(profile)) || env_set.some(key => env_unset.includes(key)) ||
        !validChanges(action, environment)) {
      throw new McpAccessProtocolError(invalid)
    }
    return { ...empty, domain: 'environments', action, environment }
  } catch (error) {
    // 单条损坏的摘要只允许拒绝，不阻塞其余审批或导致远控订阅中断。
    if (error instanceof McpAccessProtocolError) return { ...empty, action: '' }
    throw error
  }
}
