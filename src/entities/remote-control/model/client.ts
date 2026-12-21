import { create, fromBinary, fromJson, toBinary, toJson, type MessageInitShape } from '@bufbuild/protobuf'
import { EnvelopeSchema, RequestSchema, ResponseSchema, StreamFrameSchema, type Event, type StreamFrame } from '@termous/remote-protocol'
import type { RemoteConnection, RemoteResult, RemoteWindowBridge, RemoteLocalSelection } from '#common/contracts'
import { RemoteHostIcons } from './hostIcons'
import { DesktopRequestSchema } from '@termous/remote-protocol/desktop-protocol'
import type { DesktopResume, RemoteDesktopSession } from '@termous/remote-protocol/desktop'
import { DesktopPresentationPreferences, type PresentationDefaultsSnapshot } from '@termous/remote-protocol/presentation'
import { readDesktopDefaults } from './desktopDefaults'
import { readCodingDocument, type RemoteCodingRequest } from './codingDocument'
import { RemoteError } from './error'
export { RemoteError } from './error'

export function unwrap<T>(value: RemoteResult<T>): T {
  if (!value.ok) throw new RemoteError(value.code, value.uncertain)
  return value.value
}

export class RemoteClient {
  // 初始连接快照保持不变，故障详情使用同一连接最近一次观测的路径。
  controlPath?: string
  activeDesktop?: RemoteDesktopSession
  pendingDesktop?: DesktopResume
  readonly presentations: DesktopPresentationPreferences
	readonly hostPresentations: DesktopPresentationPreferences
  readonly hostIcons = new RemoteHostIcons(async value => {
    const response = await this.request({ operation: { case: 'hostIcon', value } })
    if (response.result.case !== 'hostIcon') throw new RemoteError('remote_host_icon_invalid')
    return response.result.value
  })
  private streams = new Map<string, (frame: StreamFrame) => Promise<void> | void>()
  private events = new Set<(event: Event) => void>()
  private stop?: () => void
  constructor(readonly bridge: RemoteWindowBridge, readonly connection: RemoteConnection, readDefaults?: () => Promise<PresentationDefaultsSnapshot>, readonly accountScope?: string) {
    this.presentations = new DesktopPresentationPreferences(readDefaults ?? (() => readDesktopDefaults(bridge, connection.id)))
    this.hostPresentations = new DesktopPresentationPreferences(readDefaults ?? (() => readDesktopDefaults(bridge, connection.id)))
  }

  start(closed: () => void) {
    this.stop?.()
    this.stop = this.bridge.subscribe((sequence, data) => {
      void this.receive(data).catch(closed).finally(() => this.bridge.consume(sequence, this.connection.id))
    }, closed, this.connection.id)
  }
  private async receive(data: Uint8Array) {
    const envelope = fromBinary(EnvelopeSchema, data)
    if (envelope.connectionId !== this.connection.id || envelope.generation.toString() !== this.connection.scope.generation) throw new RemoteError('remote_stale')
    if (envelope.payload.case === 'stream') await this.streams.get(envelope.payload.value.streamId)?.(envelope.payload.value)
    else if (envelope.payload.case === 'event') for (const listener of this.events) listener(envelope.payload.value)
  }
  async request(input: MessageInitShape<typeof RequestSchema>) {
    const value = unwrap(await this.bridge.request(toJson(RequestSchema, create(RequestSchema, input)), this.connection.id))
    const response = fromJson(ResponseSchema, value)
    if (response.error) throw new RemoteError(response.error.code, response.error.uncertain)
    return response
  }
  async desktop(input: MessageInitShape<typeof DesktopRequestSchema>) {
    const response = await this.request({ operation: { case: 'desktop', value: input } })
    if (response.result.case !== 'desktop') throw new RemoteError('remote_desktop_unsupported')
    return response.result.value
  }
  coding(input: RemoteCodingRequest, signal?: AbortSignal) {
    return readCodingDocument(this, input, signal)
  }
  async desktopICE() {
    if (!this.bridge.desktopICE) throw new RemoteError('remote_desktop_unsupported')
    return unwrap(await this.bridge.desktopICE(this.connection.id))
  }
  stream(id: string, callback: (frame: StreamFrame) => Promise<void> | void) {
    this.streams.set(id, callback)
    return () => { if (this.streams.get(id) === callback) this.streams.delete(id) }
  }
  onEvent(callback: (event: Event) => void) { this.events.add(callback); return () => { this.events.delete(callback) } }
  async selectTransfer(input: RemoteLocalSelection) { return unwrap(await this.bridge.selectTransfer(input, this.connection.id)) }
  async localTransfers() { return unwrap(await this.bridge.localTransfers(this.connection.id)) }
  async agentUpload(data: Uint8Array, mime: string) { return unwrap(await this.bridge.agentUpload(data, mime, this.connection.id)) }
  async agentDownload(id: string) { return unwrap(await this.bridge.agentDownload(id, this.connection.id)) }
  async localTransferAction(id: string, action: 'resume' | 'cancel') { return unwrap(await this.bridge.localTransferAction(id, action, this.connection.id)) }
  async send(input: MessageInitShape<typeof StreamFrameSchema>) {
    unwrap(await this.bridge.send(toBinary(StreamFrameSchema, create(StreamFrameSchema, input)), this.connection.id))
  }
  dispose() { this.activeDesktop = undefined; this.pendingDesktop = undefined; this.presentations.clear(); this.hostPresentations.clear(); this.hostIcons.dispose(); this.stop?.(); this.stop = undefined; this.streams.clear(); this.events.clear() }
}
