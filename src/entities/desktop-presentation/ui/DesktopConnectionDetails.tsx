import { Activity, ChevronDown } from 'lucide-react'
import { videoRequestLimits, type PresentationState } from '@termous/remote-protocol/presentation'
import { formatMediaBitrate } from '../model/mediaMetrics'
import styles from './DesktopPresentationControls.module.scss'

function dimensions(width?: number, height?: number) {
  return width && height ? `${width} × ${height}` : undefined
}

export function DesktopConnectionDetails({ state, zh }: { state: PresentationState; zh: boolean }) {
  const text = (cn: string, en: string) => zh ? cn : en
  const { capabilities: caps, requested, applied, observed, transport, stability } = state
  const target = stability?.target
  const received = dimensions(observed?.width, observed?.height)
  const sent = dimensions(state.encodedWidth, state.encodedHeight)
  const source = dimensions(caps.sourceWidth, caps.sourceHeight)
  const frameRate = observed?.framerate !== undefined ? `${observed.framerate} fps` : undefined
  const updateRate = observed?.updateRate !== undefined ? `${observed.updateRate.toFixed(1)} ${text('次／秒', 'updates/s')}` : undefined
  const mediaPath = transport && (transport.path === 'direct' ? text('P2P 直连', 'P2P direct') :
    transport.path === 'relay' ? text('中继', 'Relay') : text('待确认', 'Unconfirmed'))
  // 摘要仅展示已观测到的接收数据和实际路径，不用目标规格代替接收情况。
  const preview = [received, frameRate ?? updateRate, mediaPath].filter(Boolean).join(' · ')
  if (!preview && !sent && !source && !applied && !target && observed?.bitrate === undefined && !caps.sourceRefreshRate) return null
  const limits = caps.kind === 'video' ? videoRequestLimits(caps, 'auto') : undefined
  return <details className={styles.connection} onToggle={event => {
    if (event.currentTarget.open) event.currentTarget.scrollIntoView?.({ block: 'nearest' })
  }}>
    <summary>
      <Activity size={15} aria-hidden />
      <span>{text('连接信息', 'Connection details')}</span>
      <span className={styles.preview}>{preview}</span>
      <ChevronDown size={15} aria-hidden />
    </summary>
    <dl className={styles.statistics}>
      {received && <div><dt>{text('接收尺寸', 'Received size')}</dt><dd>{received}</dd></div>}
      {frameRate && <div><dt>{text('实际帧率', 'Frame rate')}</dt><dd>{frameRate}</dd></div>}
      {updateRate && <div><dt>{text('实际更新频率', 'Update rate')}</dt><dd>{updateRate}</dd></div>}
      {observed?.bitrate !== undefined && <div><dt>{text('实际接收速率', 'Receive rate')}</dt><dd>{formatMediaBitrate(observed.bitrate)}</dd></div>}
      {mediaPath && <div><dt>{text('媒体路径', 'Media path')}</dt><dd>{mediaPath}</dd></div>}
      {transport && <div><dt>{text('路径码率上限', 'Path bitrate limit')}</dt><dd>{transport.bitrateLimit / 1_000_000} Mbps</dd></div>}
      {source && <div><dt>{text('来源尺寸', 'Source size')}</dt><dd>{source}</dd></div>}
      {!!caps.sourceRefreshRate && <div><dt>{text('来源刷新率', 'Source refresh rate')}</dt><dd>{caps.sourceRefreshRate.toFixed(2)} Hz</dd></div>}
      {sent && <div><dt>{text('发送尺寸', 'Sent size')}</dt><dd>{sent}</dd></div>}
      {applied && <div><dt>{text('当前编码预算', 'Current encoder budget')}</dt><dd>{applied.framerate} fps · {formatMediaBitrate(applied.bitrate)}</dd></div>}
      {target && <div><dt>{text('用户目标规格', 'Requested profile')}</dt><dd>{target.width} × {target.height} · {target.framerate} fps</dd></div>}
      {requested?.kind === 'video' && <div><dt>{text('用户码率上限', 'Requested bitrate limit')}</dt><dd>{requested.bitrate / 1_000_000} Mbps</dd></div>}
      {limits && <div><dt>{text('协商帧率上限', 'Negotiated frame rate limit')}</dt><dd>{limits.maxFramerate} fps</dd></div>}
      {limits && <div><dt>{text('协商码率上限', 'Negotiated bitrate limit')}</dt><dd>{limits.maxBitrate / 1_000_000} Mbps</dd></div>}
    </dl>
  </details>
}
