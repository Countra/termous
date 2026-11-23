import type { ForwardInstance } from '#entities/forward'
import type { NoteReference, NoteResource } from './types.ts'

export function noteResourceKey(reference: NoteReference) {
  return `${reference.kind}:${reference.id}`
}

export function matchesNoteTerminal(references: readonly NoteReference[], session: {
  kind: string; status: string; host_id?: string; ssh_profile_id?: string
}) {
  return session.kind === 'ssh' && session.status === 'connected' && references.some(ref =>
    (ref.kind === 'host' && ref.id === session.host_id) ||
    (ref.kind === 'ssh_profile' && ref.id === session.ssh_profile_id))
}

export function isTerminalDraftSafe(text: string) {
  return text.trim().length > 0 && Array.from(text).every(character => {
    const point = character.codePointAt(0)!
    return point >= 32 && (point < 127 || point > 159) && point !== 0x2028 && point !== 0x2029
  })
}

type Listener = Pick<ForwardInstance, 'profile_id' | 'host_id' | 'ssh_profile_id' | 'mode' | 'status' | 'bound_address' | 'bind_host' | 'bind_port' | 'target_host' | 'target_port'>

export function noteForwardUrl(reference: NoteReference, listeners: readonly Listener[], route?: NoteResource['forwardRoute']) {
  if (reference.kind !== 'forward_profile' || !['http', 'https'].includes(reference.scheme ?? '') || route?.mode !== 'local' || route.id !== reference.id) return
  // 配置编辑或主机默认 SSH 连接切换后，仍在运行的旧实例可能指向另一个服务。
  const listener = listeners.find(item => item.status === 'running' && item.profile_id === route.id &&
    item.host_id === route.host_id && item.ssh_profile_id === route.ssh_profile_id && item.mode === route.mode &&
    item.target_host === route.target_host && item.target_port === route.target_port &&
    item.bind_host === route.bind_host && item.bind_port === route.bind_port)
  return runningForwardUrl(reference.scheme, reference.path, listener?.bound_address)
}

export function runningForwardUrl(scheme: string | undefined, path: string | undefined, boundAddress: string | undefined) {
  if (scheme !== 'http' && scheme !== 'https') return
  const match = /^(\[[\da-f:]+\]|[\w.-]+):(\d+)$/i.exec(boundAddress ?? '')
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535) return
  const host = match[1] === '0.0.0.0' ? '127.0.0.1' : match[1] === '[::]' ? '[::1]' : match[1]
  try {
    const base = new URL(`${scheme}://${host}:${match[2]}`)
    const route = path || '/'
    if (/^[a-z][a-z\d+.-]*:/i.test(route) || route.startsWith('//') || route.includes('\\')) return
    const resolved = new URL(route, base)
    return resolved.origin === base.origin ? resolved.href : undefined
  } catch {
    return
  }
}
