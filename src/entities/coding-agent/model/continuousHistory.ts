import type { CodingAgentHistoryPage, CodingAgentItem } from '#common/coding-agent'
import { mergeCodingAgentTurns, retainItemMetadata, type CodingAgentHistoryWindow } from './history.ts'
import { historyItemKey } from './historyPaging.ts'

// 游标始终指向整段已读历史之前。前插一页只登记消息引用，实时增量继续写入原来的最新窗口。
export function extendHistoryStart(history: CodingAgentHistoryWindow, page: CodingAgentHistoryPage): CodingAgentHistoryWindow {
  const older = history.paging?.older ?? []
  // 页首可能是尚未读到对应原生页的实时预览，完整合入此页后再按身份去重。
  const items = page.items
  const next = { ...history, next_cursor: page.next_cursor, truncated: history.truncated || page.truncated }
  if (!items.length) return next
  return { ...next, evicted: true, paging: { older: [{ items, turns: page.turns }, ...older], newer: history.paging?.newer ?? [] } }
}

// 只读视图连续展示所有已访问的页，分页边界不能切断同一轮的过程与最终答复。
export function continuousHistory(history: CodingAgentHistoryWindow): CodingAgentHistoryWindow {
  const paging = history.paging
  if (!paging?.older.length && !paging?.newer.length) return history
  const parts = [...paging.older, history, ...[...paging.newer].reverse()]
  const known = new Map<string, CodingAgentItem>()
  for (const part of parts) for (const item of part.items) {
    const key = historyItemKey(item)
    const previous = known.get(key)
    // 较旧的持久页与实时尾部偶有重叠，已取回的完整输出优先于截断预览。
    known.set(key, previous && !previous.truncated && item.truncated
      ? retainItemMetadata(previous, item) : retainItemMetadata(item, previous))
  }
  const items = [...known.values()]
  return { ...history, items, turns: mergeCodingAgentTurns(items, undefined, parts.flatMap(part => part.turns ?? [])),
    paging: undefined, evicted: false, latestEvicted: false }
}
