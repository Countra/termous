import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { Script } from '#entities/desktop-workflow'
import styles from './WorkflowScriptList.module.scss'

type PreviewTrigger = 'pointer' | 'focus'
type PreviewTarget = { id: string; anchor: HTMLButtonElement; trigger: PreviewTrigger; origin: DOMRect }

export const scriptDetailsWidth = 320
const hoverDelay = 340
const focusDelay = 140
const leaveDelay = 180

function placementFor(anchor: HTMLButtonElement) {
  const viewportWidth = anchor.ownerDocument.documentElement.clientWidth
  const { left, right } = anchor.getBoundingClientRect()
  const space = Math.min(scriptDetailsWidth, viewportWidth - 24) + 8
  if (viewportWidth - right >= space) return 'rightTop'
  if (left >= space) return 'leftTop'
  return 'bottomLeft'
}

export function useWorkflowScriptPreview(scripts: Script[], enabled: boolean, filter: string) {
  const [open, setOpen] = useState<{ id: string; anchor: HTMLButtonElement; placement: ReturnType<typeof placementFor> }>()
  const target = useRef<PreviewTarget>(undefined)
  const timer = useRef<number>(undefined)

  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current)
    target.current = undefined
    setOpen(undefined)
  }, [])

  useLayoutEffect(() => {
    dismiss()
    if (!enabled) return

    const onScroll = (event: Event) => {
      const current = target.current
      if (current?.trigger !== 'pointer' || (event.target instanceof Element && event.target.closest(`.${styles.details}`))) return
      // 滚动通知可能晚于指针进入，只在锚点位置确实变化时关闭。
      const { left, top } = current.anchor.getBoundingClientRect()
      if (left !== current.origin.left || top !== current.origin.top) dismiss()
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && target.current) dismiss()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('blur', dismiss)
    return () => {
      window.clearTimeout(timer.current)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('keydown', onEscape, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('blur', dismiss)
    }
  }, [dismiss, enabled, filter])

  useLayoutEffect(() => {
    const id = target.current?.id
    if (id && !scripts.some(script => script.id === id)) dismiss()
  }, [dismiss, scripts])

  useLayoutEffect(() => {
    if (!open || typeof IntersectionObserver === 'undefined') return
    // 浮层通过 Portal 渲染，锚点隐藏或滚出侧栏时需要主动关闭。
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting && target.current?.anchor === open.anchor) dismiss()
    })
    observer.observe(open.anchor)
    return () => observer.disconnect()
  }, [dismiss, open])

  function enter(id: string, anchor: HTMLButtonElement, trigger: PreviewTrigger) {
    if (!enabled) return
    window.clearTimeout(timer.current)
    const previous = target.current
    if (previous?.id !== id || previous.trigger !== 'focus') target.current = { id, anchor, trigger, origin: anchor.getBoundingClientRect() }
    if (open?.id === id) return
    setOpen(undefined)
    timer.current = window.setTimeout(() => {
      if (anchor.isConnected && !anchor.closest('[hidden], [inert]')) setOpen({ id, anchor, placement: placementFor(anchor) })
      else dismiss()
    }, trigger === 'focus' ? focusDelay : hoverDelay)
  }

  function keep(id: string) {
    if (target.current?.id === id && open?.id === id) window.clearTimeout(timer.current)
  }

  function leave(id: string) {
    if (target.current?.id !== id || target.current.trigger === 'focus') return
    if (open?.id !== id) { dismiss(); return }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(dismiss, leaveDelay)
  }

  function blur(id: string) {
    if (target.current?.id === id && target.current.trigger === 'focus') dismiss()
  }

  return { open: enabled ? open : undefined, enter, keep, leave, blur, dismiss }
}
