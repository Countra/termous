import { useCallback, useEffect, useEffectEvent, useRef } from 'react'
import type { NoteGateway, NoteSummary } from '#entities/note'
import { usePersistentJsonState } from '#shared/hooks'
import { isNoteUnavailable } from './useNoteLibrary'

export type RecentNote = Pick<NoteSummary, 'id' | 'title' | 'group_id'> & {openedAt: number}

const recentLimit = 5
const storageKey = 'termous.notes.recent.v1'

function parseRecentNotes(value: unknown): RecentNote[] {
  if (!Array.isArray(value)) return []
  const valid: RecentNote[] = []
  for (const record of value) {
    if (!record || typeof record !== 'object') continue
    const {id, title, group_id, openedAt} = record as Partial<RecentNote>
    if (typeof id !== 'string' || !id || typeof title !== 'string' || typeof group_id !== 'string' ||
        typeof openedAt !== 'number' || openedAt <= 0 || !Number.isFinite(new Date(openedAt).getTime()) ||
        valid.some(item => item.id === id)) continue
    valid.push({id, title, group_id, openedAt})
    if (valid.length === recentLimit) break
  }
  return valid
}

export function useRecentNotes({api, id, note, unavailable, catalogEpoch, home}: {
  api: NoteGateway; id: string; note?: NoteSummary; unavailable?: boolean; catalogEpoch: number; home: boolean
}) {
  const [items, setItems] = usePersistentJsonState<RecentNote[]>(storageKey, [], parseRecentNotes)
  const openedId = useRef('')
  const checkedCatalog = useRef<{api: NoteGateway; epoch: number}>(undefined)
  const snapshot = useEffectEvent(() => items)
  const remove = useCallback((id: string) => {
    setItems(current => current.some(item => item.id === id) ? current.filter(item => item.id !== id) : current)
  }, [setItems])

  useEffect(() => {
    if (openedId.current !== id) openedId.current = ''
    if (unavailable) {
      openedId.current = ''
      remove(id)
    } else if (note?.id === id) {
      const {title, group_id} = note
      if (openedId.current !== id) {
        openedId.current = id
        const openedAt = Date.now()
        setItems(current => [{id, title, group_id, openedAt}, ...current.filter(item => item.id !== id)].slice(0, recentLimit))
      } else {
        setItems(current => {
          const previous = current.find(item => item.id === id)
          return previous && (previous.title !== title || previous.group_id !== group_id)
            ? current.map(item => item === previous ? {...item, title, group_id} : item) : current
        })
      }
    }
  }, [id, note, unavailable, remove, setItems])

  useEffect(() => {
    if (!home || (checkedCatalog.current?.api === api && checkedCatalog.current.epoch === catalogEpoch)) return
    const candidates = snapshot()
    if (!candidates.length) {
      checkedCatalog.current = {api, epoch: catalogEpoch}
      return
    }
    const abort = new AbortController()
    // 恢复缓存或目录变化时核对条目，临时读取失败保留已有记录。
    void Promise.all(candidates.map(async item => {
      try {
        const {title, group_id} = await api.get(item.id, abort.signal)
        const update = title === item.title && group_id === item.group_id ? item : {...item, title, group_id}
        return {item, update}
      } catch (reason) {
        return {item, update: isNoteUnavailable(reason) ? null : undefined}
      }
    })).then(changes => {
      if (abort.signal.aborted) return
      // 仅回写此次读取的条目，以免覆盖新打开的时间和顺序。
      const updates = new Map(changes.map(change => [change.item, change.update]))
      setItems(current => {
        const next = current.flatMap(item => {
          const update = updates.get(item)
          return update === null ? [] : [update ?? item]
        })
        return next.length === current.length && next.every((item, index) => item === current[index]) ? current : next
      })
      if (changes.every(change => change.update !== undefined)) checkedCatalog.current = {api, epoch: catalogEpoch}
    })
    return () => abort.abort()
  }, [api, catalogEpoch, home, setItems])

  return {items, remove}
}
