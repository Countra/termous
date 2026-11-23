import type { NoteReference } from './types.ts'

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
