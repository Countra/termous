import type { SSHRuntime } from './types.ts'

type Runtime = SSHRuntime | undefined
type Capabilities = NonNullable<SSHRuntime['observability']>
type Tool = Exclude<keyof NonNullable<SSHRuntime['tools']>, 'command_mode' | 'shells' | 'supports_isolated' | 'execution_environment'> | 'monitor' | 'processes' | 'directory_follow'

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

function legacyPlatform(runtime: Runtime) {
  return !runtime || runtime.platform === 'linux' || runtime.platform === 'windows'
}

// 仅旧版未提供能力合同的会话按历史规则回退。显式缺少的端口不能用平台默认值补齐。
export function supportsSessionTool(runtime: Runtime, tool: Tool): boolean {
  if (!runtime) return true
  if (runtime.status !== 'ready') return false
  if (tool === 'monitor' || tool === 'processes') {
    if (!runtime.observability && !runtime.tools) return legacyPlatform(runtime)
    return Boolean(tool === 'monitor' ? runtime.observability?.monitor : runtime.observability?.process)
  }
  if (tool === 'directory_follow') return runtime.directory_follow === true
  if (runtime.tools) return runtime.tools[tool] === true
  return legacyPlatform(runtime) && (tool === 'inventory' || runtime.linux_tools === true)
}

export function sessionCommandMode(runtime: Runtime) {
  if (!runtime) return 'interactive'
  if (runtime.status === 'probing' || runtime.status === 'unknown') return runtime.status
  if (runtime.status !== 'ready') return 'unsupported'
  if (runtime.tools) {
    const mode = runtime.tools.command_mode
    return mode === 'interactive' || mode === 'isolated' ? mode : 'unsupported'
  }
  if (!legacyPlatform(runtime)) return 'unsupported'
  return runtime.isolated_command ? 'isolated' : 'interactive'
}

export function monitorCapabilities(runtime: Runtime, snapshotPlatform?: string) {
  return runtime?.observability?.monitor ??
    (runtime?.platform === 'windows' || snapshotPlatform === 'windows' ? windowsMonitor : linuxMonitor)
}

export function processCapabilities(runtime: Runtime) {
  return runtime?.observability?.process ?? (runtime?.platform === 'windows' ? windowsProcess : linuxProcess)
}
