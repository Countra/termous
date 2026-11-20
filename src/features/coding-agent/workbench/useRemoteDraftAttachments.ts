import { useEffect, useRef, useState } from 'react'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { asRecord } from '#common/coding-workbench'
import type { RemoteClient } from '#entities/remote-control'

export interface AttachmentTarget { client: RemoteClient; grantId: string; generation: string; sessionId?: string }
interface DraftFile { file: File; kind: 'text' | 'image'; id: string; offset: number; resource?: string; digest?: string }
const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const chunkSize = 16384

export function useRemoteDraftAttachments(target: AttachmentTarget | undefined, onError: (message: string) => void) {
  const [files, setFiles] = useState<DraftFile[]>([])
  const [progress, setProgress] = useState('')
  const active = useRef<AbortController>(null)
  useEffect(() => () => active.current?.abort(), [])
  function add(selection: FileList | null) {
    if (!target || !selection) return
    const next = [...files]
    for (const file of selection) {
      const kind = imageTypes.has(file.type) ? 'image' : 'text'
      if (!file.size || (file.type.startsWith('image/') && kind !== 'image') || file.size > (kind === 'image' ? 10 * 1024 * 1024 : 12 * 1024)) {
        onError(file.name + ' · ' + 'coding_attachment_invalid'); return
      }
      next.push({ file, kind, id: crypto.randomUUID(), offset: 0 })
    }
    if (next.length > 8 || next.reduce((n, d) => n + (d.kind === 'text' ? d.file.size : 0), 0) > 32 * 1024) {
      onError('coding_attachment_limit'); return
    }
    setFiles(next)
  }
  function remove(draft: DraftFile) {
    if (!target) return
    const { client, ...binding } = target
    setFiles(current => current.filter(file => file.id !== draft.id))
    if (draft.digest) void client.coding({ ...binding, action: Action.ATTACHMENT_DROP, operationId: draft.id })
      .catch((cause: Error) => onError(cause.message))
  }
  async function upload() {
    if (!files.length) return []
    if (!target) throw new Error('coding_attachment_unavailable')
    const control = new AbortController()
    active.current = control
    const { client, ...binding } = target
    try {
      const ids: string[] = []
      for (const draft of files) {
        control.signal.throwIfAborted()
        const { file, kind } = draft
        if (!draft.resource) {
          const bytes = new Uint8Array(await file.arrayBuffer())
          if (kind === 'text') new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          if (!draft.digest) {
            const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
            draft.digest = Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
          }
          while (draft.offset < file.size) {
            const data = bytes.subarray(draft.offset, draft.offset + chunkSize)
            setProgress(file.name + ' · ' + Math.floor(draft.offset / file.size * 100) + '%')
            const result = asRecord(await client.coding({
              ...binding, action: Action.ATTACHMENT_CHUNK, operationId: draft.id,
              attachment: { name: file.name, kind, total: file.size, offset: draft.offset, data, digest: draft.digest }
            }, control.signal))
            if (result.received !== draft.offset + data.length || (result.received === file.size && typeof result.attachment_id !== 'string')) throw new Error('coding_attachment_invalid')
            draft.offset += data.length
            if (result.received === file.size) draft.resource = result.attachment_id as string
          }
        }
        if (!draft.resource) throw new Error('coding_attachment_invalid')
        ids.push(draft.resource)
      }
      return ids
    } finally { if (active.current === control) active.current = null; if (!control.signal.aborted) setProgress('') }
  }
  return { files, progress, add, remove, upload, clear: () => setFiles([]) }
}
