import type { NoteEntry } from '@termous/remote-protocol'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { legacyNoteBody } from './legacyNoteBody'

export type NotePage = { items: NoteEntry[], nextOffset: number }
export type ReadNote = { id: string, version: string, revision?: number, title: string, body: string, addresses: string[] }

export async function listNotes(client: RemoteClient, offset: number, search: string): Promise<NotePage> {
  const response = await client.request({ operation: { case: 'notes', value: { action: { case: 'list', value: { offset, search } } } } })
  if (response.result.case !== 'notes' || response.result.value.result.case !== 'page') throw new RemoteError('remote_invalid')
  return response.result.value.result.value
}

export async function readNote(client: RemoteClient, id: string, signal: AbortSignal, previous?: ReadNote): Promise<ReadNote> {
  let version = '', offset = 0
  let bytes: Uint8Array | undefined
  do {
    signal.throwIfAborted()
    const response = await client.request({ operation: { case: 'notes', value: { action: { case: 'read', value: { id, offset, version } } } } })
    signal.throwIfAborted()
    if (response.result.case !== 'notes' || response.result.value.result.case !== 'chunk') throw new RemoteError('remote_invalid')
    const chunk = response.result.value.result.value
    if (chunk.offset !== offset || chunk.total < 1 || chunk.total > 512 * 1024 ||
        chunk.data.length !== Math.min(16384, chunk.total - offset) || !/^[a-f0-9]{64}$/.test(chunk.version) ||
        (bytes && (version !== chunk.version || bytes.length !== chunk.total))) throw new RemoteError('remote_invalid')
    if (offset === 0 && previous?.id === id && previous.version === chunk.version) return previous
    bytes ??= new Uint8Array(chunk.total)
    version = chunk.version
    bytes.set(chunk.data, offset)
    offset += chunk.data.length
  } while (offset < bytes.length)
  const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  const addresses = doc?.addresses ?? []
  if (doc?.id !== id || typeof doc.title !== 'string' || typeof doc.body !== 'string' ||
      !Array.isArray(addresses) || addresses.some(address => typeof address !== 'string')) throw new RemoteError('remote_invalid')
  if (doc.revision != null && (!Number.isSafeInteger(doc.revision) || doc.revision < 1)) throw new RemoteError('remote_invalid')
  return { id, version, revision: doc.revision, title: doc.title, body: legacyNoteBody(doc.body, doc.commands), addresses }
}
