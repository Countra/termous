import { isHostDesktopTarget } from '#common/contracts'
import { observationTarget } from '../../contracts/desktopObservation.ts'
import { isRecord } from '../../contracts/validation.ts'
import { fail, rows, type Arguments, type PreparationContext } from './contracts.ts'

const windowSourcesKey = 'desktop:window_sources'

export const windowManagementTool = 'termous.desktops.windows.action'
export const windowElementTools = new Set([
  'termous.desktops.elements.inspect', 'termous.desktops.elements.read', 'termous.desktops.elements.action',
])

export function rememberWindowSources(ctx: PreparationContext, args: Arguments, output: Arguments) {
  if (ctx.name !== 'termous.desktops.sources' || args.kind !== 'window' || !Array.isArray(output.sources)) return
  const choices = new Map<string, Arguments>()
  for (const source of rows(output.sources)) {
    if (choices.size >= 512) break
    const target = observationTarget(source.target)
    if (typeof source.window_ref !== 'string' || !source.window_ref || source.window_ref.length > 128
      || target?.kind !== 'host_desktop' || target.host.kind !== 'window') continue
    choices.set(source.window_ref, { ...target })
  }
  // 一次目录占用一个现有缓存项，避免大量候选挤掉当前附着和截图引用。
  ctx.remember(windowSourcesKey, { choices: Object.fromEntries(choices), expiresAt: Date.now() + 10 * 60_000 })
}

export function selectWindowRef(ctx: PreparationContext, args: Arguments) {
  if (typeof args.window_ref !== 'string' || args.target !== undefined || args.session_id !== undefined
    || args.connection_generation !== undefined || args.profile_id !== undefined || args.host_id !== undefined) {
    fail('AGENT_ARGUMENT_INVALID', 'Supply window_ref by itself as the desktop target.')
  }
  const directory = ctx.read(windowSourcesKey)
  const choices = directory?.choices
  const target = isRecord(choices) && Object.prototype.hasOwnProperty.call(choices, args.window_ref) ? choices[args.window_ref] : undefined
  if (!isHostDesktopTarget(target) || typeof directory?.expiresAt !== 'number' || directory.expiresAt <= Date.now()) windowSelectionRequired()
  return target
}

export function windowSelectionRequired(): never {
  return fail('AGENT_WINDOW_SELECTION_REQUIRED', 'Choose the intended local window with termous.desktops.sources and termous.desktops.attach.', {
    kind: 'reread', tool: 'termous.desktops.sources', arguments: { kind: 'window' },
  })
}

export function checkWindowManagement(attachment: Arguments, action: unknown) {
  const capability = action === 'restore_minimized' ? 'window_restore_minimized' : 'window_management'
  if (!isRecord(attachment.capabilities) || attachment.capabilities[capability] !== true) {
    fail('AGENT_DESKTOP_CAPABILITY_UNSUPPORTED', 'The selected window does not advertise the requested window management capability. Read its current state or ask the user to handle it.', 'user_action')
  }
}
