import { useEffect, useState } from 'react'
import type { DesktopDiagnosticStage } from '@termous/remote-protocol/desktop'
import { RemoteFailureDetails } from '../RemoteConnectionPanel'

const stageLabels = {
  attach: ['正在加入桌面', 'Joining desktop'],
  target: ['正在等待目标就绪', 'Waiting for the target'],
  ice_configuration: ['正在获取网络配置', 'Getting network configuration'],
  create_peer: ['正在建立画面通道', 'Connecting display channel'],
  create_offer: ['正在建立画面通道', 'Connecting display channel'],
  exchange_answer: ['正在协商画面连接', 'Negotiating display connection'],
  apply_answer: ['正在连接画面通道', 'Connecting display channel'],
  channels_ready: ['画面通道已连接', 'Display channel connected'],
  vnc_authentication: ['正在验证 VNC 身份', 'Verifying VNC credentials'],
  first_frame: ['正在接收首帧', 'Waiting for the first frame'],
  register_executor: ['正在确认 VNC 会话', 'Confirming VNC session'],
  presentation_confirm: ['正在确认画面', 'Confirming video playback'],
  startup_status: ['正在核对上次连接', 'Checking the previous connection'],
  viewing: ['已显示画面', 'Displaying desktop'],
  ice_restart: ['正在恢复画面通道', 'Restoring display channel'],
  video_rebind: ['正在恢复画面', 'Restoring video playback'],
} satisfies Record<DesktopDiagnosticStage, string[]>

function stageName(stage: DesktopDiagnosticStage, zh: boolean) {
  switch (stage) {
    case 'attach': return zh ? '加入桌面' : 'Join desktop'
    case 'target': return zh ? '连接目标' : 'Connect to host'
    case 'ice_configuration': return zh ? '获取网络配置' : 'Network configuration'
    case 'vnc_authentication': return zh ? 'VNC 身份验证' : 'VNC authentication'
    case 'first_frame': return zh ? '接收首帧' : 'First frame'
    case 'register_executor': return zh ? '准备 VNC 操作通道' : 'VNC controls'
    case 'presentation_confirm': return zh ? '确认画面显示' : 'Display confirmation'
    case 'startup_status': return zh ? '核对上次连接' : 'Check previous connection'
    case 'viewing': return zh ? '观看桌面' : 'Viewing'
    case 'ice_restart': return zh ? '恢复画面通道' : 'Restore display channel'
    case 'video_rebind': return zh ? '恢复画面' : 'Restore display'
    default: return zh ? '建立画面通道' : 'Display channel'
  }
}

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
  return <span aria-live="polite">{shown && shown !== 'viewing' ? label(shown, engine, zh) : initial}</span>
}

export function DesktopFailureDetails({ stage, zh, path, mediaPath, elapsed, code, first }: {
  stage?: DesktopDiagnosticStage; zh: boolean; path?: string; mediaPath?: string; elapsed: number; code: string; first?: string
}) {
  const network = (value?: string) => value === 'relay' ? (zh ? '云中继' : 'Cloud relay') : value === 'direct' ? (zh ? '直连' : 'Direct') : (zh ? '未确认' : 'Unknown')
  return <RemoteFailureDetails key={code} zh={zh} code={code} first={first}>
    {stage && <div><dt>{zh ? '最后阶段' : 'Last stage'}</dt><dd>{stageName(stage, zh)}</dd></div>}
    <div><dt>{zh ? '主连接' : 'Control path'}</dt><dd>{network(path)}</dd></div>
    <div><dt>{zh ? '画面连接' : 'Display path'}</dt><dd>{network(mediaPath)}</dd></div>
    {elapsed > 0 && <div><dt>{zh ? '连接用时' : 'Elapsed'}</dt><dd>{(elapsed / 1000).toFixed(1)} s</dd></div>}
  </RemoteFailureDetails>
}
