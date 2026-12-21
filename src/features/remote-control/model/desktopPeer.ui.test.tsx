import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import { DesktopAttachmentSchema, DesktopPeer } from '@termous/remote-protocol/desktop'
import { DesktopPacketSchema } from '@termous/remote-protocol/desktop-protocol'
import type { ICEConfiguration } from '@termous/remote-protocol/connection-policy'
import { afterEach, expect, test, vi } from 'vitest'

const iceTransport = { subscribe: () => () => {}, send: async () => {}, acknowledge: async () => {} }

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

test.each([
  [undefined, 'desktop_ice_invalid'],
  [{ ice_servers: [], transport_policy: 'all' }, 'desktop_ice_invalid'],
  [{ ice_servers: [], transport_policy: 'relay' }, 'remote_relay_disabled'],
  [{ ice_servers: [{ urls: 'stun:fixture.invalid' }], transport_policy: 'relay' }, 'remote_relay_disabled'],
])('缺少策略或中继配置在创建 Peer 前失败', (configuration, code) => {
  const construct = vi.fn()
  vi.stubGlobal('RTCPeerConnection', construct)
  expect(() => new DesktopPeer(create(DesktopAttachmentSchema, { transport: 'rfb' }), configuration as ICEConfiguration, { packet: vi.fn(), track: vi.fn(), closed: vi.fn() }, 'native', iceTransport)).toThrow(code)
  expect(construct).not.toHaveBeenCalled()
})

test.each(['rfb', 'h264'])('%s 自动模式允许无 TURN 的局域网连接，且释放资源', transport => {
  const close = vi.fn()
  const construct = vi.fn()
  vi.stubGlobal('RTCPeerConnection', class extends EventTarget {
    constructor(configuration: RTCConfiguration) { super(); construct(configuration) }
    createDataChannel() { return { readyState: 'connecting', close: vi.fn() } }
    addTransceiver() { return { setCodecPreferences: vi.fn() } }
    close = close
  })
  vi.stubGlobal('RTCRtpReceiver', { getCapabilities: () => ({ codecs: [{ mimeType: 'video/H264', sdpFmtpLine: 'packetization-mode=1;profile-level-id=42e01f' }] }) })
  const peer = new DesktopPeer(create(DesktopAttachmentSchema, { transport }), { ice_servers: [], transport_policy: 'auto' }, { packet: vi.fn(), track: vi.fn(), closed: vi.fn() }, 'native', iceTransport)
  try { expect(construct).toHaveBeenCalledWith({ iceServers: [], iceTransportPolicy: 'all', bundlePolicy: 'max-bundle' }) }
  finally { peer.close() }
  expect(close).toHaveBeenCalledTimes(1)
})

test('无效 ICE 配置保留失败语义，不降级为直连也不泄露底层异常', () => {
  const construct = vi.fn()
  vi.stubGlobal('RTCPeerConnection', class extends EventTarget {
    constructor(configuration: RTCConfiguration) { super(); construct(configuration); throw new TypeError('invalid turn:private.invalid credential=synthetic') }
  })
  const servers = [{ urls: 'turn:fixture.invalid' }]
  expect(() => new DesktopPeer(create(DesktopAttachmentSchema, { transport: 'rfb' }), { ice_servers: servers, transport_policy: 'auto' }, { packet: vi.fn(), track: vi.fn(), closed: vi.fn() }, 'native', iceTransport)).toThrow('desktop_ice_invalid')
  expect(construct).toHaveBeenCalledExactlyOnceWith({ iceServers: servers, iceTransportPolicy: 'all', bundlePolicy: 'max-bundle' })
})

test('浏览器无法创建连接时不误报中继配置错误', () => {
  vi.stubGlobal('RTCPeerConnection', class extends EventTarget {
    constructor() { super(); throw new DOMException('synthetic resource failure', 'UnknownError') }
  })
  expect(() => new DesktopPeer(create(DesktopAttachmentSchema, { transport: 'rfb' }), { ice_servers: [], transport_policy: 'auto' }, { packet: vi.fn(), track: vi.fn(), closed: vi.fn() }, 'native', iceTransport)).toThrow('desktop_peer_failed')
})

