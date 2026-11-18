import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'

const olderThreshold = 128
const threshold = 64
const rowSelector = '[data-history-row]'
type Direction = 'older' | 'newer'

function visibleRows(root: HTMLElement) {
  const viewport = root.getBoundingClientRect(), offsets = new Map<string, number>()
  for (const row of root.querySelectorAll<HTMLElement>(rowSelector)) {
    const rect = row.getBoundingClientRect()
    if (rect.top >= viewport.bottom) break
    if (rect.bottom > viewport.top) offsets.set(row.dataset.historyRow!, rect.top - viewport.top)
    if (offsets.size >= 8) break
  }
  return offsets
}
function restoreRows(root: HTMLElement, rows: Map<string, number>) {
  const top = root.getBoundingClientRect().top
  for (const row of root.querySelectorAll<HTMLElement>(rowSelector)) {
    const offset = rows.get(row.dataset.historyRow!)
    if (offset === undefined) continue
    root.scrollTop += row.getBoundingClientRect().top - top - offset
    return true
  }
  return false
}

export function useTimelineScroll(history: CodingAgentHistoryWindow | undefined, reading: boolean, older: () => Promise<void>, newer?: () => Promise<void>, latest?: () => void) {
  const root = useRef<HTMLDivElement>(null), following = useRef(true)
  const end = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null), [away, setAway] = useState(false)
  const pending = useRef(false), lastRequest = useRef<{ token: unknown; direction: Direction } | undefined>(undefined)
  const anchor = useRef<{ token: unknown; direction: Direction; rows: Map<string, number> } | undefined>(undefined)
  const cursor = history?.next_cursor, forward = history?.paging?.newer, detached = !!history?.latestEvicted
  const view = history?.view, activeView = useRef<typeof view>(undefined)
  const request = useCallback((direction: Direction, retry = false) => {
    const el = root.current, token = direction === 'older' ? cursor : forward, load = direction === 'older' ? older : newer
    if (!el || !token || (direction === 'newer' && !detached) || !load || reading || pending.current) return
    if (!retry && lastRequest.current?.direction === direction && lastRequest.current.token === token) return
    lastRequest.current = { token, direction }; pending.current = true
    following.current = false
    anchor.current = { token, direction, rows: visibleRows(el) }
    void load().finally(() => { pending.current = false })
  }, [cursor, forward, detached, newer, older, reading])

  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    if (view !== activeView.current) {
      activeView.current = view; anchor.current = undefined; lastRequest.current = undefined
      following.current = !view?.position || !restoreRows(el, view.position)
      if (following.current && detached) { latest?.(); return }
      setAway(!following.current)
    }
    const saved = anchor.current
    if (saved && saved.token !== (saved.direction === 'older' ? cursor : forward)) {
      if (!restoreRows(el, saved.rows)) el.scrollTop = saved.direction === 'older' ? el.scrollHeight : 0
      anchor.current = undefined
    } else if (following.current) el.scrollTop = el.scrollHeight
  }, [history, view, cursor, forward, detached, latest])

  useLayoutEffect(() => {
    const el = root.current
    // 保存消息身份与视口偏移，重新进入时窗口宽度、内容高度可能已经变化。
    if (!el || !view) return
    return () => {
      if (following.current) delete view.position
      else { const rows = visibleRows(el); if (rows.size) view.position = rows }
    }
  }, [view])

  useLayoutEffect(() => {
    const el = root.current
    if (!el?.clientHeight) return
    if (el.scrollHeight <= el.clientHeight) {
      if (detached) request('newer')
      else if (!history?.evicted) request('older')
    }
  }, [history, detached, request])

  useLayoutEffect(() => {
    const el = root.current, edge = end.current
    if (!el || !edge || !detached || reading || typeof IntersectionObserver === 'undefined') return
    // 拖动滚动条停在边界时，浏览器可能合并滚动事件；以实际可见的页尾接续。
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) request('newer')
    }, { root: el, rootMargin: `0px 0px ${threshold}px 0px` })
    observer.observe(edge)
    return () => observer.disconnect()
  }, [detached, reading, request])

  useLayoutEffect(() => {
    const el = root.current, column = content.current
    if (!el || !column || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (following.current && !detached) el.scrollTop = el.scrollHeight
      const awayFromBottom = detached || el.scrollHeight - el.clientHeight - el.scrollTop > threshold
      if (!awayFromBottom) following.current = true
      setAway(awayFromBottom)
    })
    observer.observe(column); observer.observe(el)
    return () => observer.disconnect()
  }, [detached])

  function toBottom() {
    anchor.current = undefined; following.current = true
    if (view) delete view.position
    if (root.current) { root.current.scrollTop = root.current.scrollHeight; root.current.focus({ preventScroll: true }) }
    setAway(false)
    if (detached) latest?.()
  }
  function onScroll() {
    const el = root.current
    if (!el) return
    const nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight <= threshold
    following.current = !detached && nearEnd
    setAway(!following.current)
    if (anchor.current) anchor.current.rows = visibleRows(el)
    if (el.scrollTop <= olderThreshold && !following.current) request('older')
    else if (nearEnd && detached) request('newer')
  }
  function scrollEdge(direction: Direction) {
    const el = root.current
    if (el && (direction === 'older' ? el.scrollTop <= olderThreshold : el.scrollHeight - el.clientHeight - el.scrollTop <= olderThreshold)) request(direction, true)
  }
  return { ref: root, content, end, onScroll, scrollEdge, away, toBottom, holdPosition: () => { following.current = false } }
}
