export type WorkflowHistoryCommand =
  | { kind: 'close' | 'refresh' | 'reload'; id: string }
  | { kind: 'page'; id: string; direction: 'older' | 'newer' }
  | { kind: 'select'; id: string; version: number }
  | { kind: 'restore'; id: string; revision: number; version: number }
  | { kind: 'delete'; id: string; revision: number; versions: number[] }

export function isWorkflowHistoryCommand(value: unknown): value is WorkflowHistoryCommand {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const command = value as Record<string, unknown>
  if (typeof command.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(command.id)) return false
  const fields = (...keys: string[]) => Object.keys(command).every(key => key === 'id' || key === 'kind' || keys.includes(key))
  const version = (number: unknown) => typeof number === 'number' && Number.isSafeInteger(number) && number > 0
  switch (command.kind) {
    case 'close': case 'refresh': case 'reload': return fields()
    case 'page': return fields('direction') && (command.direction === 'older' || command.direction === 'newer')
    case 'select': return fields('version') && version(command.version)
    case 'restore': return fields('revision', 'version') && version(command.revision) && version(command.version)
    case 'delete': {
      if (!fields('revision', 'versions') || !version(command.revision) || !Array.isArray(command.versions) ||
        command.versions.length < 1 || command.versions.length > 30) return false
      const versions = new Set(command.versions)
      return versions.size === command.versions.length && [...versions].every(version)
    }
    default: return false
  }
}