test('编码能力不支持时，构造清理不会用连接关闭事件覆盖原始错误', () => {
  const closed = vi.fn(), close = vi.fn()
  vi.stubGlobal('RTCPeerConnection', class extends EventTarget {
    connectionState = 'closed'
    onconnectionstatechange?: () => void
    createDataChannel() { return { readyState: 'connecting' } }
    addTransceiver() { return { setCodecPreferences: vi.fn() } }
    close() { close(); this.onconnectionstatechange?.() }
  })
  vi.stubGlobal('RTCRtpReceiver', { getCapabilities: () => ({ codecs: [] }) })
  expect(() => new DesktopPeer(create(DesktopAttachmentSchema, { transport: 'h264' }), { ice_servers: [], transport_policy: 'auto' }, { packet: vi.fn(), track: vi.fn(), closed }, 'native', iceTransport)).toThrow('desktop_h264_unsupported')
  expect(close).toHaveBeenCalledTimes(1)
  expect(closed).not.toHaveBeenCalled()
})

function recoveryPeer(transport = 'h264') {
  vi.useFakeTimers()
  const channel = { readyState: 'open', bufferedAmount: 0, send: vi.fn(), close: vi.fn() }
  vi.stubGlobal('RTCPeerConnection', class extends EventTarget {
    connectionState: RTCPeerConnectionState = 'connected'
    onconnectionstatechange?: () => void
    createDataChannel() { return channel }
    addTransceiver() { return { setCodecPreferences: vi.fn() } }
    getStats() { return Promise.resolve(new Map()) }
    close = vi.fn()
  })
  vi.stubGlobal('RTCRtpReceiver', { getCapabilities: () => ({ codecs: [{ mimeType: 'video/H264', sdpFmtpLine: 'packetization-mode=1;profile-level-id=42e01f' }] }) })
  const events = { packet: vi.fn(), track: vi.fn(), closed: vi.fn(), recovering: vi.fn() }
  const peer = new DesktopPeer(create(DesktopAttachmentSchema, { transport }), { ice_servers: [], transport_policy: 'auto' }, events, 'native', iceTransport)
  const change = (state: RTCPeerConnectionState) => {
    Object.defineProperty(peer.pc, 'connectionState', { configurable: true, value: state })
    peer.pc.onconnectionstatechange?.call(peer.pc, new Event('connectionstatechange'))
  }
  change('connected')
  return { peer, change, events, channel }
}

test('视频只挂载当前接收轨，先轨道后流、混合流和换轨均不误用别的轨道', () => {
  const { peer, events } = recoveryPeer()
  class Stream {
    constructor(readonly tracks: MediaStreamTrack[]) {}
    getTracks() { return this.tracks }
    getVideoTracks() { return this.tracks.filter(track => track.kind === 'video') }
  }
  vi.stubGlobal('MediaStream', Stream)
  const track = (kind = 'video') => Object.assign(new EventTarget(), { kind, readyState: 'live' }) as MediaStreamTrack
  const audio = track('audio'), old = track(), first = track(), mixed = track(), next = track()
  const receiver = { track: first }
  Object.defineProperty(peer.pc, 'getReceivers', { value: () => [receiver] })
  const notify = (value: MediaStreamTrack, streams: Stream[], current = receiver) => {
    receiver.track = value
    peer.pc.ontrack?.call(peer.pc, { track: value, receiver: current, streams } as unknown as RTCTrackEvent)
  }
  try {
    notify(first, [])
    notify(first, [new Stream([first])])
    notify(mixed, [new Stream([old, mixed, audio])])
    notify(next, [new Stream([old])])
    first.dispatchEvent(new Event('ended'))
    expect(events.closed).not.toHaveBeenCalled()
    expect(events.track.mock.calls.map(([value]) => value.getTracks())).toEqual([[first], [mixed], [next]])
    const exact = new Stream([old])
    notify(old, [exact])
    exact.tracks.push(next, audio)
    expect(events.track).toHaveBeenLastCalledWith(new Stream([old]))
    notify(next, [], { track: next })
    expect(events.track).toHaveBeenCalledTimes(4)
    expect(events.closed).toHaveBeenCalledExactlyOnceWith('desktop_invalid_track')
  } finally { peer.close() }
})

