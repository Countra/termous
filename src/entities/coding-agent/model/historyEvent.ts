import type { CodingAgentEvent } from '#common/coding-agent'
import { appendHistorySlice, mergeCodingAgentTurns, partitionHistoryItems, type CodingAgentHistoryWindow, type HistorySlice } from './history.ts'

export function applyHistoryEvent(window: CodingAgentHistoryWindow, event: CodingAgentEvent): CodingAgentHistoryWindow {
  const turn = event.type === 'turn' ? event.turn ?? (event.turn_id && event.status ? { id: event.turn_id, status: event.status } : undefined) : undefined
  if (!event.item && event.type !== 'delta' && !turn) return window
  const id = event.item?.id ?? event.item_id, turnId = event.item?.turn_id ?? event.turn_id
  const newer = window.paging?.newer ?? [], older = window.paging?.older ?? []
  const hasItem = (part: HistorySlice) => !!id && part.items.some(item => item.id === id && item.turn_id === turnId)
  const head = newer[0] ?? window
  let part = head
  if (id && !hasItem(head)) part = hasItem(window) ? window : newer.find(hasItem) ?? older.find(hasItem) ?? head
  let item = event.item
  if (event.type === 'delta') {
    const previous = part.items.find(value => value.id === id && value.turn_id === turnId)
    if (!previous) return window.dirty ? window : { ...window, dirty: true }
    const text = previous.text + (event.delta ?? '')
    item = { ...previous, text: text.slice(0, 262144), truncated: previous.truncated || text.length > 262144 }
  }
  const { items, displaced } = item ? partitionHistoryItems(part.items, [item]) : { items: part.items, displaced: [] }
  const updated = { items, turns: mergeCodingAgentTurns(items, part.turns, turn ? [turn] : undefined, turn?.id) }
  const split = displaced.length ? [{ items: displaced, turns: mergeCodingAgentTurns(displaced, part.turns) }] : []
  let paging = window.paging
  if (part === window && split.length) paging = { older: appendHistorySlice(older, split[0], 'older'), newer }
  else if (part !== window) {
    if (newer.includes(part)) paging = { older, newer: newer.flatMap(value => value === part ? [updated, ...split] : [value]) }
    else paging = { newer, older: older.flatMap(value => value === part ? [...split, updated] : [value]) }
  }
  return { ...window, ...(part === window ? updated : {}), paging, evicted: !!(paging?.older.length || paging?.newer.length),
    revision: Math.max(window.revision, event.sequence) }
}
