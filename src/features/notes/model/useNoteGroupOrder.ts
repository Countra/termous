import { useMemo } from 'react'
import type { NoteGroup } from '#entities/note'
import { usePersistentJsonState } from '#shared/hooks'

export type MoveNoteGroup = (id: string, anchorId: string, after: boolean) => void

export function useNoteGroupOrder(catalog: NoteGroup[]) {
  const [order, setOrder] = usePersistentJsonState<string[]>('termous.notes.group-order.v1', [], value => (
    Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string'))] : []
  ))
  const groups = useMemo(() => applyOrder(catalog, order), [catalog, order])

  const moveGroup: MoveNoteGroup = (id, anchorId, after) => {
    if (id === anchorId) return
    setOrder(previous => {
      const current = applyOrder(catalog, previous).map(group => group.id)
      if (!current.includes(id) || !current.includes(anchorId)) return previous
      const next = current.filter(groupId => groupId !== id)
      next.splice(next.indexOf(anchorId) + Number(after), 0, id)
      return next.every((groupId, index) => groupId === current[index]) ? previous : next
    })
  }

  return { groups, moveGroup }
}

function applyOrder(catalog: NoteGroup[], order: string[]) {
  if (!order.length) return catalog
  const remaining = new Map(catalog.map(group => [group.id, group]))
  const ordered: NoteGroup[] = []
  for (const id of order) {
    const group = remaining.get(id)
    if (group) {
      ordered.push(group)
      remaining.delete(id)
    }
  }
  // 同步或新建的分组先排在已手动排序的分组后面。
  return [...ordered, ...remaining.values()]
}
