import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Modal, Spin } from 'antd'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { asRecord } from '#common/coding-workbench'
import type { RemoteClient } from '#entities/remote-control'
import { ImagePreview, modalSurfaceStyles } from '#shared/ui'
import { CodingAgentRemoteFilePreview } from '../ui/timeline/messageContext'
import styles from './Workbench.module.scss'

type FileRequest = { sessionId: string; turnId: string; itemId: string; filePath: string }
type Result = { name: string; blob: Blob } | { name: string; text: string }

export function RemoteFilePreview({ client, binding, children }: {
  client: RemoteClient; binding: { grantId: string; generation: string; sessionId: string }; children: ReactNode
}) {
  const [request, setRequest] = useState<FileRequest>()
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!request || request.sessionId !== binding.sessionId) return
    const control = new AbortController()
    async function load() {
      const row = asRecord(await client.coding({ ...binding, ...request, action: Action.FILE_PREVIEW }, control.signal))
      if (typeof row.data !== 'string' || typeof row.name !== 'string' || typeof row.mime !== 'string') throw new Error('coding_preview_invalid')
      const bytes = Uint8Array.from(atob(row.data), c => c.charCodeAt(0))
      const image = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(row.mime)
      if ((!image && !/^text\/plain(?:;|$)/i.test(row.mime)) || bytes.length > (image ? 10 : 1) * 1024 * 1024) throw new Error('coding_preview_invalid')
      const decoded = image ? { name: row.name, blob: new Blob([bytes], { type: row.mime }) } : { name: row.name, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      if (!control.signal.aborted) setResult(decoded)
    }
    void load().catch((cause: Error) => { if (!control.signal.aborted) setError(cause.message) })
    return () => control.abort()
  }, [binding, client, request])
  const open = client.connection.capabilities?.includes('coding_attachments_v1') ? (turnId: string, itemId: string, filePath: string) => {
    setResult(undefined); setError(''); setRequest({ sessionId: binding.sessionId, turnId, itemId, filePath })
  } : undefined
  return <CodingAgentRemoteFilePreview.Provider value={open}>
    {children}
    {request && request.sessionId === binding.sessionId && (result && 'blob' in result ? <ImagePreview source={{ id: JSON.stringify(request), title: result.name, load: async () => result.blob }} onClose={() => setRequest(undefined)} />
      : <Modal open width={820} title={result?.name || request.filePath} footer={null} rootClassName={modalSurfaceStyles.root} onCancel={() => setRequest(undefined)}>
        {error ? <Alert type="warning" title={error} /> : result && 'text' in result ? <pre className={styles['file-preview']}>{result.text}</pre> : <Spin />}
      </Modal>)}
  </CodingAgentRemoteFilePreview.Provider>
}
