import { useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { theme } from 'antd'
import styles from './CodingAgentModelPicker.module.scss'

// 使用布局高度，避免弹层缩放动画污染测量；旧页不保留交互，定位仍由原有弹层负责。
export function CodingAgentModelView({ view, open, children }: { view: 'effort' | 'models'; open: boolean; children: ReactNode }) {
  const { token } = theme.useToken(), body = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number>()
  useLayoutEffect(() => {
    if (!open) { setHeight(undefined); return }
    if (!body.current) return
    const node = body.current
    let disposed = false
    const measure = () => { if (disposed) return; const next = node.offsetHeight; if (next > 0) setHeight(next) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => { disposed = true; observer.disconnect() }
  }, [open, view])
  return <div className={styles.viewport} style={{ height }} data-motion={token.motion}>
    <div ref={body} key={view} className={styles.view} data-view={view}>{children}</div>
  </div>
}
