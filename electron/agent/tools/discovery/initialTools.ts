import type { ObservationTarget } from '../../contracts/desktopObservation.ts'
import type { RuntimeResourceBinding } from '../../contracts/resourceBindings.ts'
import { capabilityToolName } from '../runtimeCapabilityCatalog.ts'
import type { ToolCapability } from '../../contracts/toolCapabilities.ts'
import { mergeEntryQueues } from './entries.ts'

interface InitialToolEntry { original: string; trusted: boolean; capability?: ToolCapability }

// 历史目标仅选择声明入口，不恢复连接、附着或输入授权。
export function initialTools(entries: readonly InitialToolEntry[], bindings: readonly RuntimeResourceBinding[],
  available: (name: string) => boolean, target?: ObservationTarget): string[] {
  const kinds = new Set<string>(bindings.map(binding => binding.kind))
  if (entries.some(entry => entry.trusted && entry.original.startsWith('termous.local.'))) kinds.add('local')
  if (target) kinds.add(target.kind === 'host_desktop' ? 'host_desktop' : 'desktop_session')
  const priority = (entry: InitialToolEntry, kind: string) => entry.capability?.discovery.preload?.find(rule =>
    rule.bindings.includes(kind) && capabilityToolName(entry.capability!, rule.tool) === entry.original)?.priority
  const queue = (kind: string) => entries
    .filter(entry => entry.trusted && available(entry.original) && priority(entry, kind) !== undefined)
    .sort((a, b) => priority(a, kind)! - priority(b, kind)! || a.original.localeCompare(b.original)).map(entry => entry.original)
  const names = mergeEntryQueues([...kinds].sort().map(queue), 8)
  // 默认入口和其他资源的首轮顺序保持不变。未固定的 SSH 环境仅补空位，不触发连接或查询。
  const initial = [...new Set([...names, ...queue('default')])].slice(0, 8)
  const ssh = bindings.find(binding => binding.kind === 'ssh_session' || binding.kind === 'ssh_profile')
  if (initial.length === 8 || !ssh || ssh.environment_preset_id) return initial
  return [...new Set([...initial, ...queue('ssh_unpinned')])].slice(0, 8)
}
