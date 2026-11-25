import { useCallback, useEffect, useRef, useState } from 'react'
import type { RemoteClient } from '#entities/remote-control'
import { listNoteTags } from './remoteNotes'

interface TagPage {
  key: string
  items: string[]
  nextOffset: number
  loading: boolean
  error?: unknown
}

export function useRemoteNoteTagOptions(client: RemoteClient, open: boolean, groupId: string, search: string, revision: number) {
  const [page, setPage] = useState<TagPage>()
  const pending = useRef<AbortController | undefined>(undefined)
  const query = search.trim()
  const key = JSON.stringify([groupId, query, revision])
  const current = page?.key === key ? page : undefined

  const load = useCallback((offset: number) => {
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    setPage(previous => ({ key, items: offset && previous?.key === key ? previous.items : [], nextOffset: offset, loading: true }))
    void listNoteTags(client, offset, groupId, query, request.signal).then(result => {
      if (request.signal.aborted) return
      setPage(previous => ({
        key,
        items: offset && previous?.key === key ? [...new Set([...previous.items, ...result.items])] : result.items,
        nextOffset: result.nextOffset,
        loading: false,
      }))
    }).catch(error => {
      if (request.signal.aborted) return
      setPage(previous => ({ key, items: previous?.key === key ? previous.items : [], nextOffset: offset, loading: false, error }))
    }).finally(() => {
      if (pending.current === request) pending.current = undefined
    })
  }, [client, groupId, key, query])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => load(0), query ? 200 : 0)
    return () => {
      window.clearTimeout(timer)
      pending.current?.abort()
      pending.current = undefined
    }
  }, [load, open, query])

  return {
    items: current?.items ?? [],
    loading: open && (!current || current.loading),
    error: current?.error,
    retry: () => {
      if (open && current?.error && !pending.current) load(current.nextOffset)
    },
    more: () => {
      if (open && current?.nextOffset && !pending.current && !current.error) load(current.nextOffset)
    },
  }
}
