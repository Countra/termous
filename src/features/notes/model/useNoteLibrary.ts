import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Note, NoteFilter, NoteGateway, NoteGroup, NoteSummary } from '#entities/note'
import { TermousApiError } from '#shared/api'

export function useNoteList(api: NoteGateway, filter: NoteFilter, epoch: number) {
  const [items, setItems] = useState<NoteSummary[]>([])
  const [next, setNext] = useState<number>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  const shownFilter = useRef<NoteFilter | null>(null)

  const load = useCallback(async (offset?: number) => {
    request.current?.abort()
    const abort = new AbortController()
    request.current = abort
    setLoading(true)
    setError('')
    if (shownFilter.current !== filter) {
      shownFilter.current = filter
      setItems([])
      setNext(undefined)
    }
    try {
      const page = await api.list({ ...filter, offset }, abort.signal)
      if (abort.signal.aborted) return
      setItems(previous => [...new Map([...(offset ? previous : []), ...(page.items ?? [])].map(item => [item.id, item])).values()])
      setNext(page.next_offset)
    } catch (reason) {
      if (!abort.signal.aborted) setError(String(reason))
    } finally {
      if (!abort.signal.aborted) setLoading(false)
    }
  }, [api, filter])

  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load, epoch])
  return { items, loading, error, next, load }
}

export function useNoteDetail(api: NoteGateway, id: string, epoch: number) {
  const scope = useMemo(() => ({api, id}), [api, id])
  const [result, setResult] = useState<{scope: typeof scope; note?: Note; error?: string}>()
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
      const unavailable = reason instanceof TermousApiError && [401, 403, 404, 410].includes(reason.status)
      setResult(previous => ({scope, note: !unavailable && previous?.scope === scope ? previous.note : undefined, error: String(reason)}))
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
  return {...result, verify: async (signal: AbortSignal) => {
    const current = await read(signal)
    return !!current && current.revision === result.note?.revision && current.body === result.note.body
  }}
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
