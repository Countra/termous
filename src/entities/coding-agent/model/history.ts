import type { CodingAgentHistoryPage, CodingAgentItem, CodingAgentTurnSummary } from '#common/coding-agent'

const MAX_ITEMS = 600
const MAX_TEXT = 4 * 1024 * 1024
export function itemSize(item: CodingAgentItem) {
  return item.text.length + (item.title?.length ?? 0) + (item.subject?.length ?? 0)
    + (item.questions?.reduce((n, question) => n + question.text.length + (question.answers?.reduce((size, answer) => size + answer.length, 0) ?? 0), 0) ?? 0)
    + (item.files?.reduce((n, file) => n + file.path.length + file.diff.length, 0) ?? 0)
    + (item.attachments?.reduce((n, attachment) => n + attachment.kind.length + attachment.name.length, 0) ?? 0)
}
// 原生历史可能省略实时事件中的时间以及正文完成状态，保留已经确认的元数据。
export function retainItemMetadata(item: CodingAgentItem, known?: CodingAgentItem): CodingAgentItem {
  if (!known) return item
  const started_at_ms = item.started_at_ms ?? known.started_at_ms
  const completed_at_ms = item.completed_at_ms ?? known.completed_at_ms
  const textOutput = item.kind === 'agentMessage' || item.kind === 'plan'
  const status = item.status ?? (textOutput && known.status === 'completed' ? known.status : undefined)
  if (started_at_ms === item.started_at_ms && completed_at_ms === item.completed_at_ms && status === item.status) return item
  return { ...item, started_at_ms, completed_at_ms, ...(status !== item.status ? { status } : {}) }
}
export function partitionHistoryItems(current: CodingAgentItem[], incoming: CodingAgentItem[], older = false) {
  const map = new Map<string, CodingAgentItem>()
  for (const item of older ? [...incoming, ...current] : [...current, ...incoming]) {
    const key = `${item.turn_id}\0${item.id}`, previous = map.get(key)
    map.set(key, retainItemMetadata(item, previous))
  }
  const items = [...map.values()]
  let size = items.reduce((sum, item) => sum + itemSize(item), 0)
  let first = 0, end = items.length
  while (end - first > 1 && (end - first > MAX_ITEMS || size > MAX_TEXT)) {
    size -= itemSize(older ? items[--end] : items[first++])
  }
  if (first === 0 && end === items.length) return { items, displaced: [] }
  return { items: items.slice(first, end), displaced: older ? items.slice(end) : items.slice(0, first) }
}
export function mergeCodingAgentItems(current: CodingAgentItem[], incoming: CodingAgentItem[], older = false) {
  const { items, displaced } = partitionHistoryItems(current, incoming, older)
  return { items, evicted: displaced.length > 0 }
}
export interface HistorySlice { items: CodingAgentItem[]; turns?: CodingAgentTurnSummary[] }
// 持续输出可能每次只挤出一条消息，合并相邻的小段可避免回看时逐条切换窗口。
export function appendHistorySlice(slices: HistorySlice[], incoming: HistorySlice, side: 'older' | 'newer') {
  const near = slices[slices.length - 1]
  if (near && near.items.length + incoming.items.length <= 80) {
    const items = side === 'older' ? [...near.items, ...incoming.items] : [...incoming.items, ...near.items]
    if (items.reduce((sum, item) => sum + itemSize(item), 0) <= 1024 * 1024) {
      return [...slices.slice(0, -1), { items, turns: mergeCodingAgentTurns(items, near.turns, incoming.turns) }]
    }
  }
  return [...slices, incoming]
}
export interface HistoryPaging {
  // 两侧均按离当前窗口由远到近排列，栈顶是下一段已读正文。
  older: HistorySlice[]
  newer: HistorySlice[]
}
export interface CodingAgentReadingView { position?: Map<string, number> }
export interface CodingAgentHistoryWindow extends CodingAgentHistoryPage { view?: CodingAgentReadingView; paging?: HistoryPaging; revision: number; dirty: boolean; evicted: boolean; latestEvicted?: boolean }

// 摘要与消息共享窗口预算；轮次刚开始时允许先于第一条消息到达。
export function mergeCodingAgentTurns(items: CodingAgentItem[], previous?: CodingAgentTurnSummary[], incoming?: CodingAgentTurnSummary[], pending?: string) {
  const ids = new Set(items.map(item => item.turn_id))
  if (pending) ids.add(pending)
  const turns = new Map<string, CodingAgentTurnSummary>()
  for (const list of [previous, incoming]) for (const turn of list ?? []) {
    if (!ids.has(turn.id)) continue
    const known = turns.get(turn.id)
    if (known && known.status !== 'inProgress' && turn.status === 'inProgress') continue
    turns.set(turn.id, known?.status === turn.status ? { ...known, ...turn } : turn)
  }
  return turns.size ? [...turns.values()] : undefined
}
