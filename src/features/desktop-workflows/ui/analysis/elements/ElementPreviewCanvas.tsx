import { Button, Spin, theme, Tooltip } from 'antd'
import { Crosshair, Eye, EyeOff, Maximize, Minus, Plus, RotateCw, ScanLine } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { ElementInspection, ElementSnapshot, Region } from '#entities/desktop-workflow'
import { useImageViewport } from '#shared/ui'
import styles from './ElementPreviewCanvas.module.scss'

interface ImageProps {
  snapshot: ElementSnapshot
  inspection?: ElementInspection
  selected?: number
  disabled: boolean
  showBounds: boolean
  onShowBounds: (show: boolean) => void
  onSelect: (index?: number) => void
  activation?: { key: string; onActivate: (index: number) => void }
}

type Gesture = { id: number; x: number; y: number; moved: boolean }
type CompletedPick = { index: number; key: string; repeated: boolean }
type ControlRegion = { index: number; bounds: Region }

function ElementRegionMarks({ regions, width, height, scale }: {
  regions: ControlRegion[]; width: number; height: number; scale: number
}) {
  const layer = useRef<HTMLCanvasElement>(null)
  const { token: { colorPrimary } } = theme.useToken()

  useEffect(() => {
    const canvas = layer.current
    if (!canvas || !scale || typeof CanvasRenderingContext2D === 'undefined') return
    const context = canvas.getContext('2d')
    if (!context) return
    // 普通边框共享一个绘制层，命中检测仍使用每个控件的原始矩形。
    context.clearRect(0, 0, width, height)
    context.strokeStyle = colorPrimary
    context.globalAlpha = 0.85
    context.lineWidth = 1 / scale
    context.beginPath()
    for (const { bounds } of regions) context.rect(bounds.x, bounds.y, bounds.width, bounds.height)
    context.stroke()
  }, [colorPrimary, height, regions, scale, width])

  return <canvas ref={layer} className={styles['region-layer']} width={width} height={height} />
}

function boundsStyle(bounds: Region, size: { width: number; height: number }) {
  return {
    left: `${bounds.x * 100 / size.width}%`, top: `${bounds.y * 100 / size.height}%`,
    width: `${bounds.width * 100 / size.width}%`, height: `${bounds.height * 100 / size.height}%`,
  }
}

