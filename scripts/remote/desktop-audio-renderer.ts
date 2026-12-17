import { create } from '@bufbuild/protobuf'
import { DesktopAttachmentSchema, DesktopAudioStateSchema } from '@termous/remote-protocol/desktop-protocol'
import { DesktopPeer, DesktopAudioPlayback } from '@termous/remote-protocol/desktop'

async function until(predicate: () => boolean | Promise<boolean>) {
  const end = performance.now() + 10000
  while (!await predicate()) {
    if (performance.now() > end) throw new Error('等待媒体状态超时')
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

// 以应用自己的接收 Peer、真实 Opus 和 H.264 检查音轨开关与控制通道。
export async function verifyAudio() {
  const audio = new AudioContext({ sampleRate: 48000 })
  const output = audio.createMediaStreamDestination()
  const oscillator = audio.createOscillator()
  oscillator.frequency.value = 440
  oscillator.connect(output)

  const canvas = document.createElement('canvas')
  canvas.width = 320
  canvas.height = 180
  const painter = canvas.getContext('2d')!
  const video = canvas.captureStream(12)
  const redraw = setInterval(() => {
    painter.fillStyle = `rgb(${Math.round(performance.now() % 255)},50,30)`
    painter.fillRect(0, 0, 320, 180)
  }, 70)

  const host = new RTCPeerConnection()
  let failure = ''
  let received: MediaStreamTrack | undefined
  let control: RTCDataChannel | undefined
  host.ondatachannel = event => { control = event.channel }
  const attachment = create(DesktopAttachmentSchema, {
    id: 'viewer', transport: 'h264', mediaGeneration: 1n, attachmentGeneration: 1n,
    capabilities: ['desktop-audio-opus-v1'],
  })
  const playback = new DesktopAudioPlayback(
    async (revision, enabled) => create(DesktopAudioStateSchema, { source: 'system', revision, status: enabled ? 'on' : 'off' }),
    () => {},
  )
  const viewer = new DesktopPeer(attachment, { ice_servers: [], transport_policy: 'auto' }, {
    track: () => {}, packet: () => {}, closed: reason => { failure = reason },
    audioTrack: track => {
      received = track
      playback.mount(track)
    },
  }, 'native', { send: async () => {}, acknowledge: async () => {}, subscribe: () => () => {} })
  const signal = AbortSignal.timeout(18000)
  try {
    await audio.resume()
    oscillator.start()
    const stream = new MediaStream([...video.getTracks(), ...output.stream.getTracks()])
    for (const track of stream.getTracks()) host.addTrack(track, stream)
    await viewer.offer(signal)
    await until(() => viewer.pc.iceGatheringState === 'complete')
    await host.setRemoteDescription(viewer.pc.localDescription!)
    await host.setLocalDescription(await host.createAnswer())
    await until(() => host.iceGatheringState === 'complete')
    await viewer.answer(host.localDescription!.sdp, signal)
    if (!viewer.audioNegotiated || failure || !received || received.enabled) throw new Error('音轨协商或初始静音错误')

    playback.accept(create(DesktopAudioStateSchema, { source: 'system', status: 'off' }))
    await playback.set(true)
    let energy = 0
    let frames = 0
    await until(async () => {
      const stats = await viewer.pc.getStats()
      for (const item of stats.values()) {
        if (item.type !== 'inbound-rtp') continue
        const codec = stats.get(item.codecId)?.mimeType.toLowerCase()
        if (codec === 'audio/opus') energy = item.totalAudioEnergy ?? 0
        if (codec === 'video/h264') frames = item.framesDecoded ?? 0
      }
      return energy > 0 && frames > 0
    })
    if (!received.enabled || playback.view?.status !== 'on') throw new Error('播放器未进入开启状态')
    await playback.set(false)
    if (received.enabled || control?.readyState !== 'open' || failure) throw new Error('关闭声音影响了控制通道')
    return { energy, frames }
  } finally {
    clearInterval(redraw)
    playback.close()
    viewer.close('desktop_closed', false)
    host.close()
    for (const track of [...video.getTracks(), ...output.stream.getTracks()]) track.stop()
    oscillator.disconnect()
    await audio.close()
  }
}