test('首帧前立即建立基线且只有一个在途采样，暂停作废旧结果，就绪后恢复两秒节拍', async () => {
  const { peer, events, channel } = recoveryPeer()
  let phase = 'startup'
  const media = vi.fn()
  Object.assign(events, { videoSampling: () => phase, media })
  let done!: (report: RTCStatsReport) => void
  const stats = vi.spyOn(peer.pc, 'getStats').mockImplementationOnce(() => new Promise(resolve => { done = resolve }))
  try {
    channel.readyState = 'connecting'
    const track = Object.assign(new EventTarget(), { id: 'first', kind: 'video', readyState: 'live' })
    const receiver = { track }
    vi.stubGlobal('MediaStream', class {})
    Object.defineProperty(peer.pc, 'getReceivers', { value: () => [receiver] })
    peer.pc.ontrack?.call(peer.pc, { receiver, track, streams: [] } as unknown as RTCTrackEvent)
    expect(stats).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1_500)
    expect(stats).toHaveBeenCalledOnce()
    expect(channel.send).not.toHaveBeenCalled()
    channel.readyState = 'open'
    phase = 'paused'
    peer.resetVideoSampling()
    done(new Map() as RTCStatsReport)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(media).not.toHaveBeenCalled()
    expect(stats).toHaveBeenCalledOnce()
    phase = 'startup'
    peer.resetVideoSampling()
    await vi.advanceTimersByTimeAsync(750)
    expect(stats).toHaveBeenCalledTimes(3)
    phase = 'playing'
    await vi.advanceTimersByTimeAsync(750 + 1_999)
    expect(stats).toHaveBeenCalledTimes(4)
    await vi.advanceTimersByTimeAsync(1)
    expect(stats).toHaveBeenCalledTimes(5)
  } finally { peer.close() }
})

test('迟到统计不能确认新配置，缓存尺寸不能冒充新增解码帧', async () => {
  const { peer, channel } = recoveryPeer()
  const state = (configRevision: bigint) => create(DesktopPacketSchema, { state: { presentation: { configRevision, capabilities: { video: true } } } }).state!.presentation!
  const sample = (time: number, decoded: number): RTCStatsReport => new Map([['video', {
    type: 'inbound-rtp', kind: 'video', timestamp: time, bytesReceived: time * 100,
    packetsReceived: time, packetsLost: 0, framesDecoded: decoded, totalDecodeTime: decoded / 1000,
    frameWidth: 1920, frameHeight: 1080,
  }]]) as RTCStatsReport
  const stats = vi.spyOn(peer.pc, 'getStats')
  try {
    peer.setPresentation(state(1n))
    stats.mockResolvedValueOnce(sample(1000, 10))
    await vi.advanceTimersByTimeAsync(2000)
    let resolve!: (value: RTCStatsReport) => void
    stats.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    await vi.advanceTimersByTimeAsync(2000)
    peer.setPresentation(state(2n))
    resolve(sample(2000, 20))
    await vi.advanceTimersByTimeAsync(0)
    expect(channel.send).not.toHaveBeenCalled()
    // 跨配置区间内的解码增量也可能来自旧画面，先建立新配置的统计基线。
    stats.mockResolvedValueOnce(sample(3000, 20))
    await vi.advanceTimersByTimeAsync(2000)
    expect(channel.send).not.toHaveBeenCalled()
    stats.mockResolvedValueOnce(sample(4000, 20))
    await vi.advanceTimersByTimeAsync(2000)
    const idle = fromBinary(DesktopPacketSchema, channel.send.mock.lastCall![0]).observation!
    expect(idle.configRevision).toBe(2n)
    expect(idle.decodedWidth).toBe(0)
    expect(idle.framerate).toBe(0)
    stats.mockResolvedValueOnce(sample(5000, 21))
    await vi.advanceTimersByTimeAsync(2000)
    const fresh = fromBinary(DesktopPacketSchema, channel.send.mock.lastCall![0]).observation!
    expect(fresh.configRevision).toBe(2n)
    expect(fresh.decodedWidth).toBe(1920)
    expect(fresh.receivedBitrate).toBe(800_000)
  } finally { peer.close() }
})

