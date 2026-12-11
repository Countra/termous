import type { Session } from '#entities/session'

type Runtime = Session['ssh_runtime']
type Capabilities = NonNullable<NonNullable<Runtime>['observability']>

const linuxMonitor: NonNullable<Capabilities['monitor']> = {
  minimum_interval_seconds: 2, cpu_cores: true, load_average: true, swap: true, disk_io: true,
}
const windowsMonitor: NonNullable<Capabilities['monitor']> = {
  minimum_interval_seconds: 5, cpu_cores: false, load_average: false, swap: false, disk_io: false,
}
const linuxProcess: NonNullable<Capabilities['process']> = {
  default_sort: 'cpu', sort_options: ['cpu', 'memory', 'runtime', 'pid', 'name'],
  port_filter: true, terminate: true, usage_percent: true, context_details: true,
}
const windowsProcess: NonNullable<Capabilities['process']> = {
  default_sort: 'memory', sort_options: ['memory', 'runtime', 'pid', 'name'],
  port_filter: false, terminate: false, usage_percent: false, context_details: false,
}

export function monitorCapabilities(runtime: Runtime, snapshotPlatform?: 'windows') {
  return runtime?.observability?.monitor ??
    (runtime?.platform === 'windows' || snapshotPlatform === 'windows' ? windowsMonitor : linuxMonitor)
}

export function processCapabilities(runtime: Runtime) {
  return runtime?.observability?.process ?? (runtime?.platform === 'windows' ? windowsProcess : linuxProcess)
}

export function hasMonitorSource(runtime: Runtime) {
  return !runtime || (runtime.status === 'ready' && (!runtime.observability || Boolean(runtime.observability.monitor)))
}
