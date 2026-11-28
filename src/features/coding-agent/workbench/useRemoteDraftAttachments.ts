import { useEffect, useRef, useState } from 'react'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { remoteDraftFile, uploadRemoteFile, type AttachmentTarget, type DraftFile } from './remoteAttachment'
export type { AttachmentTarget } from './remoteAttachment'

export function useRemoteDraftAttachments(target: AttachmentTarget | undefined, onError: (message: string) => void) {
  const [files, setFiles] = useState<DraftFile[]>([])
  const [progress, setProgress] = useState('')
  const active = useRef<AbortController>(null)
  useEffect(() => () => active.current?.abort(), [])
  function add(selection: FileList | null) {
    if (!target || !selection) return
    const next = [...files]
    for (const file of selection) {
      try { next.push(remoteDraftFile(file)) }
      catch (cause) { onError(cause instanceof Error ? cause.message : String(cause)); return }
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
    try {
      const ids: string[] = []
      for (const draft of files) {
        control.signal.throwIfAborted()
        ids.push(await uploadRemoteFile(target, draft, control.signal, setProgress))
      }
      return ids
    } finally { if (active.current === control) active.current = null; if (!control.signal.aborted) setProgress('') }
  }
  return { files, progress, add, remove, upload, clear: () => setFiles([]) }
}
