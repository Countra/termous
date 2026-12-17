export type CommandExecutionMode = 'interactive' | 'isolated'

export interface CommandEnvironmentSummary {
  name?: string
  cwd?: string
  shell?: string
  preset_id?: string
  revision?: number
  variable_names?: string[]
}

export function decodeCommandExecutionMode(value: unknown): CommandExecutionMode | undefined {
  if (value === undefined || value === 'interactive' || value === 'isolated') return value
  throw new Error('命令执行方式无效')
}

// 审批和任务快照只接受公开摘要，不能将上下文标识、变量值或 PATH 明细带到视图。
export function decodeCommandEnvironment(value: unknown): CommandEnvironmentSummary | undefined {
  if (value === undefined) return
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('命令环境摘要无效')
  const { name, cwd, shell, preset_id, revision, variable_names } = value as Record<string, unknown>
  if ((name !== undefined && typeof name !== 'string') || (cwd !== undefined && typeof cwd !== 'string')
    || (shell !== undefined && typeof shell !== 'string') || (preset_id !== undefined && typeof preset_id !== 'string')
    || (revision !== undefined && (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0))
    || (variable_names != null && (!Array.isArray(variable_names) || variable_names.length > 65
      || !variable_names.every(key => typeof key === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key))))) {
    throw new Error('命令环境摘要字段无效')
  }
  return { name, cwd, shell, preset_id, revision, variable_names: variable_names ?? [] }
}

export function describeCommandEnvironment(summary: CommandEnvironmentSummary, temporary: string) {
  return [summary.name || summary.preset_id || temporary, summary.revision ? 'v' + summary.revision : '',
    summary.cwd, summary.shell, summary.variable_names?.join(', ')].filter(Boolean).join(' · ')
}
