import {
  constrainVideoSettings, presentationPreset, presentationPresetName, videoRequestLimits,
  type PresentationCapabilities, type PresentationPreset, type PresentationSettings,
} from '@termous/remote-protocol/presentation'

type VideoSize = Extract<PresentationSettings, { kind: 'video' }>['size']

export function sessionVideoLimits(caps: PresentationCapabilities, size: VideoSize) {
  if (size !== 'auto' && !caps.dynamicSize) return
  const limits = videoRequestLimits(caps, size)
  if (!limits || limits.maxFramerate < 1 || limits.maxBitrate < (caps.minBitrate ?? 100_000)) return
  return limits
}

export function sessionQualityAvailable(caps: PresentationCapabilities) {
  if (!caps.available) return false
  if (caps.kind === 'pixels') return (caps.maxUpdateRate ?? 30) >= 1
  if (caps.kind === 'rfb') return true
  return !!sessionVideoLimits(caps, 'auto')
}

// 只在预览方案或用户提交新意图时收敛参数。收到能力变化时不改写会话偏好。
export function sessionQuality(value: PresentationSettings, caps: PresentationCapabilities): PresentationSettings {
  if (value.kind === 'pixels') return { ...value, updateRateLimit: Math.min(value.updateRateLimit, caps.maxUpdateRate ?? 30) }
  if (value.kind !== 'video') return value
  return constrainVideoSettings({
    ...value,
    size: value.size !== 'auto' && sessionVideoLimits(caps, value.size) ? value.size : 'auto',
    bitrate: Math.max(value.bitrate, caps.minBitrate ?? 100_000),
  }, caps)
}

function sameSettings(left: PresentationSettings, right: PresentationSettings) {
  return Object.entries(left).every(([key, value]) => value === right[key as keyof PresentationSettings])
}

export function sessionPresets(settings: PresentationSettings, caps: PresentationCapabilities) {
  const options: { key: PresentationPreset; value: PresentationSettings }[] = []
  for (const key of ['clear', 'balanced', 'economy'] as const) {
    const value = sessionQuality(presentationPreset(settings.kind, key), caps)
    // 上限较低时多个方案可能完全相同，优先保留原本就匹配该值的方案。
    const duplicate = options.find(option => sameSettings(value, option.value))
    if (!duplicate) options.push({ key, value })
    else if (presentationPresetName(value) === key) duplicate.key = key
  }
  const active = options.find(option => sameSettings(option.value, settings))?.key
  return { options, active }
}
