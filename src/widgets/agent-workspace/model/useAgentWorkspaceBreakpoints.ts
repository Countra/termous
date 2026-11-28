import { useLayoutEffect, useState, type RefObject } from 'react'
import { useElementWidth } from '#shared/hooks'

const inspectorWidth = 1_040
const sessionsWidth = 720
const inspectorViewportFallback = '(max-width: 1280px)'
const sessionsViewportFallback = '(max-width: 960px)'

export function useAgentWorkspaceBreakpoints(containerRef: RefObject<HTMLElement | null>) {
  const width = useElementWidth(containerRef)
  const [viewport, setViewport] = useState(readViewportBreakpoints)

  useLayoutEffect(() => {
    if (width) return
    const update = () => setViewport(readViewportBreakpoints())
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [width])

  const breakpoints = width > 0 ? breakpointsForWidth(width) : viewport
  return { ...breakpoints, width }
}

function readViewportBreakpoints() {
  if (typeof window === 'undefined') {
    return { inspectorOverlay: false, sessionsOverlay: false }
  }
  if (typeof window.matchMedia === 'function') {
    return {
      inspectorOverlay: window.matchMedia(inspectorViewportFallback).matches,
      sessionsOverlay: window.matchMedia(sessionsViewportFallback).matches,
    }
  }
  return breakpointsForWidth(Math.max(0, window.innerWidth - 280))
}

function breakpointsForWidth(width: number) {
  return {
    inspectorOverlay: width <= inspectorWidth,
    sessionsOverlay: width <= sessionsWidth,
  }
}
