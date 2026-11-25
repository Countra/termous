import { useRef, type CSSProperties } from 'react'
import { useElementWidth } from '#shared/hooks'
import styles from './CodingAgentActivity.module.scss'

const basePixelsPerSecond = 42
const longCommandPixelsPerSecond = 72
const shortCommandWidth = 140
const longCommandWidth = 320

export function CodingAgentActivityText({ children, summary, command }: { children: string; summary?: boolean; command?: boolean }) {
  const text = useRef<HTMLSpanElement>(null)
  const width = useElementWidth(text)
  const bandWidth = Math.min(66, Math.max(34, width * 0.36))
  // 按可见宽度逐步提速，到达上限后再宽的命令也使用同一速度。
  const speedProgress = command
    ? Math.min(1, Math.max(0, (width - shortCommandWidth) / (longCommandWidth - shortCommandWidth)))
    : 0
  const pixelsPerSecond = basePixelsPerSecond + (longCommandPixelsPerSecond - basePixelsPerSecond) * speedProgress
  // 光带从文字左侧完全移入，再移出右侧。时长按可见宽度计算，省略的内容不参与。
  const style = width > 0 ? {
    '--activity-band-width': `${bandWidth}px`,
    '--activity-sweep-duration': `${(width + bandWidth) / pixelsPerSecond}s`,
  } as CSSProperties : undefined

  return <span ref={text} className={styles['activity-text']} style={style}
    data-activity-summary={summary || undefined}>{children}</span>
}