function ElementSnapshotView({ snapshot, inspection, selected, disabled, showBounds, onShowBounds, onSelect, activation }: ImageProps) {
  const { t } = useTranslation()
  const [url, setURL] = useState<string>()
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [hovered, setHovered] = useState<number>()
  const image = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture>(undefined)
  const completedPick = useRef<CompletedPick>(undefined)
  const size = snapshot.metadata
  const ready = status === 'ready'
  const view = useImageViewport(size, ready)
  const regions = useMemo(() => (inspection?.nodes ?? []).flatMap((node, index) => {
    const bounds = inspection?.highlights?.[index]
    // 窗口根节点通常覆盖整张截图，仍可从树中选中它以查看完整边界。
    return bounds && (node.parent >= 0 || node.role !== 'window') ? [{ index, bounds }] : []
  }).sort((a, b) => a.bounds.width * a.bounds.height - b.bounds.width * b.bounds.height || b.index - a.index), [inspection])
  const selectedBounds = selected === undefined ? undefined : inspection?.highlights?.[selected]
  const canMark = ready && !!(regions.length || selectedBounds)
  const canPick = ready && showBounds && regions.length > 0 && !disabled
  const activeHover = canPick && hovered !== selected && !view.dragging ? hovered : undefined
  const hoveredBounds = activeHover === undefined ? undefined : inspection?.highlights?.[activeHover]
  const hoveredNode = activeHover === undefined ? undefined : inspection?.nodes[activeHover]

  useEffect(() => {
    const value = URL.createObjectURL(snapshot.blob)
    setURL(value)
    return () => URL.revokeObjectURL(value)
  }, [snapshot.blob])

  useEffect(() => {
    gesture.current = undefined
    completedPick.current = undefined
    setHovered(undefined)
  }, [activation?.key, canPick, inspection, view.zoom])

  const hit = (event: Pick<MouseEvent, 'clientX' | 'clientY'>) => {
    const rect = image.current?.getBoundingClientRect()
    if (!rect || !rect.width || !rect.height) return undefined
    const x = (event.clientX - rect.left) * size.width / rect.width
    const y = (event.clientY - rect.top) * size.height / rect.height
    return regions.find(({ bounds }) => x >= bounds.x && x < bounds.x + bounds.width && y >= bounds.y && y < bounds.y + bounds.height)?.index
  }
  const down = (event: PointerEvent<HTMLDivElement>) => {
    setHovered(undefined)
    if (canPick && event.isPrimary && event.button === 0 && !event.ctrlKey) {
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false }
    }
    view.handlers.onPointerDown(event)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current
    if (current?.id === event.pointerId) {
      current.moved ||= Math.hypot(event.clientX - current.x, event.clientY - current.y) > 4
    } else if (canPick && !view.dragging && event.buttons === 0 && event.pointerType !== 'touch') {
      setHovered(hit(event))
    }
    view.handlers.onPointerMove(event)
  }
  const up = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current
    const previous = completedPick.current
    completedPick.current = undefined
    if (current?.id === event.pointerId) {
      gesture.current = undefined
      if (canPick && !event.ctrlKey && !current.moved && Math.hypot(event.clientX - current.x, event.clientY - current.y) <= 4) {
        const index = hit(event)
        if (index !== undefined && activation && event.pointerType !== 'touch') {
          completedPick.current = { index, key: activation.key, repeated: previous?.index === index && previous.key === activation.key }
        }
        onSelect(index)
      }
    }
    view.handlers.onPointerUp(event)
  }
  const cancel = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.id === event.pointerId) {
      gesture.current = undefined
      completedPick.current = undefined
    }
    view.handlers.onPointerCancel(event)
  }
  const activate = (event: MouseEvent<HTMLDivElement>) => {
    const picked = completedPick.current
    completedPick.current = undefined
    // 浏览器确认双击时，两次按放都必须命中同一控件，拖动平移不会选用控件。
    if (canPick && activation && event.button === 0 && !event.ctrlKey &&
      picked?.repeated && picked.key === activation.key && picked.index === hit(event)) {
      activation.onActivate(picked.index)
    }
  }
  const locate = () => {
    if (!selectedBounds) return
    onShowBounds(true)
    view.reveal([selectedBounds.x, selectedBounds.y, selectedBounds.x + selectedBounds.width, selectedBounds.y + selectedBounds.height])
  }

  return <>
    <div className={styles.stage}>
      <div ref={view.viewport} className={styles.viewport} tabIndex={ready ? 0 : -1}
        role="group" aria-label={t('desktopWorkflow.previewTools.viewport')}
        data-picking={canPick && hovered !== undefined} data-panning={view.dragging} data-pannable={view.canPan}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel}
        onDoubleClick={activation ? activate : undefined}
        onPointerLeave={() => {
          setHovered(undefined)
          if (!view.dragging) { gesture.current = undefined; completedPick.current = undefined }
        }}
        onKeyDown={view.handlers.onKeyDown} onBlur={() => {
          gesture.current = undefined
          completedPick.current = undefined
          view.stopPanning()
        }}>
        {url && status !== 'failed' && <div ref={image} className={styles.image} data-ready={ready} style={{
          width: size.width * view.scale, height: size.height * view.scale,
          transform: `translate(-50%, -50%) translate(${view.offset.x}px, ${view.offset.y}px)`,
        }}>
          <img src={url} alt={t('desktopWorkflow.readonlyScreen')} draggable={false}
            onLoad={() => setStatus('ready')} onError={() => setStatus('failed')} />
          {ready && showBounds && <div className={styles.marks} aria-hidden>
            {regions.length > 0 && <ElementRegionMarks regions={regions} width={size.width} height={size.height} scale={view.scale} />}
            {hoveredBounds && <span className={styles.hovered} style={boundsStyle(hoveredBounds, size)} />}
            {selectedBounds && <span className={styles.selected} data-control-region={selected} style={boundsStyle(selectedBounds, size)} />}
          </div>}
        </div>}
        {status === 'loading' && <div className={styles['image-status']} role="status"><Spin size="small" /><span>{t('desktopWorkflow.elements.loadingImage')}</span></div>}
        {status === 'failed' && <div className={styles['image-status']} role="status"><ScanLine size={24} /><span>{t('desktopWorkflow.elements.noFrame')}</span></div>}
      </div>
      {hoveredNode && <div className={styles['hover-label']}>
        <strong>{hoveredNode.name || t('desktopWorkflow.elements.unnamed')}</strong><small>{hoveredNode.role}</small>
      </div>}
    </div>
    <div className={styles.tools} role="toolbar" aria-label={t('desktopWorkflow.previewTools.title')}>
      <Tooltip title={t('desktopWorkflow.fit')}><Button size="small" type="text" icon={<Maximize size={15} />} disabled={!ready}
        onClick={() => view.changeZoom('fit')} aria-label={t('desktopWorkflow.fit')} /></Tooltip>
      <Button size="small" type="text" icon={<Minus size={15} />} disabled={!ready || !view.canZoomOut}
        onClick={() => view.adjustZoom(-1)} aria-label={t('imagePreview.zoomOut')} />
      <span className={styles.zoom}>{ready ? `${Math.round(view.scale * 100)}%` : '—'}</span>
      <Button size="small" type="text" icon={<Plus size={15} />} disabled={!ready || !view.canZoomIn}
        onClick={() => view.adjustZoom(1)} aria-label={t('imagePreview.zoomIn')} />
      <Tooltip title={t('desktopWorkflow.elements.locate')}><Button size="small" type="text" icon={<Crosshair size={15} />}
        disabled={!ready || !selectedBounds || disabled} onClick={locate} aria-label={t('desktopWorkflow.elements.locate')} /></Tooltip>
      <Button size="small" type="text" className={styles['bounds-toggle']} icon={showBounds ? <Eye size={15} /> : <EyeOff size={15} />}
        disabled={!canMark} aria-pressed={showBounds} onClick={() => onShowBounds(!showBounds)}>
        {t('desktopWorkflow.elements.showBounds')}
      </Button>
      {ready && inspection && showBounds && <small className={styles['tool-hint']}>
        {t(!regions.length ? 'desktopWorkflow.elements.noMappedControls'
          : activation ? 'desktopWorkflow.windows.pickOnImage' : 'desktopWorkflow.elements.pickOnImage')}
      </small>}
    </div>
  </>
}

