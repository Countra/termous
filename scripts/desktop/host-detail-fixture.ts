import { fromJson } from '@bufbuild/protobuf'
import { RemoteDesktopSession } from '@termous/remote-protocol/desktop'
import { DesktopTargetSchema } from '@termous/remote-protocol/desktop-protocol'
import { liveAPI, liveClient } from './live-client'

type Gateway = ConstructorParameters<typeof RemoteDesktopSession>[0]

// 逐次等待合成桌面的背景变色，测量覆盖浏览器输入、宿主执行、再编码和屏幕呈现。
export async function checkHostDetail(events: Pick<Gateway, 'onICE' | 'onStreamState'>) {
  const target = fromJson(DesktopTargetSchema, await liveAPI('target'))
  if (target.kind !== 'host_desktop' || target.sourceId !== 'synthetic-detail') {
    throw new Error('需要合成桌面输入夹具')
  }
  const desktop = document.querySelector<HTMLElement>('#desktop')!
  const video = document.querySelector<HTMLVideoElement>('#video')!
  video.style.display = 'block'
  video.style.width = '640px'
  video.muted = true
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  let failure = ''
  const phases: string[] = []
  const session = new RemoteDesktopSession({
    ...events,
    capabilities: ['desktop-trickle-ice-v1', 'desktop-continuous-stream-v1', 'desktop-presentation-v1',
      'desktop-video-limits-v2', 'desktop-video-limits-v3', 'desktop-video-stability-v1', 'desktop-video-quality-v1'],
    request: input => liveClient.desktop(input),
    ice: () => liveClient.desktopICE(),
    receiverPolicy: 'prefer_level_51',
  }, '', 0n, {
    state: () => {}, clipboard: () => {}, challenge: async () => ({ accept: false }),
    status: (phase, reason) => { phases.push(phase); if (reason) failure = reason },
  }, {}, target)

  async function until(check: () => boolean, label: string) {
    const until = performance.now() + 30_000
    while (!check()) {
      if (failure || performance.now() > until) throw new Error(failure || label)
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  }
  function hasColor(green: boolean) {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return false
    context.drawImage(video, Math.floor(video.videoWidth / 2), Math.floor(video.videoHeight / 2), 1, 1, 0, 0, 1, 1)
    const [r, g] = context.getImageData(0, 0, 1, 1).data
    return green ? g > r + 80 : r > g + 80
  }
  try {
    await session.start(desktop, video)
    await until(() => session.controlAvailable && hasColor(false), '首帧或输入未就绪')
    const track = (video.srcObject as MediaStream).getVideoTracks()[0]
    const settings = { kind: 'video', size: '1440p', bitrate: 8_000_000, framerate: 60 } as const
    session.configure(settings)
    await until(() => video.videoWidth === 2560 && video.videoHeight === 1440 && session.controlAvailable, '1440p 未呈现')
    await session.acquire(false)
    await until(() => session.owned, '控制未就绪')
    const timings: number[] = []
    for (let index = 0; index < 20; index++) {
      const start = performance.now()
      await session.command('text', String.fromCharCode(65 + index))
      await until(() => hasColor(index % 2 === 0), '输入后未呈现预期颜色')
      timings.push(performance.now() - start)
    }
    const history = await liveAPI('history')
    if (history.texts !== timings.length || history.text !== 'T') throw new Error('宿主输入记录与发送次序不一致')
    session.configure({ ...settings, size: '1080p', framerate: 30 })
    await until(() => video.videoWidth === 1920 && video.videoHeight === 1080, '1080p 未呈现')
    if ((video.srcObject as MediaStream).getVideoTracks()[0] !== track) throw new Error('切换尺寸时替换了 Track')
    await session.release()
    return { passed: true, phases, inputs: timings.length, input_to_visible_ms: timings,
      p95_ms: [...timings].sort((a, b) => a - b)[Math.ceil(timings.length * 0.95) - 1] }
  } finally {
    await session.close()
  }
}
