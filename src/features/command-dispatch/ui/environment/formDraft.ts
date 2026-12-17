import type { EnvironmentDraft } from '../../model/commandEnvironment'

export function validEnvironmentName(name: string) {
  return !!name.trim() && !/[\r\n\0]/.test(name) && new TextEncoder().encode(name.trim()).length <= 128
}

// 版本更新会使已绑定的上下文失效。按实际提交的内容比较，忽略空路径行和变量顺序。
export function environmentDraftChanged(initial: EnvironmentDraft, current: EnvironmentDraft) {
  if (initial === current) return false
  if (initial.cwd !== current.cwd || initial.shell !== current.shell
    || initial.paths !== current.paths.split(/\r?\n/).filter(Boolean).join('\n')
    || initial.variables.length !== current.variables.length) return true
  if (initial.variables === current.variables) return false
  const variables = new Map(current.variables.map(row => [row.name, row.value]))
  return initial.variables.some(row => variables.get(row.name) !== row.value)
}
