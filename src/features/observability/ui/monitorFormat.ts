import { formatBytes } from '#shared/format'

export function clampPercent(value: number) {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0
}

export function formatPercent(value: number) {
  const percent = clampPercent(value)
  return percent.toFixed(percent >= 10 ? 0 : 1)
}

export function formatRate(value: number | null | undefined) {
  return value == null ? '—' : `${formatBytes(value)}/s`
}

export function formatTime(value: string | number, locale: string) {
  return new Date(value).toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
}
