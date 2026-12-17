import type { AgentTool } from '@earendil-works/pi-agent-core'
import { isRecord } from '../../contracts/validation.ts'
import type { ToolDeclarationState } from '../../contracts/toolCapabilities.ts'
import type { RuntimeToolRegistry } from '../runtimeToolRegistry.ts'
import type { ToolNavigation } from '../recovery/contracts.ts'

const dispatch = 'termous.commands.dispatch'
const presets = 'termous.commands.presets.list'
const temporary = 'termous.commands.contexts.create'

interface EnvironmentCatalog {
  registry: RuntimeToolRegistry
  declaration(name: string, published: readonly AgentTool[]): ToolDeclarationState
}

// 仅信任本轮内置工具和裁剪后的参数。目录文本可能被折叠，也可能含外部同名描述。
export function commandEnvironmentTools(discovery: EnvironmentCatalog, published: readonly AgentTool[]) {
  const state = (name: string) => discovery.declaration(name, published).status
  const commands = state(dispatch)
  const list = state(presets)
  const create = state(temporary)
  const schema = discovery.registry.entries.find(entry => entry.trusted && entry.original === dispatch)?.tool.parameters
  const fields = isRecord(schema) && isRecord(schema.properties) ? schema.properties : {}
  return {
    active: [commands, list, create].includes('declared'),
    dispatch: commands !== 'unavailable',
    reference: commands !== 'unavailable' && 'environment_ref' in fields,
    presets: list !== 'unavailable',
    temporary: create !== 'unavailable',
    catalog: state('termous.environments.list') !== 'unavailable',
    detail: state('termous.environments.get') !== 'unavailable',
    bindings: state('termous.environments.templates.bindings.list') !== 'unavailable',
    createPreset: state('termous.environments.presets.create') !== 'unavailable',
    createTemplate: state('termous.environments.templates.create') !== 'unavailable',
    readValues: state('termous.environments.values.read') !== 'unavailable',
    available: (name: string) => state(name) !== 'unavailable',
  }
}

export type CommandEnvironmentTools = ReturnType<typeof commandEnvironmentTools>

// 只给候选动作。有效引用由实际回执提供，不从环境名称、目录、变量或历史内容推断。
export function commandEnvironmentNavigation(name: string, data: Record<string, unknown>, tools: CommandEnvironmentTools,
  pinned: boolean, next: string[]): ToolNavigation | undefined {
  const suggest = (tool: string, guidance: string) => ({ names: [tool], guidance, suggestion: { tool, guidance } })
  if (name === presets) {
    if (pinned || !tools.presets) return undefined
    if (!Array.isArray(data.items)) return undefined
    if (data.items.length === 0) return tools.temporary
      ? suggest(temporary, '本会话暂无可用预设。需要复用目录、解释器或普通变量时，可创建临时环境。')
      : undefined
    if (!data.items.some(item => isRecord(item) && typeof item.preset_id === 'string' && item.preset_id
      && Number.isSafeInteger(item.revision) && Number(item.revision) > 0)) return undefined
    if (tools.reference) {
      return suggest(dispatch, '单目标命令可按任务选择匹配项，逐条传入其 environment_ref。recently_succeeded 仅供参考。')
    }
    return tools.temporary ? suggest(temporary, '按需选用本会话返回的预设及版本，或创建临时环境。') : undefined
  }
  if (name === temporary && !pinned && tools.dispatch && isRecord(data.context) && typeof data.context.context_id === 'string' && data.context.context_id) {
    return suggest(dispatch, tools.reference
      ? '可在本轮同一目标的每条相关命令中复用返回的 environment_ref。省略时沿用默认执行方式。'
      : '可在同一目标的每条相关命令中显式复用当前环境。')
  }
  if (name === 'termous.environments.list' && tools.detail && Array.isArray(data.items) && data.items.length) {
    return suggest('termous.environments.get', '按需检查匹配项的版本、管理权及可用操作。')
  }
  if (name === 'termous.environments.get' && tools.bindings && isRecord(data.item) && data.item.kind === 'template') {
    return suggest('termous.environments.templates.bindings.list', '如需核对关联，可查看此模板的影响范围。')
  }
  // 只恢复合同中的候选声明。目标检查和完整关联回执均不能证明拥有配置管理权。
  const checked = name === 'termous.environments.targets.check' && Array.isArray(data.targets) && data.targets.length
    && data.targets.every(row => isRecord(row) && typeof row.ssh_profile_id === 'string' && row.ssh_profile_id
      && typeof row.route_token === 'string' && row.route_token && row.compatible !== false)
  const complete = name === 'termous.environments.templates.bindings.list' && isRecord(data.bindings)
    && typeof data.bindings.impact_token === 'string' && data.bindings.impact_token
  if (!pinned && (checked || complete)) {
    const names = next.filter(tools.available)
    if (names.length) return { names, guidance: '按需选择配置操作。修改前核对管理权、版本和完整影响范围。' }
  }
  if (name.endsWith('.delete') && data.deleted === true && tools.catalog) {
    return suggest('termous.environments.list', '如需继续管理，可重新查询已保存的配置。')
  }
  if (!pinned && tools.presets && tools.dispatch && typeof data.id === 'string' && data.id && Number.isSafeInteger(data.revision)
    && /^termous\.environments\.(?:presets|templates)(?:\.bindings)?\.(?:create|update)$/u.test(name)) {
    return suggest(presets, '如需立即使用刚保存的环境，可在目标会话就绪后查询可用预设。配置 ID 不能直接用于命令。')
  }
  return undefined
}