test('视频短暂断线原连接恢复，旧定时器不关闭恢复后的连接', async () => {
  const { peer, change, events, channel } = recoveryPeer()
  try {
    change('disconnected')
    expect(events.recovering).toHaveBeenLastCalledWith(true)
    expect(() => peer.input({ kind: 'move', control: { generation: 1n } })).toThrow('desktop_media_recovering')
    expect(channel.send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(9_000)
    expect(events.closed).not.toHaveBeenCalled()
    change('connected')
    expect(events.recovering).toHaveBeenLastCalledWith(false)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(events.closed).not.toHaveBeenCalled()
    change('disconnected')
    await vi.advanceTimersByTimeAsync(6_000)
    change('disconnected')
    await vi.advanceTimersByTimeAsync(4_000)
    expect(events.closed).toHaveBeenCalledExactlyOnceWith('desktop_recovery_timeout')
  } finally { peer.close() }
})

test('有未确认输入时不等待网络恢复，不重放输入', () => {
  const { peer, change, events, channel } = recoveryPeer()
  peer.input({ kind: 'key', code: 'KeyA', down: true, control: { generation: 1n } })
  change('disconnected')
  change('connected')
  expect(events.closed).toHaveBeenCalledExactlyOnceWith('desktop_input_uncertain')
  expect(channel.send).toHaveBeenCalledTimes(1)
  expect(events.recovering).not.toHaveBeenCalled()
})

test('渲染停顿导致状态事件迟到时，恢复定时器不误关已连通的媒体', async () => {
  const { peer, change, events } = recoveryPeer()
  try {
    change('disconnected')
    Object.defineProperty(peer.pc, 'connectionState', { configurable: true, value: 'connected' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(events.closed).not.toHaveBeenCalled()
    expect(events.recovering).toHaveBeenLastCalledWith(false)
  } finally { peer.close() }
})

test.each(['failed', 'closed'] as const)('媒体终止状态 %s 立即关闭，不等待恢复期限', state => {
  const { peer, change, events } = recoveryPeer()
  change('disconnected')
  change(state)
  expect(events.closed).toHaveBeenCalledTimes(1)
  expect(peer.pc.close).toHaveBeenCalledTimes(1)
})

test('透明 RFB 断开维持原有回收语义', () => {
  const { change, events } = recoveryPeer('rfb')
  change('disconnected')
  expect(events.closed).toHaveBeenCalledExactlyOnceWith('desktop_disconnected')
  expect(events.recovering).not.toHaveBeenCalled()
})

test('关闭后迟到媒体与消息回调不再交付给会话', () => {
  const { peer, events, channel } = recoveryPeer()
  peer.close()
  peer.pc.ontrack?.call(peer.pc, { track: { kind: 'video' }, streams: [{}] } as unknown as RTCTrackEvent)
  const receiver = channel as unknown as RTCDataChannel
  receiver.onmessage?.call(receiver, new MessageEvent('message', { data: new ArrayBuffer(0) }))
  expect(events.track).not.toHaveBeenCalled()
  expect(events.packet).not.toHaveBeenCalled()
  expect(events.closed).toHaveBeenCalledTimes(1)
})

test.each([
  ['revoked', 2n, false, false],
  ['released', undefined, false, false],
  ['same_lease', 1n, false, true],
  ['uncertain', 2n, true, true],
] as const)('输入拒绝只对权威控制撤销保留媒体：%s', async (_name, nextGeneration, uncertain, closed) => {
  const { peer, events, channel } = recoveryPeer()
  try {
    peer.input({ kind: 'key', code: 'KeyA', down: true, control: { generation: 1n } })
    const packet = create(DesktopPacketSchema, { kind: 'ack', controlGeneration: 1n, sequence: 1n, errorCode: 'desktop_control_stale', uncertain, state: { available: true, control: nextGeneration === undefined ? undefined : { generation: nextGeneration } } })
    const receiver = channel as unknown as RTCDataChannel
    receiver.onmessage?.call(receiver, new MessageEvent('message', { data: toBinary(DesktopPacketSchema, packet).buffer }))
    await vi.advanceTimersByTimeAsync(6_000)
    expect(events.closed).toHaveBeenCalledTimes(closed ? 1 : 0)
    expect(events.packet).toHaveBeenCalledTimes(closed ? 0 : 1)
    expect(channel.send).toHaveBeenCalledTimes(1)
  } finally { peer.close() }
})

test('旧租约拒绝携带的状态不能覆盖已经获得的新控制权', async () => {
  const { peer, events, channel } = recoveryPeer()
  const receiver = channel as unknown as RTCDataChannel
  try {
    peer.input({ kind: 'key', code: 'KeyA', down: true, control: { generation: 1n } })
    peer.resetInputSequence(3n)
    peer.input({ kind: 'key', code: 'KeyB', down: true, control: { generation: 3n } })
    for (const packet of [
      create(DesktopPacketSchema, { kind: 'ack', controlGeneration: 1n, sequence: 1n, errorCode: 'desktop_control_stale', state: { available: true, control: { generation: 2n } } }),
      create(DesktopPacketSchema, { kind: 'ack', controlGeneration: 3n, sequence: 1n }),
    ]) receiver.onmessage?.call(receiver, new MessageEvent('message', { data: toBinary(DesktopPacketSchema, packet).buffer }))
    await vi.advanceTimersByTimeAsync(6_000)
    expect(events.closed).not.toHaveBeenCalled()
    expect(events.packet).toHaveBeenCalledTimes(1)
    expect(events.packet.mock.calls[0][0].controlGeneration).toBe(3n)
    expect(channel.send).toHaveBeenCalledTimes(2)
  } finally { peer.close() }
})

test('ACK 中的控制撤销先于待合并移动恢复', async () => {
  const { peer, events, channel } = recoveryPeer()
  const receiver = channel as unknown as RTCDataChannel
  try {
    peer.input({ kind: 'move', x: 10, control: { generation: 1n } })
    await vi.advanceTimersByTimeAsync(17)
    peer.input({ kind: 'move', x: 20, control: { generation: 1n } })
    peer.input({ kind: 'move', x: 30, control: { generation: 1n } })
    await vi.advanceTimersByTimeAsync(20)
    // 会话消费控制状态时同步清理旧代次，基础模块必须在此之后才恢复派发。
    events.packet.mockImplementation(packet => {
      if (packet.state && !packet.state.control) peer.resetInputSequence()
    })
    const packet = create(DesktopPacketSchema, { kind: 'ack', controlGeneration: 1n, sequence: 2n, state: { available: true } })
    receiver.onmessage?.call(receiver, new MessageEvent('message', { data: toBinary(DesktopPacketSchema, packet).buffer }))
    await vi.advanceTimersByTimeAsync(6_000)
    expect(channel.send).toHaveBeenCalledTimes(2)
    expect(events.packet).toHaveBeenCalledTimes(1)
    expect(events.closed).not.toHaveBeenCalled()
  } finally { peer.close() }
})
