import { createHash, randomUUID } from 'node:crypto'
import { automationRequest, decodeAutomationBytes, type AutomationSend } from '#common/remote-automation'
import { exchangeLimits, ExchangeFailure } from './files.ts'
import { assetIndex, importAssets, validPath, type ExchangeAssetIndex } from './resources.ts'

export interface RemotePart { path: string; data: string }
type Progress = (bytes: number, total: number) => void

function invalid(): never { throw new ExchangeFailure('workflow_exchange_response_invalid') }

// 每次文件选择独享一个实例，连接代次由主进程绑定，不接受渲染进程提交的目标路径。
export class RemoteExchange {
  private readonly send: AutomationSend
  private readonly files = new Map<string, Uint8Array<ArrayBuffer>>()
  readonly assertCurrent: () => void
  constructor(send: AutomationSend, assertCurrent: () => void) {
    this.send = send
    this.assertCurrent = assertCurrent
  }

  async upload(parts: RemotePart[], signal: AbortSignal, progress: Progress) {
    const result = await automationRequest<{ id: string }>(this.send, 'exchange.import', { parts }, { signal, progress })
    if (typeof result?.id !== 'string' || !/^workflow_import_[a-zA-Z0-9_-]+$/.test(result.id)) invalid()
    return result.id
  }

  async prepareExport(id: string, version: number, format: 'zip' | 'json', signal: AbortSignal, progress: Progress) {
    const result = await automationRequest<{ parts: RemotePart[] }>(this.send, 'exchange.export', { id, version, format }, { signal, progress })
    if (!Array.isArray(result?.parts) || !result.parts.length || result.parts.length > exchangeLimits.assets + 1) invalid()
    const root = 'workflow.' + format
    const assets: ExchangeAssetIndex[] = []
    const snapshot = 'workflow_export_' + randomUUID()
    const base = 'exports/' + snapshot
    let total = 0, manifest: Uint8Array<ArrayBuffer> | undefined
    for (const part of result.parts) {
      if (!part || (part.path !== root && (format === 'zip' || !validPath(part.path)))) invalid()
      const bytes = decodeAutomationBytes(part.data, format === 'zip' ? exchangeLimits.body : part.path === root ? exchangeLimits.manifest : exchangeLimits.image)
      total += bytes.length
      if (total > (format === 'zip' ? exchangeLimits.body : exchangeLimits.content)) invalid()
      if (part.path === root) {
        if (manifest) invalid()
        manifest = bytes
        this.files.set(base + '/content', bytes)
      } else {
        const png = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47 || png.readUInt32BE(4) !== 0x0d0a1a0a) invalid()
        const sha256 = createHash('sha256').update(png).digest('hex')
        assets.push({ path: part.path, sha256, size: png.length, width: png.readUInt32BE(16), height: png.readUInt32BE(20) })
        this.files.set(base + '/assets/' + sha256, bytes)
      }
    }
    if (!manifest) invalid()
    if (format === 'json') {
      const paths = new Set(importAssets(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(manifest))).map(item => item.path))
      if (paths.size !== assets.length || !assetIndex({ assets }).every(item => paths.has(item.path))) invalid()
    }
    return { id: snapshot, format, content_length: manifest.length, content_type: format === 'zip' ? 'application/zip' : 'application/json', assets }
  }

  async request(path: string, init: RequestInit = {}) {
    init.signal?.throwIfAborted()
    const bytes = this.files.get(path)
    if (!bytes || init.method) invalid()
    return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } })
  }

  async release(kind: 'imports' | 'exports', id: string) {
    this.files.clear()
    if (kind === 'imports') await automationRequest(this.send, 'exchange.release', { id })
  }
}
