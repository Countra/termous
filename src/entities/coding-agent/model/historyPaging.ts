import type { CodingAgentHistoryPage, CodingAgentItem } from '#common/coding-agent'
import { mergeCodingAgentItems, mergeCodingAgentTurns, retainItemMetadata, type CodingAgentHistoryWindow, type HistoryPaging, type PageMark } from './history.ts'

const historyItemKey = (item: CodingAgentItem) => JSON.stringify([item.turn_id, item.id])
const nativeHistoryItem = (item: CodingAgentItem) => item.kind !== 'userQuestion'
function mark(page: CodingAgentHistoryPage, cursor?: string): PageMark {
  // 分页游标来自原生历史，补充提问的位置可在后续读取时改变。
  const first = page.items.find(nativeHistoryItem) ?? page.items[0]
  return { cursor, first: first && historyItemKey(first) }
}
function headPaging(page: CodingAgentHistoryPage): HistoryPaging {
  const head = mark(page)
  return { owners: new Map(page.items.map(item => [historyItemKey(item), head])), newer: [] }
}

// 原生历史从新到旧分页。恢复较新页时，如果最新页已因新消息移动，先找到与原窗口相接的一页。
export async function readNewerHistory(current: CodingAgentHistoryWindow, read: (cursor?: string) => Promise<CodingAgentHistoryPage>) {
  const newer = [...(current.paging?.newer ?? [])]
  const target = newer.pop()
  let cursor = target?.cursor
  let last = current.items[current.items.length - 1]
  for (let index = current.items.length - 1; index >= 0; index--) {
    if (!nativeHistoryItem(current.items[index])) continue
    last = current.items[index]
    break
  }
  const tail = last && historyItemKey(last)
  const seen = new Set<string | undefined>()
  while (!seen.has(cursor)) {
    seen.add(cursor)
    const page = await read(cursor)
    const keys = page.items.map(historyItemKey)
    if ((tail && keys.includes(tail)) || (target?.first && keys.includes(target.first))) return { page, cursor, newer }
    if (!page.next_cursor) break
    newer.push(mark(page, cursor))
    cursor = page.next_cursor
  }
  // 会话历史已被外部替换，旧位置失效，调用方重新从最新页开始。
  return undefined
}

export function extendHistory(current: CodingAgentHistoryWindow, page: CodingAgentHistoryPage, cursor: string | undefined, direction: 'older' | 'newer', revision: number, remaining?: PageMark[]): CodingAgentHistoryWindow {
  const older = direction === 'older'
  const paging = current.paging ?? headPaging(current)
  const newer = [...(remaining ?? paging.newer)]
  const incoming = mark(page, cursor)
  const owners = new Map(paging.owners)
  const oldHead = mark(current)
  const boundary = current.items[older ? 0 : current.items.length - 1]
  const overlap = boundary ? page.items.findIndex(item => historyItemKey(item) === historyItemKey(boundary)) : -1
  const additions = overlap < 0 ? page.items : older ? page.items.slice(0, overlap) : page.items.slice(overlap + 1)
  for (const item of additions) owners.set(historyItemKey(item), incoming)
  const merged = mergeCodingAgentItems(current.items, additions, older)
  const keptOwners = new Map(merged.items.map(item => {
    const key = historyItemKey(item)
    return [key, owners.get(key) ?? oldHead] as const
  }))
  let next = older ? page.next_cursor : current.next_cursor
  if (merged.evicted) {
    // 从远端向可见边界记录被裁掉的页；部分裁剪的一页同样可以按消息身份接续。
    const lost = current.items.filter(item => !keptOwners.has(historyItemKey(item)))
    if (older) {
      for (const item of lost.reverse()) {
        const owner = owners.get(historyItemKey(item)) ?? oldHead
        if (!newer.length || newer[newer.length - 1].cursor !== owner.cursor) newer.push(owner)
      }
    } else if (lost.length) next = (owners.get(historyItemKey(lost[lost.length - 1])) ?? oldHead).cursor
  }
  return { ...page, ...merged, view: current.view, next_cursor: next, paging: { owners: keptOwners, newer }, latestEvicted: newer.length > 0,
    turns: mergeCodingAgentTurns(merged.items, page.turns, current.turns), truncated: page.truncated || current.truncated,
    evicted: merged.evicted || current.evicted, dirty: current.dirty, revision }
}

// 最新页与已读历史有交集时保留较早的连续区段。失去交集表示阅读窗口需要重新定位。
export function refreshHistory(current: CodingAgentHistoryWindow | undefined, page: CodingAgentHistoryPage, sequence: number, revision: number, initialItems: CodingAgentItem[] = []): CodingAgentHistoryWindow {
  const first = page.items[0]
  const firstNative = first?.kind === 'userQuestion' ? page.items.find(item => item.kind !== 'userQuestion') : first
  let overlap = current && first ? current.items.findIndex(item => historyItemKey(item) === historyItemKey(first)) : -1
  // 补充记录可晚于原生页首次读取，允许用同页首条原生消息接续，保留已读的较旧历史。
  if (overlap < 0 && current && firstNative && first !== firstNative) {
    overlap = current.items.findIndex(item => historyItemKey(item) === historyItemKey(firstNative))
  }
  const prefix = overlap > 0 ? current!.items.slice(0, overlap) : []
  const live = current && current.revision > sequence ? current.items : []
  const initial = new Set(initialItems)
  const known = new Map(current?.items.map(item => [historyItemKey(item), item]))
  const refreshed = page.items.map(item => retainItemMetadata(item, known.get(historyItemKey(item))))
  const latest = mergeCodingAgentItems([...prefix, ...refreshed], live.filter(item => !initial.has(item)))
  const paging = headPaging(page)
  for (const item of prefix) {
    const key = historyItemKey(item), source = current?.paging?.owners.get(key)
    if (source) paging.owners.set(key, source)
  }
  return { ...page, ...latest, next_cursor: prefix.length && !latest.evicted ? current?.next_cursor : page.next_cursor,
    paging, view: overlap >= 0 ? current?.view ?? {} : {}, turns: mergeCodingAgentTurns(latest.items, current?.turns, page.turns), revision, dirty: !!current && current.revision > sequence }
}
