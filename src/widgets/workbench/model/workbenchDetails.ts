import type { Session } from '#entities/session'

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

const linuxToolTabs = new Set<DetailsTabKey>(['services', 'crontab', 'docker', 'firewall', 'aliases'])

export function isWorkbenchDetailsTabAvailable(tab: DetailsTabKey, runtime?: NonNullable<Session['ssh_runtime']>) {
  if (!runtime) return true
  if (linuxToolTabs.has(tab)) return runtime.linux_tools
  if (tab === 'monitor' || tab === 'processes') {
    return runtime.status === 'ready' && (!runtime.observability || Boolean(
      tab === 'monitor' ? runtime.observability.monitor : runtime.observability.process,
    ))
  }
  return true
}
