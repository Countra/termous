import { Button, Tooltip } from 'antd'
import { Volume2, VolumeX, VolumeOff } from 'lucide-react'
import type { DesktopAudioView } from '@termous/remote-protocol/desktop'

export function DesktopAudioButton({ value, zh, disabled, toggle }: { value: DesktopAudioView; zh: boolean; disabled: boolean; toggle(enabled: boolean): void }) {
  const enabled = value.status === 'on'
  const source = value.source === 'application' ? (zh ? '应用声音' : 'app audio') : value.source === 'rdp' ? (zh ? '会话声音' : 'session audio') : (zh ? '系统声音' : 'system audio')
  const label = value.status === 'blocked' ? (zh ? '点击播放声音' : 'Click to play audio') : value.status === 'unavailable' ? (zh ? '声音暂不可用，点击重试' : 'Audio unavailable. Click to retry') : zh ? (enabled ? '关闭' : '开启') + source : (enabled ? 'Mute ' : 'Play ') + source
  const Icon = enabled ? Volume2 : value.status === 'unavailable' ? VolumeOff : VolumeX
  return <Tooltip title={label}><Button type="text" size="small" aria-label={label} aria-pressed={enabled} disabled={disabled || value.status === 'pending'} onClick={() => toggle(!enabled)} icon={<Icon size={16} />} /></Tooltip>
}
