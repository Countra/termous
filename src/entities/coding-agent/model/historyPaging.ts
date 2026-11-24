import type { CodingAgentHistoryPage, CodingAgentItem } from '#common/coding-agent'
import { appendHistorySlice, mergeCodingAgentTurns, partitionHistoryItems, retainItemMetadata, type CodingAgentHistoryWindow, type HistorySlice } from './history.ts'

export const historyItemKey = (item: CodingAgentItem) => JSON.stringify([item.turn_id, item.id])

// 实时预览可能横跨原生页首。以两边共有的消息为锚点插入，保留原生顺序和已确认的完整输出。
function mergeLivePreview(items: CodingAgentItem[], live?: CodingAgentItem[], keepTurnBoundaries = false) {
  if (!live?.length) return items
  const stored = new Map(items.map(item => [historyItemKey(item), item]))
  const firstInTurn = new Map<string, string>()
  if (keepTurnBoundaries) {
    for (const [key, item] of stored) {
      if (!firstInTurn.has(item.turn_id)) firstInTurn.set(item.turn_id, key)
    }
  }
  const before = new Map<string, CodingAgentItem[]>()
  let pending: CodingAgentItem[] = []
  let lastMatch: string | undefined
  for (const item of live) {
    const key = historyItemKey(item), native = stored.get(key)
    if (!native) { pending.push(item); continue }
    lastMatch = key
    if (pending.length) {
      const turnStart = firstInTurn.get(item.turn_id)
      if (turnStart && turnStart !== key) {
        const sameTurn = pending.findIndex(candidate => candidate.turn_id === item.turn_id)
        // 下一轮的用户消息可能刚被原生页补齐，上一轮的步骤仍应在轮次边界前。
        const earlierTurns = pending.splice(0, sameTurn < 0 ? pending.length : sameTurn)
        if (earlierTurns.length) before.set(turnStart, [...(before.get(turnStart) ?? []), ...earlierTurns])
      }
      if (pending.length) before.set(key, pending)
      pending = []
    }
    const hasNewText = !native.completed_at_ms && native.status !== 'completed' && !item.truncated && item.text.length > native.text.length
    stored.set(key, hasNewText ? retainItemMetadata(item, native) : retainItemMetadata(native, item))
  }
  const result: CodingAgentItem[] = []
  let tailAfterTurn: string | undefined
  for (const [key, item] of stored) {
    if (tailAfterTurn !== undefined && tailAfterTurn !== item.turn_id) {
      result.push(...pending)
      pending = []
      tailAfterTurn = undefined
    }
    result.push(...(before.get(key) ?? []), item)
    if (keepTurnBoundaries && key === lastMatch && pending.length) {
      const nextTurn = pending.findIndex(candidate => candidate.turn_id !== item.turn_id)
      // 同一轮的实时条目紧随已知消息，后续轮次等原生轮次收尾后再插入。
      result.push(...pending.splice(0, nextTurn < 0 ? pending.length : nextTurn))
      if (pending.length) tailAfterTurn = item.turn_id
    }
  }
  return result.concat(pending)
}

function retainUnsettledTurnItems(items: CodingAgentItem[], current: CodingAgentHistoryWindow | undefined, incoming: CodingAgentHistoryPage['turns']) {
  if (!current?.items.length) return items
  const summaries = mergeCodingAgentTurns(current.items, current.turns, incoming)
  const turns = new Set(summaries?.filter(turn => turn.status === 'inProgress' || turn.status === 'interrupted').map(turn => turn.id))
  if (!turns.size) return items

  // 中止请求及结束事件的补读都可能早于原生条目写入，已见步骤按原位置填入缺口。
  const native = new Map(items.map(item => [historyItemKey(item), item]))
  const preview: CodingAgentItem[] = []
  let missing = false
  for (const item of current.items) {
    const saved = native.get(historyItemKey(item))
    if (saved) preview.push(saved)
    else if (turns.has(item.turn_id)) { preview.push(item); missing = true }
  }
  return missing ? mergeLivePreview(items, preview, true) : items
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
  const preview = mergeLivePreview([...prefix, ...refreshed], page.live_items)
  const preserved = retainUnsettledTurnItems(preview, current, page.turns)
  const { items, displaced } = partitionHistoryItems(preserved, live)
  const older = overlap >= 0 ? [...(current?.paging?.older ?? [])] : []
  if (displaced.length) older.push({ items: displaced, turns: mergeCodingAgentTurns(displaced, current?.turns, page.turns) })
  const keepsPrefix = overlap >= 0 && (prefix.length > 0 || !!current?.paging?.older.length)
  return { ...page, items, next_cursor: keepsPrefix ? current?.next_cursor : page.next_cursor,
    paging: { older, newer: [] }, view: overlap >= 0 ? current?.view ?? {} : {}, evicted: !!older.length, latestEvicted: false,
    turns: mergeCodingAgentTurns(items, current?.turns, page.turns), revision, dirty: !!current && current.revision > sequence }
}
