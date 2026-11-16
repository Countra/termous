import type { CodingAgentHistoryPage, CodingAgentItem } from '#common/coding-agent'

const MAX_ITEMS = 300
const MAX_TEXT = 2 * 1024 * 1024
export function mergeCodingAgentItems(current: CodingAgentItem[], incoming: CodingAgentItem[], older = false) {
  const map = new Map<string, CodingAgentItem>()
  for (const item of older ? [...incoming, ...current] : [...current, ...incoming]) map.set(`${item.turn_id}\0${item.id}`, item)
  const items = [...map.values()]
  let size = items.reduce((sum, item) => sum + item.text.length + (item.files?.reduce((n, file) => n + file.diff.length, 0) ?? 0), 0)
  let evicted = false
  while (items.length > 1 && (items.length > MAX_ITEMS || size > MAX_TEXT)) {
    const item = older ? items.pop()! : items.shift()!
    size -= item.text.length + (item.files?.reduce((n, file) => n + file.diff.length, 0) ?? 0); evicted = true
  }
  return { items, evicted }
}
export interface CodingAgentHistoryWindow extends CodingAgentHistoryPage { revision: number; dirty: boolean; evicted: boolean }
