import { isHostDesktopTarget } from '#common/contracts'
import { isRecord } from '../../contracts/validation.ts'
import type { RuntimeResourceBinding } from '../../contracts/resourceBindings.ts'
import { windowManagementTool } from '../preparation/desktopWindow.ts'
import type { ToolNavigation } from './contracts.ts'

export function desktopObservationNavigation(name: string, data: Record<string, unknown>, bindings: RuntimeResourceBinding[]): ToolNavigation | undefined {
  if (!['termous.desktops.get', 'termous.desktops.capture'].includes(name)) return undefined
  const error = isRecord(data.error) ? data.error : undefined
  const attachment = isRecord(data.attachment) ? data.attachment : undefined
  if (error?.code !== 'desktop_generation_stale' && !['invalidated', 'detached'].includes(String(attachment?.state))) return undefined
  const host = bindings.find(value => value.kind === 'host_desktop')
  const session = bindings.find(value => value.kind === 'desktop_session')
  const query = host?.kind === 'host_desktop' ? { tool: 'termous.desktops.sources', arguments: { kind: host.desktop_target.host.kind } }
    : session?.kind === 'desktop_session' ? { tool: 'termous.desktops.get', arguments: { session_id: session.session_id } } : undefined
  return { names: query ? [query.tool, 'termous.desktops.attach'] : ['termous.desktops.sources', 'termous.desktops.list', 'termous.desktops.attach'],
    recovery: true, observationOnly: true, ...(query ? { prerequisite: query } : {}),
    guidance: `${typeof error?.message === 'string' ? error.message : 'The observation attachment is no longer usable.'} `
      + 'get only reads an existing object; repeatedly querying the expired attachment will not restore it. '
      + (query ? `Use ${query.tool} with ${JSON.stringify(query.arguments)} to verify the original target, then termous.desktops.attach.`
        : 'Use termous.desktops.sources for a host source or termous.desktops.list for a protocol session; then use termous.desktops.attach with the verified target.')
      + ' Do not replace a bound target or replay uncertain input.',
  }
}

export function minimizedWindowNavigation(attachment: Record<string, unknown> | undefined, grantCurrent: boolean): ToolNavigation | undefined {
  if (attachment?.state !== 'ready' || typeof attachment.id !== 'string' || !attachment.id
    || !isHostDesktopTarget(attachment.target) || attachment.target.host.kind !== 'window'
    || attachment.target.host.window_state !== 'minimized'
    || !isRecord(attachment.capabilities) || attachment.capabilities.window_restore_minimized !== true) return undefined

  const control = isRecord(attachment.control) ? attachment.control.state : undefined
  // 接管、清理阻塞或未经复核的租约应继续使用各自的控制状态说明。
  if (control !== undefined && control !== 'available' && !grantCurrent) return undefined
  const args = JSON.stringify({ attachment_id: attachment.id, action: 'restore_minimized' })
  return {
    names: [windowManagementTool],
    guidance: 'This window is minimized. If the task requires a visible window and window management is unavailable, ask the user to restore it.',
    suggestion: {
      tool: windowManagementTool,
      guidance: `If the task needs capture or targeted input, use ${windowManagementTool} with ${args}. The runtime requests control approval if needed. For visual work, take a fresh screenshot on the same attachment once the restore is confirmed.`,
    },
  }
}
