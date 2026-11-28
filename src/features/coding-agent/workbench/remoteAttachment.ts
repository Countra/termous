import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { asRecord } from '#common/coding-workbench'
import { isTransientRemoteReadError, RemoteError, type RemoteClient } from '#entities/remote-control'

export interface AttachmentTarget { client: RemoteClient; grantId: string; generation: string; sessionId?: string; management?: NonNullable<Parameters<RemoteClient['coding']>[0]['management']> }
export interface DraftFile { file: File; kind: 'text' | 'image'; id: string; offset: number; resource?: string; digest?: string }
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

export function remoteDraftFile(file: File): DraftFile {
  const kind = imageTypes.has(file.type) ? 'image' : 'text'
  if (!file.size || (file.type.startsWith('image/') && kind !== 'image') || file.size > (kind === 'image' ? 10 * 1024 * 1024 : 12 * 1024)) throw new Error(file.name + ' · coding_attachment_invalid')
  return { file, kind, id: crypto.randomUUID(), offset: 0 }
}

export async function uploadRemoteFile(target: AttachmentTarget, draft: DraftFile, signal?: AbortSignal, progress?: (text: string) => void) {
  const { client, ...binding } = target
  const { file, kind } = draft
  if (draft.resource) return draft.resource
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (kind === 'text') new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (!draft.digest) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    draft.digest = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
  }
  while (draft.offset < file.size) {
    signal?.throwIfAborted()
    const data = bytes.subarray(draft.offset, draft.offset + 16384)
    progress?.(file.name + ' · ' + Math.floor(draft.offset / file.size * 100) + '%')
    const request = { ...binding, action: Action.ATTACHMENT_CHUNK, operationId: draft.id,
      attachment: { name: file.name, kind, total: file.size, offset: draft.offset, data, digest: draft.digest } }
    // 主机按上传 ID、偏移和字节去重；只重试这一块，执行命令仍走回执查询。
    const response = await client.coding(request, signal).catch(error => {
      signal?.throwIfAborted()
      if (!isTransientRemoteReadError(error) && !(error instanceof RemoteError && error.uncertain)) throw error
      return client.coding(request, signal)
    })
    const result = asRecord(response)
    if (result.received !== draft.offset + data.length || result.received === file.size && typeof result.attachment_id !== 'string') throw new Error('coding_attachment_invalid')
    draft.offset += data.length
    if (result.received === file.size) draft.resource = result.attachment_id as string
  }
  if (!draft.resource) throw new Error('coding_attachment_invalid')
  return draft.resource
}
