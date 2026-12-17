import { useEffect, useState, type RefObject } from 'react'
import { desktopVideoRect } from '../model/desktopVideoRect'
import styles from './RemoteDesktop.module.scss'

import type { CursorState } from '../model/desktopCursor'

// 光标采用源桌面坐标，与 contain 留白及缩放保持一致，不写入视频或截图。
export function DesktopCursorOverlay({ cursor, video, source, owned, fit }: {
  cursor?: CursorState; video: RefObject<HTMLVideoElement | null>; source?: { width: number; height: number }; owned: boolean; fit: boolean
}) {
  const [size, setSize] = useState({ width: 0, height: 0, videoWidth: 0, videoHeight: 0 })
  useEffect(() => {
    const element = video.current
    if (!element) return
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight, videoWidth: element.videoWidth, videoHeight: element.videoHeight })
    const observer = new ResizeObserver(update)
    observer.observe(element)
    element.addEventListener('resize', update)
    return () => { observer.disconnect(); element.removeEventListener('resize', update) }
  }, [video, fit])
  useEffect(() => {
    const element = video.current
    if (!element) return
    element.style.cursor = cursor?.kind === 'hidden' ? 'none' : cursor?.image
      ? `url("${cursor.image}") ${cursor.hotspotX} ${cursor.hotspotY}, default` : 'default'
    return () => { element.style.cursor = '' }
  }, [video, cursor?.kind, cursor?.image, cursor?.hotspotX, cursor?.hotspotY])
  if (owned || !cursor || cursor.kind === 'hidden' || !source?.width || !source.height) return null
  const rect = desktopVideoRect(size, source, size.videoWidth, size.videoHeight)
  if (!rect) return null
  return <span aria-hidden className={styles.cursor} style={{ left: rect.left + (cursor.x - cursor.hotspotX) * rect.scaleX, top: rect.top + (cursor.y - cursor.hotspotY) * rect.scaleY }}>
    {cursor.image ? <img alt="" src={cursor.image} style={{ width: cursor.width * rect.scaleX, height: cursor.height * rect.scaleY }} /> : '↖'}
  </span>
}
