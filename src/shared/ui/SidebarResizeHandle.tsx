import { useTranslation } from 'react-i18next'
import type { useResizablePanelWidth } from '#shared/hooks'
import styles from './SidebarResizeHandle.module.scss'

export function SidebarResizeHandle({ controls, resize, className }: {
  controls: string
  resize: ReturnType<typeof useResizablePanelWidth>
  className?: string
}) {
  const { t } = useTranslation()
  const { side, width, minWidth, maxWidth, resizing, beginResize, resetWidth, setWidth } = resize

  return <div role="separator" tabIndex={0} className={className ? `${styles.handle} ${className}` : styles.handle} data-resizing={resizing || undefined}
    aria-orientation="vertical" aria-controls={controls} aria-label={t('app.resizeSidebar')}
    aria-valuemin={minWidth} aria-valuemax={maxWidth} aria-valuenow={width}
    title={t('app.resizeSidebarHint')} onPointerDown={beginResize} onDoubleClick={resetWidth}
    onKeyDown={event => {
      const step = side === 'left' ? 24 : -24
      const next = { ArrowLeft: width - step, ArrowRight: width + step, Home: minWidth, End: maxWidth }[event.key]
      if (resizing || typeof next !== 'number') return
      event.preventDefault()
      const bounded = Math.max(minWidth, Math.min(maxWidth, next))
      if (bounded !== width) setWidth(bounded)
    }} />
}
