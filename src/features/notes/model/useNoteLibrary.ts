import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Note, NoteFilter, NoteGateway, NoteGroup, NoteSummary } from '#entities/note'
import { TermousApiError } from '#shared/api'

export function isNoteUnavailable(reason: unknown) {
  return reason instanceof TermousApiError && [403, 404, 410].includes(reason.status)
}

interface NoteListPage {
  scope: {api: NoteGateway; filter: NoteFilter}
  sort?: NoteFilter['sort']
  items: NoteSummary[]
  next?: number
}

export function useNoteList(api: NoteGateway, filter: NoteFilter, epoch: number, sort?: NoteFilter['sort']) {
  const scope = useMemo(() => ({api, filter}), [api, filter])
  const [result, setResult] = useState<NoteListPage & {loading: boolean; error: string}>()
  const request = useRef<AbortController | null>(null)
  const cache = useRef<NoteListPage | null>(null)

  const load = useCallback(async (offset?: number) => {
    request.current?.abort()
    const abort = new AbortController()
    request.current = abort
    const previous = cache.current?.scope === scope ? cache.current : undefined
    const visible = {scope, sort, items: previous?.items ?? [], next: previous?.sort === sort ? previous?.next : undefined}
    setResult({...visible, loading: true, error: ''})
    const base = {...scope.filter, ...(sort && {sort})}
    try {
      // 同一视图刷新时重读已展开的范围，排序和移组后仍可继续浏览原位置。
      const keep = offset === undefined ? visible.items.length : 0
      const limit = keep > 50 ? Math.min(200, keep) : undefined
      const page = await scope.api.list({...base, offset, ...(limit && {limit})}, abort.signal)
      const items = [...(page.items ?? [])]
      let next = page.next_offset
      let lastOffset = offset ?? 0
      while (!abort.signal.aborted && items.length < keep && next !== undefined && next > lastOffset) {
        lastOffset = next
        const more = await scope.api.list({...base, offset: next}, abort.signal)
        items.push(...(more.items ?? []))
        next = more.next_offset
      }
      if (abort.signal.aborted) return
      const merged = offset === undefined ? items : [...visible.items, ...items]
      const snapshot = {scope, sort, items: [...new Map(merged.map(item => [item.id, item])).values()], next}
      cache.current = snapshot
      setResult({...snapshot, loading: false, error: ''})
    } catch (reason) {
      if (!abort.signal.aborted) setResult({...visible, loading: false, error: String(reason)})
    }
  }, [scope, sort])

  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load, epoch])
  if (result?.scope !== scope) return {items: [], loading: true, error: '', next: undefined, load}
  const {items, error, loading, next} = result
  if (result.sort !== sort) return {items, loading: true, error: '', next: undefined, load}
  return {items, loading, error, next, load}
}

export function useNoteDetail(api: NoteGateway, id: string, epoch: number) {
  const scope = useMemo(() => ({api, id}), [api, id])
  const [result, setResult] = useState<{scope: typeof scope; note?: Note; error?: string; unavailable?: boolean}>()
  const sequence = useRef(0)
  const read = useCallback(async (signal: AbortSignal) => {
    const current = ++sequence.current
    try {
      const note = await scope.api.get(scope.id, signal)
      if (signal.aborted || current !== sequence.current) return
      setResult({scope, note})
      return note
    } catch (reason) {
      if (signal.aborted || current !== sequence.current) return
      const unavailable = isNoteUnavailable(reason)
      const requiresAuthentication = reason instanceof TermousApiError && reason.status === 401
      setResult(previous => ({
        scope, unavailable,
        // 接口重新鉴权时清理可见正文，保留最近打开记录以便再次核验。
        note: !unavailable && !requiresAuthentication && previous?.scope === scope ? previous.note : undefined,
        error: String(reason),
      }))
      throw reason
    }
  }, [scope])
  useEffect(() => {
    if (!id) return
    const abort = new AbortController()
    // 后台刷新与填入前核验共用结果；错误已进入详情，核验调用方另外收到失败。
    void read(abort.signal).catch(() => undefined)
    return () => abort.abort()
  }, [id, read, epoch])
  if (result?.scope !== scope) return
  return {
    ...result,
    acceptSaved: (note: Note) => {
      if (note.id !== scope.id) return
      sequence.current++
      setResult({scope, note})
    },
    verify: async (signal: AbortSignal) => {
      const current = await read(signal)
      return !!current && current.revision === result.note?.revision && current.body === result.note.body
    },
  }
}

export function useNoteGroups(api: NoteGateway, epoch: number) {
  const [groups, setGroups] = useState<NoteGroup[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    const abort = new AbortController()
    void api.groups(abort.signal).then(items => {
      if (!abort.signal.aborted) { setGroups(items ?? []); setError('') }
    }).catch(reason => { if (!abort.signal.aborted) setError(String(reason)) })
    return () => abort.abort()
  }, [api, epoch])
  return { groups, error }
}
