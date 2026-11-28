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
