import { useLayoutEffect, useRef, useState } from 'react'
import type { CodingAgentHistoryWindow } from '#entities/coding-agent'

const threshold = 64
const rowSelector = '[data-history-row]'
type Direction = 'older' | 'newer'

function visibleRows(root: HTMLElement) {
  const viewport = root.getBoundingClientRect(), offsets = new Map<string, number>()
  const groups = new Map<string, number>()
  for (const row of root.querySelectorAll<HTMLElement>(rowSelector)) {
    // 向已展开的组前插工具时，组标题可能原地不动；优先锚定读者看得见的具体步骤。
    const group = row.querySelector(':scope > button[aria-expanded="true"]') && row.querySelector(rowSelector)
    const rect = row.getBoundingClientRect()
    if (rect.top >= viewport.bottom) break
    if (rect.bottom > viewport.top) (group ? groups : offsets).set(row.dataset.historyRow!, rect.top - viewport.top)
    if (offsets.size >= 8) break
  }
  return new Map([...offsets, ...groups])
}
function restoreRows(root: HTMLElement, rows: Map<string, number>) {
  const top = root.getBoundingClientRect().top
  const candidates = new Map<string, HTMLElement>()
  for (const row of root.querySelectorAll<HTMLElement>(rowSelector)) {
    if (rows.has(row.dataset.historyRow!)) candidates.set(row.dataset.historyRow!, row)
  }
  for (const [key, offset] of rows) {
    const row = candidates.get(key)
    if (!row) continue
    root.scrollTop += row.getBoundingClientRect().top - top - offset
    return true
  }
  return false
}

function remainingScroll(root: HTMLElement) {
  return root.scrollHeight - root.clientHeight - root.scrollTop
}

export function useTimelineScroll(history: CodingAgentHistoryWindow | undefined, reading: boolean, older: () => Promise<void>, newer?: () => Promise<void>, latest?: () => void) {
  const root = useRef<HTMLDivElement>(null), following = useRef(true)
  const content = useRef<HTMLDivElement>(null), [away, setAway] = useState(false)
  const pending = useRef(false)
  const lastRequest = useRef<Partial<Record<Direction, string>>>({})
  const anchor = useRef<{ token: string; direction: Direction; rows: Map<string, number>; height: number; top: number } | undefined>(undefined)
  const lastTop = useRef(0)
  const detached = !!history?.latestEvicted
  const first = history?.items[0], tail = history?.items[history.items.length - 1]
  const cursor = history?.paging?.older.length ? JSON.stringify(['local', first?.turn_id, first?.id]) : history?.next_cursor
  const newerToken = detached ? JSON.stringify([tail?.turn_id, tail?.id]) : undefined
  const view = history?.view, activeView = useRef<typeof view>(undefined)
  const activity = useRef({ cursor, newerToken })

  function request(direction: Direction, retry = false) {
    const el = root.current, token = direction === 'older' ? cursor : newerToken, load = direction === 'older' ? older : newer
    if (!el || !token || !load || reading || pending.current) return
    if (!retry && lastRequest.current[direction] === token) return
    lastRequest.current[direction] = token
    pending.current = true
    following.current = false
    anchor.current = { token, direction, rows: visibleRows(el), height: el.scrollHeight, top: el.scrollTop }
    void load().finally(() => { pending.current = false })
  }

  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    if (activity.current.cursor !== cursor) delete lastRequest.current.older
    if (activity.current.newerToken !== newerToken) delete lastRequest.current.newer
    activity.current = { cursor, newerToken }
    if (view !== activeView.current) {
      activeView.current = view
      anchor.current = undefined
      lastRequest.current = {}
      const restored = !!view?.position && restoreRows(el, view.position)
      following.current = !detached && !restored
      lastTop.current = el.scrollTop
    }
    const saved = anchor.current
    if (saved && saved.token !== (saved.direction === 'older' ? cursor : newerToken)) {
      if (!restoreRows(el, saved.rows)) {
        if (!detached && saved.direction === 'older') el.scrollTop = Math.max(0, saved.top + el.scrollHeight - saved.height)
        else el.scrollTop = saved.direction === 'older' ? el.scrollHeight : 0
      }
      anchor.current = undefined
      lastTop.current = el.scrollTop
      following.current = saved.direction === 'newer' && !detached && remainingScroll(el) <= threshold
    } else if (following.current && !detached) {
      el.scrollTop = el.scrollHeight
      lastTop.current = el.scrollTop
    }
    setAway(detached || remainingScroll(el) > threshold)
  }, [history, view, cursor, newerToken, detached])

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
    const el = root.current, column = content.current
    if (!el || !column || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (following.current && !detached) {
        el.scrollTop = el.scrollHeight
        lastTop.current = el.scrollTop
      }
      setAway(detached || remainingScroll(el) > threshold)
    })
    observer.observe(column); observer.observe(el)
    return () => observer.disconnect()
  }, [detached])

  function toBottom() {
    anchor.current = undefined
    following.current = true
    if (view) delete view.position
    const el = root.current
    el?.focus({ preventScroll: true })
    if (detached) { latest?.(); return }
    if (el) {
      el.scrollTop = el.scrollHeight
      lastTop.current = el.scrollTop
    }
    setAway(false)
  }
  function onScroll() {
    const el = root.current
    if (!el) return
    const top = el.scrollTop
    // 内容收起或视口变大时，浏览器会把位置限制在新的滚动范围内。
    const max = Math.max(0, el.scrollHeight - el.clientHeight)
    const before = Math.min(lastTop.current, max)
    lastTop.current = top
    // 恢复锚点也会产生 scroll 事件，只有位置继续沿对应方向移动时才翻页。
    if (top === before) return
    const nearEnd = max - top <= threshold
    following.current = !detached && top > before && nearEnd
    setAway(detached || !nearEnd)
    if (pending.current && anchor.current) {
      anchor.current.rows = visibleRows(el)
      anchor.current.height = el.scrollHeight
      anchor.current.top = top
    }
    const margin = Math.min(Math.max(el.clientHeight, 320), 960, max / 2)
    const olderEdge = margin
    const newerEdge = max - margin
    if (before > olderEdge && top <= olderEdge) request('older')
    else if (before < newerEdge && top >= newerEdge) request('newer')
  }
  function scrollEdge(direction: Direction) {
    const el = root.current
    // 已贴边时滚轮和键盘可能无法改变 scrollTop，仍然允许按输入方向续读。
    if (el && (direction === 'older' ? el.scrollTop <= 1 : remainingScroll(el) <= 1)) request(direction)
  }
  function loadPage(direction: Direction) {
    root.current?.focus({ preventScroll: true })
    request(direction, true)
  }
  return { ref: root, content, onScroll, scrollEdge, away, toBottom, loadPage, holdPosition: () => { following.current = false } }
}
