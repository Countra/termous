import type { CommandExecutionMode } from '#common/contracts'
import type { CommandDispatchTaskInput, CommandEnvironmentValues, CommandExecutionContext } from '#entities/command-dispatch'
import type { Session } from '#entities/session'

export type DispatchMode = 'auto' | 'configured' | CommandExecutionMode
export type CommandContextMap = ReadonlyMap<string, CommandExecutionContext>
export interface EnvironmentDraft {
  cwd: string
  shell: string
  paths: string
  variables: { name: string; value: string }[]
}

export function environmentDraft(source: CommandEnvironmentValues = {}): EnvironmentDraft {
  return {
    cwd: source.cwd ?? '', shell: source.shell ?? '', paths: source.path_entries?.join('\n') ?? '',
    variables: Object.entries(source.env ?? {}).map(([name, value]) => ({ name, value })),
  }
}

export type EnvironmentTarget = Session | { platform: 'linux' | 'windows'; shells: readonly string[] }

export function environmentCapabilities(target: EnvironmentTarget) {
  return 'platform' in target ? target : {
    platform: target.ssh_runtime?.platform,
    shells: target.ssh_runtime?.tools?.shells ?? [],
  }
}

export function environmentValues(draft: EnvironmentDraft, target: EnvironmentTarget) {
  const { platform, shells } = environmentCapabilities(target)
  const windows = platform === 'windows'
  const absolute = (path: string) => (windows ? /^[a-z]:[\\/]/i : /^\//).test(path) && !/[\r\n\0]/.test(path) && bytes(path) <= 1024
  const bytes = (value: string) => new TextEncoder().encode(value).byteLength
  if (draft.cwd && !absolute(draft.cwd)) return 'invalidCwd'
  if (draft.shell && !shells.includes(draft.shell)) return 'invalidShell'
  const paths = draft.paths.split(/\r?\n/).filter(path => path.length)
  if (paths.length > 16 || paths.some(path => !absolute(path) || path.includes(windows ? ';' : ':'))) return 'invalidPaths'
  const names = new Set<string>()
  let size = bytes(draft.cwd + paths.join('')) + paths.length
  if (draft.variables.length > 64) return 'invalidVariable'
  for (const { name, value } of draft.variables) {
    if (!name && !value) return 'missingVariableName'
    const key = windows ? name.toUpperCase() : name
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name) || names.has(key) || key.toUpperCase() === 'PATH') return 'invalidVariable'
    if (/[\r\n\0]/.test(value) || bytes(value) > 4096) return 'invalidValue'
    names.add(key)
    size += bytes(name) + bytes(value) + 2
  }
  if (size > 16384) return 'tooLarge'
  return { cwd: draft.cwd, shell: draft.shell, path_entries: paths,
    env: Object.fromEntries(draft.variables.map(({ name, value }) => [name, value])) }
}

export function environmentSessionKey(session: Session) {
  return JSON.stringify([session.id, session.ssh_profile_id, session.started_at, session.connected_at])
}

export function supportsMode(session: Session, mode: DispatchMode) {
  if (mode === 'auto') return true
  const runtime = session.ssh_runtime
  if (runtime?.status !== 'ready' || !runtime.tools) return false
  // 旧版虽声明默认模式，但不接受显式 execution_mode，只允许沿用会话默认值。
  if (mode === 'interactive') return typeof runtime.tools.execution_environment === 'boolean' && runtime.tools.command_mode === 'interactive'
  return runtime.tools.execution_environment === true && (runtime.tools.supports_isolated === true || runtime.tools.command_mode === 'isolated')
}

type DispatchOptions = Pick<CommandDispatchTaskInput, 'execution_mode' | 'context_id' | 'target_contexts'>

export function dispatchOptions(mode: DispatchMode, targets: Session[], contexts: CommandContextMap): DispatchOptions | null {
  if (mode === 'auto') return {}
  if (!targets.length || !targets.every(target => supportsMode(target, mode))) return null
  if (mode !== 'configured') return { execution_mode: mode }
  const mappings = []
  for (const target of targets) {
    const context = contexts.get(environmentSessionKey(target))
    if (!context?.context_id || context.session_id !== target.id) return null
    mappings.push({ session_id: target.id, context_id: context.context_id })
  }
  return mappings.length === 1 ? { execution_mode: 'isolated', context_id: mappings[0]!.context_id }
    : { execution_mode: 'isolated', target_contexts: mappings }
}
