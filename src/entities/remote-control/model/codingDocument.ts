import type { MessageInitShape } from '@bufbuild/protobuf'
import { CodingRequest_Action as Action, type CodingRequestSchema } from '@termous/remote-protocol/coding'
import { RemoteError } from './error'
import type { Response } from '@termous/remote-protocol'

export type RemoteCodingRequest = Omit<MessageInitShape<typeof CodingRequestSchema>, 'offset' | 'contentDigest' | '$typeName'>
const reads = new Set([Action.PROJECTS, Action.SESSIONS, Action.SESSION, Action.HISTORY, Action.PLAN, Action.IMAGE, Action.WATCH, Action.MODELS, Action.QUEUE, Action.FILE_PREVIEW])

export async function readCodingDocument(client: { request: (input: { operation: { case: 'coding'; value: RemoteCodingRequest & { offset: number; contentDigest: string } } }) => Promise<Response> }, input: RemoteCodingRequest, signal?: AbortSignal): Promise<unknown> {
  let data: Uint8Array<ArrayBuffer> | undefined, offset = 0, digest = ''
  do {
    signal?.throwIfAborted()
    const response = await client.request({ operation: { case: 'coding', value: { ...input, offset, contentDigest: digest } } })
    signal?.throwIfAborted()
    if (response.result.case !== 'coding') throw new RemoteError('remote_invalid')
    const part = response.result.value
    if (part.offset !== offset || !part.total || part.total > 16 * 1024 * 1024 || !part.data.length ||
      part.data.length > 16384 || offset + part.data.length > part.total || !/^[a-f0-9]{64}$/.test(part.digest)) throw new RemoteError('remote_invalid')
    if (!data) {
      data = new Uint8Array(part.total)
      digest = part.digest
    }
    if (data.length !== part.total || digest !== part.digest) throw new RemoteError('coding_document_changed')
    data.set(part.data, offset)
    offset += part.data.length
    if (offset < data.length && !reads.has(input.action ?? Action.UNSPECIFIED)) throw new RemoteError('remote_invalid')
  } while (offset < data.length)
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  if (Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('') !== digest) throw new RemoteError('coding_document_changed')
  signal?.throwIfAborted()
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
}
