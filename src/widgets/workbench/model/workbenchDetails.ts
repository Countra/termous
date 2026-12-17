import { supportsSessionTool, type Session } from '#entities/session'

export type DetailsTabKey =
  | 'overview'
  | 'files'
  | 'system'
  | 'monitor'
  | 'processes'
  | 'services'
  | 'crontab'
  | 'docker'
  | 'firewall'
  | 'forwards'
  | 'aliases'
  | 'snippets'
  | 'notes'

export function parseDetailsTabKey(value: unknown): DetailsTabKey {
  return value === 'files' ||
    value === 'system' ||
    value === 'monitor' ||
    value === 'processes' ||
    value === 'services' ||
    value === 'crontab' ||
    value === 'docker' ||
    value === 'firewall' ||
    value === 'forwards' ||
    value === 'aliases' ||
    value === 'snippets' ||
    value === 'notes' ||
    value === 'overview'
    ? value
    : 'overview'
}

export function isWorkbenchDetailsTabAvailable(tab: DetailsTabKey, runtime?: NonNullable<Session['ssh_runtime']>) {
  switch (tab) {
    case 'services': case 'crontab': case 'docker': case 'firewall': case 'aliases':
    case 'monitor': case 'processes':
      return supportsSessionTool(runtime, tab)
    case 'system':
      // 探测失败时保留系统信息页作为重试入口。
      return runtime?.status !== 'ready' || supportsSessionTool(runtime, 'inventory')
    default:
      return true
  }
}
