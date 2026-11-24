import { useRef, type CSSProperties } from 'react'
import { useElementWidth } from '#shared/hooks'
import styles from './CodingAgentActivity.module.scss'

const pixelsPerSecond = 42

export function CodingAgentActivityText({ children, summary }: { children: string; summary?: boolean }) {
  const text = useRef<HTMLSpanElement>(null)
  const width = useElementWidth(text)
  const bandWidth = Math.min(66, Math.max(34, width * 0.36))
  // 光带从文字左侧完全移入，再移出右侧。时长按可见宽度计算，省略的内容不参与。
  const style = width > 0 ? {
    '--activity-band-width': `${bandWidth}px`,
    '--activity-sweep-duration': `${(width + bandWidth) / pixelsPerSecond}s`,
  } as CSSProperties : undefined

  return <span ref={text} className={styles['activity-text']} style={style}
    data-activity-summary={summary || undefined}>{children}</span>
}
