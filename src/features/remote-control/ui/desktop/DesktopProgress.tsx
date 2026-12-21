import { useEffect, useState } from 'react'
import type { DesktopDiagnosticStage } from '@termous/remote-protocol/desktop'

const stageLabels = {
  attach: ['正在加入桌面', 'Joining desktop'],
  target: ['正在等待目标就绪', 'Waiting for the target'],
  ice_configuration: ['正在获取网络配置', 'Getting network configuration'],
  create_peer: ['正在建立画面通道', 'Connecting display channel'],
  create_offer: ['正在建立画面通道', 'Connecting display channel'],
  exchange_answer: ['正在协商画面连接', 'Negotiating display connection'],
  apply_answer: ['正在连接画面通道', 'Connecting display channel'],
  channels_ready: ['画面通道已连接', 'Display channel connected'],
  vnc_authentication: ['正在连接 VNC 主机', 'Connecting to VNC host'],
  first_frame: ['正在接收首帧', 'Waiting for the first frame'],
  register_executor: ['正在确认 VNC 会话', 'Confirming VNC session'],
  presentation_confirm: ['正在确认画面', 'Confirming video playback'],
  startup_status: ['正在核对上次连接', 'Checking the previous connection'],
  viewing: ['已显示画面', 'Displaying desktop'],
  ice_restart: ['正在恢复画面通道', 'Restoring display channel'],
  video_rebind: ['正在恢复画面', 'Restoring video playback'],
} satisfies Record<DesktopDiagnosticStage, string[]>

function label(stage: DesktopDiagnosticStage, engine: string, zh: boolean) {
  if (stage === 'first_frame') {
    if (engine === 'rdp') return zh ? 'RDP 已连接，正在接收画面' : 'RDP connected. Waiting for video.'
    if (engine === 'vnc') return zh ? 'VNC 已连接，正在接收画面' : 'VNC connected. Waiting for video.'
    return zh ? '正在获取设备画面' : 'Waiting for the device screen'
  }
  return stageLabels[stage][zh ? 0 : 1]
}

// 快速完成的阶段不闪动，短时间连续推进时保留当前提示。
export function DesktopProgress({ stage, engine, zh, initial }: {
  stage?: DesktopDiagnosticStage; engine: string; zh: boolean; initial: string
}) {
  const [shown, setShown] = useState<DesktopDiagnosticStage>()
  useEffect(() => {
    const timer = setTimeout(() => setShown(stage), 350)
    return () => clearTimeout(timer)
  }, [stage])
  return <p aria-live="polite">{shown && shown !== 'viewing' ? label(shown, engine, zh) : initial}</p>
}

export function DesktopFailureDetails({ stage, engine, zh, path, mediaPath, elapsed, code, first }: {
  stage?: DesktopDiagnosticStage; engine: string; zh: boolean; path?: string; mediaPath?: string; elapsed: number; code: string; first?: string
}) {
  const network = (value?: string) => value === 'relay' ? (zh ? '云中继' : 'Relay') : value === 'direct' ? (zh ? '直连' : 'Direct') : '—'
  return <details>
    <summary>{zh ? '连接详情' : 'Connection details'}</summary>
    <p>{zh ? '主连接' : 'Control connection'} · {network(path)}</p>
    <p>{zh ? '画面连接' : 'Display connection'} · {network(mediaPath)}</p>
    {stage && <p>{zh ? '最后阶段' : 'Last stage'} · {label(stage, engine, zh)}</p>}
    <p>{zh ? '用时' : 'Elapsed'} · {(elapsed / 1000).toFixed(1)} s</p>
    {first && first !== code && <p>{zh ? '首次故障' : 'Initial failure'} · {first}</p>}
    <code>{code}</code>
  </details>
}