export function ElementPreviewCanvas({ snapshot, inspection, selected, busy, analyzing, onReload, onSelect, initialAnalysisLabel, headerActions, activation, reloadShortcut }: {
  snapshot?: ElementSnapshot; inspection?: ElementInspection; selected?: number
  busy: boolean; analyzing: boolean; onReload: () => void; onSelect: (index?: number) => void
  initialAnalysisLabel?: string
  headerActions?: ReactNode
  activation?: ImageProps['activation']
  reloadShortcut?: string
}) {
  const { t } = useTranslation()
  const [showBounds, setShowBounds] = useState(true)
  const start = !inspection && initialAnalysisLabel
  const reloadLabel = start || t('desktopWorkflow.elements.reanalyze')
  return <section className={styles.surface} aria-label={t('desktopWorkflow.elements.preview')} aria-busy={analyzing}>
    <header className={styles.heading}>
      <div className={styles.title}>
        <ScanLine size={16} aria-hidden /><strong>{t('desktopWorkflow.elements.preview')}</strong>
        {snapshot && <small>{snapshot.metadata.width} × {snapshot.metadata.height}</small>}
      </div>
      <div className={styles['header-actions']}>
        <Tooltip title={reloadShortcut}>
          <Button size="small" type={start ? 'primary' : 'default'} icon={start ? <ScanLine size={14} /> : <RotateCw size={14} />}
            aria-label={reloadLabel} aria-busy={analyzing || undefined} loading={analyzing} disabled={busy} onClick={onReload}>
            {reloadLabel}
          </Button>
        </Tooltip>
        {headerActions}
      </div>
    </header>
    {snapshot ? <ElementSnapshotView key={snapshot.screenshotID} snapshot={snapshot} inspection={inspection}
      selected={selected} disabled={busy || analyzing} onSelect={onSelect} showBounds={showBounds} onShowBounds={setShowBounds} activation={activation} />
      : <div className={styles.stage}>
        <div className={styles['image-status']} role="status">
          {analyzing ? <Spin size="small" /> : <ScanLine size={28} strokeWidth={1.5} />}
          <span>{t(analyzing ? 'desktopWorkflow.elements.analyzing' : inspection ? 'desktopWorkflow.elements.noFrame' : 'desktopWorkflow.elements.previewUnavailable')}</span>
        </div>
      </div>}
  </section>
}
