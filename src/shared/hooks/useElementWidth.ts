import { useLayoutEffect, useState, type RefObject } from 'react'

export function useElementWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return

    const measure = () => setWidth(element.clientWidth)
    measure()
    const observer = typeof ResizeObserver === 'function'
      ? new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? element.clientWidth))
      : undefined
    observer?.observe(element)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ref])

  return width
}
