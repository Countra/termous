import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { usePersistentJsonState } from './usePersistentJsonState'

type ResizablePanelSide = 'left' | 'right'

interface UseResizablePanelWidthOptions {
  defaultWidth: number
  minWidth: number
  maxWidth: number
  side: ResizablePanelSide
  targetRef: RefObject<HTMLElement | null>
  cssVariableName: string
  onExpand?: () => void
  enabled?: boolean
}

export function useRafResizablePanelWidth({
  storageKey,
  ...options
}: UseResizablePanelWidthOptions & { storageKey: string }) {
  const [preferredWidth, setPreferredWidth] = usePersistentJsonState<number | null>(storageKey, null, parsePanelWidth)
  return useResizablePanelWidth({ ...options, preferredWidth, onWidthChange: setPreferredWidth })
}

export function useResizablePanelWidth({
  defaultWidth,
  minWidth,
  maxWidth,
  side,
  targetRef,
  cssVariableName,
  onExpand,
  enabled = true,
  preferredWidth,
  onWidthChange,
}: UseResizablePanelWidthOptions & { preferredWidth?: number | null; onWidthChange: (value: number | null) => void }) {
  const width = clamp(preferredWidth ?? defaultWidth, minWidth, maxWidth)
  const [resizing, setResizing] = useState(false)
  const widthRef = useRef(width)
  const cleanupRef = useRef<(() => void) | null>(null)
  const frameRef = useRef<number | null>(null)

  useLayoutEffect(() => {
    if (!resizing) {
      widthRef.current = width
    }
    targetRef.current?.style.setProperty(cssVariableName, `${widthRef.current}px`)
  })

  useEffect(() => {
    return () => {
      cleanupRef.current?.()
    }
  }, [])

  const cancelResize = useCallback(() => {
    if (!cleanupRef.current) return
    cleanupRef.current()
    cleanupRef.current = null
    setResizing(false)
  }, [])

  useLayoutEffect(() => {
    cancelResize()
  }, [cancelResize, enabled, minWidth, maxWidth])

  const beginResize = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (!enabled || event.button !== 0 || cleanupRef.current) {
        return
      }

      event.preventDefault()
      event.stopPropagation()
      onExpand?.()
      window.getSelection()?.removeAllRanges()

      const { clientX: pointerStartX, pointerId } = event
      const originWidth = widthRef.current
      let latestX = pointerStartX
      let committedWidth = originWidth

      const applyWidth = () => {
        frameRef.current = null
        const delta = side === 'left' ? latestX - pointerStartX : pointerStartX - latestX
        committedWidth = clamp(originWidth + delta, minWidth, maxWidth)
        widthRef.current = committedWidth
        targetRef.current?.style.setProperty(cssVariableName, `${committedWidth}px`)
      }

      const requestApply = () => {
        if (frameRef.current !== null) {
          return
        }
        frameRef.current = window.requestAnimationFrame(applyWidth)
      }

      const handlePointerMove = (moveEvent: globalThis.PointerEvent) => {
        if (moveEvent.pointerId !== pointerId) return
        latestX = moveEvent.clientX
        moveEvent.preventDefault()
        requestApply()
      }

      const stopListening = () => {
        window.removeEventListener('pointermove', handlePointerMove)
        window.removeEventListener('pointerup', handlePointerEnd)
        window.removeEventListener('pointercancel', handlePointerEnd)
        window.removeEventListener('blur', finishAndCommit)

        if (frameRef.current !== null) {
          window.cancelAnimationFrame(frameRef.current)
          frameRef.current = null
        }

        delete document.body.dataset.panelResizing
      }

      const finishAndCommit = () => {
        stopListening()
        applyWidth()
        cleanupRef.current = null
        if (committedWidth !== originWidth) onWidthChange(committedWidth)
        setResizing(false)
      }

      const handlePointerEnd = (endEvent: globalThis.PointerEvent) => {
        if (endEvent.pointerId === pointerId) finishAndCommit()
      }

      cleanupRef.current = stopListening
      setResizing(true)
      document.body.dataset.panelResizing = 'true'
      window.addEventListener('pointermove', handlePointerMove, { passive: false })
      window.addEventListener('pointerup', handlePointerEnd)
      window.addEventListener('pointercancel', handlePointerEnd)
      window.addEventListener('blur', finishAndCommit)
    },
    [cssVariableName, enabled, maxWidth, minWidth, onExpand, onWidthChange, side, targetRef],
  )

  return {
    side,
    width,
    minWidth,
    maxWidth,
    resizing,
    beginResize,
    cancelResize,
    setWidth: (value: number) => onWidthChange(clamp(value, minWidth, maxWidth)),
    resetWidth: () => onWidthChange(null),
  }
}

function parsePanelWidth(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}
