import type { DesktopPermission, DesktopPermissionResult, DesktopPermissionsBridge, RemotePolicy } from '#common/contracts'

export function sharedDesktopPermissions(policy: RemotePolicy) {
  const full = policy.access_mode === 'full'
  const screen = policy.enabled && (full || policy.host_desktop?.observe === true)
  return { screen, input: screen && (full || policy.host_desktop?.control === true) }
}

export function missingPermission(result: DesktopPermissionResult, input: boolean): DesktopPermission | undefined {
  if (result.error) return
  if (result.screen === 'denied' || result.captureDenied) return 'screen'
  if (result.screen === 'allowed' && input && result.input === 'denied') return 'input'
}

// 只广播已经保存的策略。编辑器中的乐观预览和未保存草稿不能触发系统检查。
type PolicyListener = (generation: string, policy: RemotePolicy) => void
const listeners = new Set<PolicyListener>()

export function onDesktopPolicySaved(listener: PolicyListener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function desktopPolicySaved(generation: string, policy: RemotePolicy) {
  for (const listener of listeners) listener(generation, policy)
}

const checks = new WeakMap<DesktopPermissionsBridge, { input: boolean; task: Promise<DesktopPermissionResult> }>()
export function checkDesktopPermissions(bridge: DesktopPermissionsBridge, input: boolean) {
  const active = checks.get(bridge)
  if (active && (active.input || !input)) return active.task
  const task = (async (): Promise<DesktopPermissionResult> => {
    if (active) await active.task
    try { return await bridge.check(input) }
    catch { return { screen: 'unavailable', input: 'unavailable', error: 'unavailable' } }
  })().finally(() => {
    if (checks.get(bridge)?.task === task) checks.delete(bridge)
  })
  checks.set(bridge, { input, task })
  return task
}
