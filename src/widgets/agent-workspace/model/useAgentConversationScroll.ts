import { useCallback, useEffect, useLayoutEffect, useRef, useState, type UIEvent, type KeyboardEvent, type WheelEvent, type TouchEvent, type PointerEvent } from 'react'
import type { AgentWorkspacePresentation } from './types.ts'

export function useAgentConversationScroll({ active, sessionKey, presentation, content }: {
  active: boolean; sessionKey: string; presentation?: AgentWorkspacePresentation; content: unknown
}) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const following = useRef(presentation?.conversations?.[sessionKey]?.follow ?? true)
  const frame = useRef<number | undefined>(undefined)
  const lastTop = useRef(0)
  const touchY = useRef<number | undefined>(undefined)
  const pendingAnchor = useRef<{ id: string; message?: string; offset: number } | undefined>(undefined)
  const anchorFrame = useRef<number | undefined>(undefined)
  const pendingRestore = useRef<{ top: number; anchor?: string; offset?: number; pin?: boolean } | undefined>(undefined)
  const [showJumpToLatest, setShowJumpToLatest] = useState(!following.current)

  const cancelFrame = useCallback(() => {
    if (frame.current !== undefined) window.cancelAnimationFrame(frame.current)
    frame.current = undefined
  }, [])
  const pause = useCallback(() => {
    pendingRestore.current = undefined
    following.current = false
    cancelFrame()
    setShowJumpToLatest(true)
  }, [cancelFrame])
  const scrollToEnd = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    // 先记录程序滚动终点，后续 scroll 事件不能将布局调整误判为用户上滚。
    lastTop.current = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
    if (typeof viewport.scrollTo === 'function') viewport.scrollTo({ top: viewport.scrollHeight })
    else viewport.scrollTop = viewport.scrollHeight
    setShowJumpToLatest(false)
  }, [])
  const restorePosition = useCallback(() => {
    const viewport = viewportRef.current
    const saved = pendingRestore.current
    if (!viewport || !saved) return
    const anchor = [...viewport.querySelectorAll<HTMLElement>('[data-agent-message]')].find(node => node.dataset.agentMessage === saved.anchor)
    const target = anchor ? viewport.scrollTop + anchor.getBoundingClientRect().top
      - viewport.getBoundingClientRect().top - (saved.offset ?? 0) : saved.top
    viewport.scrollTop = Math.max(0, target)
    lastTop.current = viewport.scrollTop
    // 虚拟片段尚未挂载时高度不足；保留目标，在真实正文变高后完成恢复。
    if (!saved.pin && Math.abs(viewport.scrollTop - Math.max(0, target)) < 2) pendingRestore.current = undefined
  }, [])
  const scheduleFollow = useCallback(() => {
    if (!following.current && !pendingRestore.current || frame.current !== undefined) return
    frame.current = window.requestAnimationFrame(() => {
      frame.current = undefined
      if (pendingRestore.current) restorePosition()
      else if (following.current) scrollToEnd()
    })
  }, [restorePosition, scrollToEnd])

  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!active && !viewport?.getClientRects().length) return
    const saved = presentation?.conversations?.[sessionKey]
    if (viewport && saved && !saved.follow) {
      pendingRestore.current = saved
      restorePosition()
      following.current = false
      setShowJumpToLatest(true)
    }
  }, [active, presentation, restorePosition, sessionKey])

  const restoreAnchor = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const saved = pendingAnchor.current
    if (saved) {
      const anchor = [...viewport.querySelectorAll<HTMLElement>('[data-agent-part]')].find(node => node.dataset.agentPart === saved.id)
        ?? [...viewport.querySelectorAll<HTMLElement>('[data-agent-process-entry]')].find(node => node.dataset.agentProcessEntry === saved.message)
      if (anchor) viewport.scrollTop += anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - saved.offset
      lastTop.current = viewport.scrollTop
      pendingAnchor.current = undefined
    }
  }, [])
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !active && !viewport.getClientRects().length) return
    restoreAnchor()
    scheduleFollow()
  }, [active, content, restoreAnchor, scheduleFollow])
  useEffect(() => () => { if (anchorFrame.current !== undefined) window.cancelAnimationFrame(anchorFrame.current) }, [])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !active && !viewport.getClientRects().length) return
    // 正文增长和输入区挤压视口都需补齐尾部；每个视图共用一个尺寸观察器。
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(scheduleFollow)
    if (contentRef.current) observer?.observe(contentRef.current)
    observer?.observe(viewport)
    return () => { observer?.disconnect(); cancelFrame() }
  }, [active, cancelFrame, scheduleFollow])

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    if (!active) return
    const viewport = event.currentTarget
    // 正文尚未撑开时的布局滚动不能覆盖待恢复锚点；真实交互由各输入事件取消恢复。
    if (pendingRestore.current) { scheduleFollow(); return }
    const movedUp = viewport.scrollTop < lastTop.current - 1
    const atEnd = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 2
    // 内容增长会暂时拉开底部距离，折叠内容也可能向上钳制位置，这些布局变化不代表上滚意图。
    if (movedUp && !atEnd) pause()
    else if (atEnd && (following.current || viewport.scrollTop > lastTop.current)) {
      following.current = true
      setShowJumpToLatest(false)
    }
    if (following.current && !atEnd) scheduleFollow()
    lastTop.current = viewport.scrollTop
    if (presentation) {
      const top = viewport.getBoundingClientRect().top
      const anchor = [...viewport.querySelectorAll<HTMLElement>('[data-agent-message]')].find(node => node.getBoundingClientRect().bottom > top)
      ;(presentation.conversations ??= {})[sessionKey] = { top: viewport.scrollTop, follow: following.current,
        anchor: anchor?.dataset.agentMessage, offset: anchor ? anchor.getBoundingClientRect().top - top : undefined }
    }
  }
  const onWheel = (event: WheelEvent<HTMLDivElement>) => { if (active && (event.deltaY < 0 || pendingRestore.current)) pause() }
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => { touchY.current = event.touches[0]?.clientY }
  const onTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const y = event.touches[0]?.clientY
    if (active && y !== undefined && touchY.current !== undefined && (y > touchY.current || pendingRestore.current)) pause()
    touchY.current = y
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (active && !event.defaultPrevented && !(event.target instanceof HTMLElement && event.target.closest('input,textarea,[contenteditable="true"]'))
      && (['ArrowUp', 'PageUp', 'Home'].includes(event.key) || event.key === ' ' && event.shiftKey || pendingRestore.current && ['ArrowDown', 'PageDown', 'End', ' '].includes(event.key))) pause()
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (active && (event.target === event.currentTarget || pendingRestore.current)) pause()
  }
  const preserveAnchor = useCallback((automatic = false) => {
    if (automatic && following.current) { scheduleFollow(); return }
    const viewport = viewportRef.current
    const top = viewport?.getBoundingClientRect().top ?? 0
    const anchor = [...(viewport?.querySelectorAll<HTMLElement>('[data-agent-part]') ?? [])].find(node => node.getBoundingClientRect().bottom > top)
    if (anchor?.dataset.agentPart) pendingAnchor.current = { id: anchor.dataset.agentPart,
      message: anchor.closest<HTMLElement>('[data-agent-message]')?.dataset.agentMessage, offset: anchor.getBoundingClientRect().top - top }
    pause()
    if (anchorFrame.current !== undefined) window.cancelAnimationFrame(anchorFrame.current)
    anchorFrame.current = window.requestAnimationFrame(() => { anchorFrame.current = undefined; restoreAnchor() })
  }, [pause, restoreAnchor, scheduleFollow])
  const resume = () => {
    pendingRestore.current = undefined
    following.current = true
    pendingAnchor.current = undefined
    scrollToEnd()
    if (presentation && viewportRef.current) (presentation.conversations ??= {})[sessionKey] = { top: viewportRef.current.scrollTop, follow: true }
  }
  const navigateToMessage = useCallback((id: string) => {
    pause()
    pendingAnchor.current = undefined
    pendingRestore.current = { top: viewportRef.current?.scrollTop ?? 0, anchor: id, offset: 20, pin: true }
    restorePosition()
  }, [pause, restorePosition])
  return { viewportRef, contentRef, showJumpToLatest, preserveAnchor, resume, pause, navigateToMessage,
    scrollEvents: { onScroll, onWheel, onTouchStart, onTouchMove, onKeyDown, onPointerDown } }
}
