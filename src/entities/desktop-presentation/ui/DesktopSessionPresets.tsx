import { useId } from 'react'
import { Check, Gauge, Leaf, ScanEye, Zap } from 'lucide-react'
import type { PresentationSettings, PresentationCapabilities } from '@termous/remote-protocol/presentation'
import { sessionPresets } from '../model/sessionQuality'
import styles from './DesktopSessionPresets.module.scss'

function describe(value: PresentationSettings, zh: boolean) {
  switch (value.kind) {
    case 'video': {
      const size = value.size === 'auto' ? (zh ? '自动' : 'Auto') : value.size
      return `${size} · ${value.framerate} fps · ${value.bitrate / 1_000_000} Mbps`
    }
    case 'pixels': return `${value.updateRateLimit} ${zh ? '次／秒' : 'updates/s'}`
    case 'rfb': return zh ? `画质 ${value.quality} · 压缩 ${value.compression}` : `Quality ${value.quality} · Comp. ${value.compression}`
  }
}

export function DesktopSessionPresets({ settings, capabilities, disabled, onChange, zh }: {
  settings: PresentationSettings
  capabilities: PresentationCapabilities
  disabled: boolean
  onChange(value: PresentationSettings): void
  zh: boolean
}) {
  const group = useId()
  const pixels = settings.kind === 'pixels'
  const title = pixels ? (zh ? '流畅度' : 'Smoothness') : (zh ? '画质方案' : 'Quality preset')
  const choices = {
    clear: { icon: pixels ? Zap : ScanEye, label: pixels ? (zh ? '流畅优先' : 'Smooth') : (zh ? '清晰优先' : 'Clear') },
    balanced: { icon: Gauge, label: zh ? '均衡' : 'Balanced' },
    economy: { icon: Leaf, label: zh ? '省资源' : 'Economy' },
  }
  const { options, active } = sessionPresets(settings, capabilities)
  return <div role="radiogroup" aria-labelledby={group}>
    <div className={styles.heading}>
      <span id={group}>{title}</span>
      {!active && <span className={styles.custom}>{zh ? '自定义' : 'Custom'}</span>}
    </div>
    <div className={styles.choices}>
      {options.map(({ key, value }) => {
        const { label, icon: Icon } = choices[key]
        return <label key={key} className={styles.choice}>
          <input type="radio" name={group} value={key} checked={active === key} disabled={disabled}
            aria-label={label} aria-describedby={group + key} onChange={() => onChange(value)} />
          <Icon size={17} aria-hidden />
          <span>{label}</span>
          {active === key && <Check className={styles.check} size={15} strokeWidth={2.5} aria-hidden />}
          <small id={group + key}>{disabled ? (zh ? '不可用' : 'Unavailable') : describe(value, zh)}</small>
        </label>
      })}
    </div>
  </div>
}
