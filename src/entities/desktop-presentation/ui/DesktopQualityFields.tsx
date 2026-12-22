import { SelectControl } from '#shared/ui'
import { useTranslation } from 'react-i18next'
import { presentationPreset, presentationPresetName, videoRequestLimits, constrainVideoSettings, type PresentationCapabilities, type PresentationSettings, type PresentationPreset } from '@termous/remote-protocol/presentation'
import { sessionQuality, sessionVideoLimits } from '../model/sessionQuality'
import { DesktopQualityField } from './DesktopQualityLayout'
import { DesktopQualityNumberInput } from './DesktopQualityNumberInput'
import { DesktopSessionPresets } from './DesktopSessionPresets'
import styles from './DesktopPresentationControls.module.scss'

// 组件只依据呈现能力展示参数，协议与传输选择由适配器负责。
export function DesktopQualityFields({ settings, capabilities, disabled = false, commitOnBlur = false, session = false, onChange }: {
  settings: PresentationSettings
  capabilities: PresentationCapabilities
  disabled?: boolean
  commitOnBlur?: boolean
  session?: boolean
  onChange(value: PresentationSettings): void
}) {
  const { i18n } = useTranslation()
  const text = (cn: string, en: string) => i18n?.language?.startsWith('zh') ? cn : en
  const limits = session ? sessionVideoLimits : videoRequestLimits
  const videoLimits = settings.kind === 'video' ? limits(capabilities, settings.size) ?? limits(capabilities, 'auto') : undefined
  const editable = !disabled && capabilities.available && settings.kind === capabilities.kind
  const changeVideo = (value: Extract<PresentationSettings, { kind: 'video' }>) => {
    if (session) onChange(sessionQuality(value, capabilities))
    else if (settings.kind === 'video' && settings.size !== value.size) onChange(constrainVideoSettings(value, capabilities))
    else onChange(value)
  }
  const parameters = <>
    {settings.kind === 'pixels' && <DesktopQualityField label={text('更新频率上限', 'Update rate limit')} description={text('越高更新越频繁，不影响画面清晰度。', 'Higher values update the picture more often without changing image quality.')}>
      {attributes => <DesktopQualityNumberInput {...attributes} commitOnBlur={commitOnBlur} disabled={!editable} min={1} max={capabilities.maxUpdateRate ?? 30} precision={0} unit={text('次／秒', 'updates/s')} value={settings.updateRateLimit} onChange={value => onChange({ ...settings, updateRateLimit: value })} />}
    </DesktopQualityField>}
    {settings.kind === 'video' && <>
      <DesktopQualityField label={text('分辨率上限', 'Resolution limit')}
        description={!capabilities.dynamicSize ? text('当前连接不支持切换分辨率。', 'This connection does not support resolution changes.') : session ? undefined : text('自动平衡清晰度与流畅度，最高 1440p。', 'Auto balances clarity and smoothness, up to 1440p.')}>
        {attributes => <SelectControl {...attributes} disabled={!editable || !capabilities.dynamicSize} value={settings.size}
          options={[
            { value: 'auto', label: session ? text('自动', 'Auto') : text('自动（推荐）', 'Auto (recommended)') },
            ...(['720p', '1080p', '1440p'] as const).map(size => ({
              value: size, label: session ? size : text(`最高 ${size}`, `Up to ${size}`), disabled: !limits(capabilities, size),
            })),
          ]} onChange={size => changeVideo({ ...settings, size })} />}
      </DesktopQualityField>
      <DesktopQualityField label={text('码率上限', 'Bitrate limit')}
        description={session ? undefined : text('调高可保留更多细节，也更占带宽。', 'A higher limit preserves more detail and uses more bandwidth.')}>
        {attributes => <DesktopQualityNumberInput {...attributes} commitOnBlur={commitOnBlur} disabled={!editable} min={(capabilities.minBitrate ?? 100_000) / 1_000_000} max={(videoLimits?.maxBitrate ?? 8_000_000) / 1_000_000} step={0.1} precision={1} unit="Mbps" value={settings.bitrate / 1_000_000} onChange={value => changeVideo({ ...settings, bitrate: Math.round(value * 1_000_000) })} />}
      </DesktopQualityField>
      <DesktopQualityField label={text('帧率上限', 'Frame rate limit')}
        description={session ? undefined : text('实际帧率取决于画面更新、设备性能和网络状况。', 'Actual frame rate depends on picture updates, device performance and the network.')}>
        {attributes => <DesktopQualityNumberInput {...attributes} commitOnBlur={commitOnBlur} disabled={!editable} min={1} max={videoLimits?.maxFramerate ?? 30} precision={0} unit={text('帧／秒', 'fps')} value={settings.framerate} onChange={value => changeVideo({ ...settings, framerate: value })} />}
      </DesktopQualityField>
    </>}
    {settings.kind === 'rfb' && <>
      <DesktopQualityField label={text('画面质量', 'Image quality')}
        description={session ? text('0–9，越高越清晰', '0–9, higher for clarity') : text('0～9，越高通常越清晰，以服务器支持为准。', '0–9; higher usually improves clarity, subject to server support.')}>
        {attributes => <DesktopQualityNumberInput {...attributes} commitOnBlur={commitOnBlur} disabled={!editable} min={0} max={9} precision={0} value={settings.quality} onChange={value => onChange({ ...settings, quality: value })} />}
      </DesktopQualityField>
      <DesktopQualityField label={text('压缩等级', 'Compression level')}
        description={session ? text('0–9，越高越省带宽', '0–9, higher to save bandwidth') : text('0～9，越高通常越省带宽，但更耗性能。', '0–9; higher usually saves bandwidth but uses more processing.')}>
        {attributes => <DesktopQualityNumberInput {...attributes} commitOnBlur={commitOnBlur} disabled={!editable} min={0} max={9} precision={0} value={settings.compression} onChange={value => onChange({ ...settings, compression: value })} />}
      </DesktopQualityField>
    </>}
  </>
  return <>
    {session ? <DesktopSessionPresets settings={settings} capabilities={capabilities} disabled={!editable}
      onChange={onChange} zh={!!i18n?.language?.startsWith('zh')} />
      : <DesktopQualityField label={settings.kind === 'pixels' ? text('流畅度', 'Smoothness') : text('画质方案', 'Quality preset')} description={settings.kind === 'pixels' ? text('仅调整画面更新频率。', 'Adjusts how often the picture updates.') : undefined}>
        {attributes => <SelectControl {...attributes} disabled={!editable} value={presentationPresetName(settings)} options={[
          { value: 'clear', label: settings.kind === 'pixels' ? text('流畅优先', 'Smooth') : text('清晰优先', 'Clear') },
          { value: 'balanced', label: text('均衡', 'Balanced') },
          { value: 'economy', label: text('省资源', 'Resource saving') },
          { value: 'custom', label: text('自定义', 'Custom'), disabled: true },
        ]} onChange={value => {
          const next = presentationPreset(settings.kind, value as PresentationPreset)
          onChange(next.kind === 'video' ? constrainVideoSettings(next, capabilities) : next)
        }} />}
    </DesktopQualityField>}
    <div className={styles.parameters} data-kind={settings.kind}>{parameters}</div>
  </>
}
