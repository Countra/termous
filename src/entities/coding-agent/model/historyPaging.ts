import type { CodingAgentHistoryPage, CodingAgentItem } from '#common/coding-agent'
import { appendHistorySlice, mergeCodingAgentTurns, partitionHistoryItems, retainItemMetadata, type CodingAgentHistoryWindow, type HistorySlice } from './history.ts'

export const historyItemKey = (item: CodingAgentItem) => JSON.stringify([item.turn_id, item.id])

// 实时预览可能横跨原生页首。以两边共有的消息为锚点插入，保留原生顺序和已确认的完整输出。
function mergeLivePreview(items: CodingAgentItem[], live?: CodingAgentItem[]) {
  if (!live?.length) return items
  const stored = new Map(items.map(item => [historyItemKey(item), item]))
  const before = new Map<string, CodingAgentItem[]>()
  let pending: CodingAgentItem[] = []
  for (const item of live) {
    const key = historyItemKey(item), native = stored.get(key)
    if (!native) { pending.push(item); continue }
    if (pending.length) { before.set(key, pending); pending = [] }
    const hasNewText = !native.completed_at_ms && native.status !== 'completed' && !item.truncated && item.text.length > native.text.length
    stored.set(key, hasNewText ? retainItemMetadata(item, native) : retainItemMetadata(native, item))
  }
  const result: CodingAgentItem[] = []
  for (const [key, item] of stored) result.push(...(before.get(key) ?? []), item)
  return result.concat(pending)
}

function mergeSlice(current: CodingAgentHistoryWindow, incoming: HistorySlice, direction: 'older' | 'newer', cached: boolean): CodingAgentHistoryWindow {
  const older = direction === 'older'
  const paging = { older: current.paging?.older ?? [], newer: current.paging?.newer ?? [] }
  if (cached) paging[direction] = paging[direction].slice(0, -1)
  const { items, displaced } = partitionHistoryItems(current.items, incoming.items, older)
  if (displaced.length) {
    const side = older ? 'newer' : 'older'
    paging[side] = appendHistorySlice(paging[side], { items: displaced, turns: mergeCodingAgentTurns(displaced, incoming.turns, current.turns) }, side)
  }
  return { ...current, items, turns: mergeCodingAgentTurns(items, incoming.turns, current.turns),
    paging, latestEvicted: !!paging.newer.length, evicted: !!(paging.older.length || paging.newer.length) }
}

export function prependHistory(current: CodingAgentHistoryWindow, page: CodingAgentHistoryPage) {
  const boundary = current.items[0]
  const overlap = boundary ? page.items.findIndex(item => historyItemKey(item) === historyItemKey(boundary)) : -1
  const incoming = overlap < 0 ? page : { ...page, items: page.items.slice(0, overlap) }
  return { ...mergeSlice(current, incoming, 'older', false), next_cursor: page.next_cursor, truncated: current.truncated || page.truncated }
}

// 原生游标只指向尚未读取的历史。两侧已读正文按消息身份在内存窗口之间移动。
export function cachedHistoryPage(current: CodingAgentHistoryWindow, direction: 'older' | 'newer') {
  const pages = current.paging?.[direction]
  const next = pages?.[pages.length - 1]
  return next && mergeSlice(current, next, direction, true)
}

export function latestHistory(current: CodingAgentHistoryWindow) {
  const newer = current.paging?.newer
  if (!newer?.length) return current
  // 直接定位尾部，只合并能装入可见窗口的邻页，跳过的正文段保留原引用。
  const older = [...(current.paging?.older ?? []), { items: current.items, turns: current.turns }, ...newer.slice(1).reverse()]
  let head = newer[0]
  while (older.length) {
    const previous = older.pop()!
    const { items, displaced } = partitionHistoryItems(previous.items, head.items)
    head = { items, turns: mergeCodingAgentTurns(items, previous.turns, head.turns) }
    if (displaced.length) {
      older.push({ items: displaced, turns: mergeCodingAgentTurns(displaced, previous.turns) })
      break
    }
  }
  return { ...current, ...head, paging: { older, newer: [] }, latestEvicted: false, evicted: !!older.length }
}

export function refreshHistory(current: CodingAgentHistoryWindow | undefined, page: CodingAgentHistoryPage, sequence: number, revision: number, initialItems: CodingAgentItem[] = []): CodingAgentHistoryWindow {
  const first = page.items[0] ?? page.live_items?.[0]
  const firstNative = first?.kind === 'userQuestion' ? page.items.find(item => item.kind !== 'userQuestion') : first
  let overlap = current && first ? current.items.findIndex(item => historyItemKey(item) === historyItemKey(first)) : -1
  if (overlap < 0 && current && firstNative && first !== firstNative) {
    overlap = current.items.findIndex(item => historyItemKey(item) === historyItemKey(firstNative))
  }
  const prefix = overlap > 0 ? current!.items.slice(0, overlap) : []
  const initial = new Set(initialItems)
  const known = new Map(current?.items.map(item => [historyItemKey(item), item]))
  const refreshed = page.items.map(item => retainItemMetadata(item, known.get(historyItemKey(item))))
  const live = current && current.revision > sequence ? current.items.filter(item => !initial.has(item)) : []
  const { items, displaced } = partitionHistoryItems(mergeLivePreview([...prefix, ...refreshed], page.live_items), live)
  const older = overlap >= 0 ? [...(current?.paging?.older ?? [])] : []
  if (displaced.length) older.push({ items: displaced, turns: mergeCodingAgentTurns(displaced, current?.turns, page.turns) })
  const keepsPrefix = overlap >= 0 && (prefix.length > 0 || !!current?.paging?.older.length)
  return { ...page, items, next_cursor: keepsPrefix ? current?.next_cursor : page.next_cursor,
    paging: { older, newer: [] }, view: overlap >= 0 ? current?.view ?? {} : {}, evicted: !!older.length, latestEvicted: false,
    turns: mergeCodingAgentTurns(items, current?.turns, page.turns), revision, dirty: !!current && current.revision > sequence }
}
