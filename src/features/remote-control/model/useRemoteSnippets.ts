import { useCallback, useEffect, useRef, useState } from 'react'
import type { RemoteClient } from '#entities/remote-control'
import { initialSnippetFilters, listRemoteSnippetGroups, listRemoteSnippets, readRemoteSnippet, ungroupedSnippets,
  type RemoteSnippet, type RemoteSnippetGroup, type RemoteSnippetSummary, type SnippetFilters } from './remoteSnippets'

interface Page {
  key: string
  items: RemoteSnippetSummary[]
  nextOffset: number
}

interface Detail {
  id: string
  value?: RemoteSnippet
  error?: unknown
}

export function useRemoteSnippets(client: RemoteClient) {
  const [filters, setFilters] = useState<SnippetFilters>(initialSnippetFilters)
  const [search, setSearch] = useState('')
  const [offset, setOffset] = useState(0)
  const [selected, select] = useState('')
  const [page, setPage] = useState<Page>()
  const [detail, setDetail] = useState<Detail>()
  const [groups, setGroups] = useState<RemoteSnippetGroup[]>()
  const [pageError, setPageError] = useState<unknown>()
  const [groupsError, setGroupsError] = useState<unknown>()
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const epoch = useRef(0)
  const pageKey = JSON.stringify(filters)

  const refresh = useCallback(() => {
    epoch.current++
    setOffset(0)
    setRevision(previous => previous + 1)
  }, [])

  useEffect(() => client.onEvent(event => {
    if (event.type !== 'snippets_changed') return
    if (event.value.case !== 'snippetChange' || event.value.value.accessChanged) {
      setPage(undefined)
      setDetail(undefined)
      setGroups(undefined)
      select('')
    }
    refresh()
  }), [client, refresh])

  useEffect(() => {
    const timer = setTimeout(() => {
      setOffset(0)
      const query = search.trim()
      setFilters(previous => previous.search === query ? previous : { ...previous, search: query })
    }, 180)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    const abort = new AbortController()
    const captured = epoch.current
    const current = () => !abort.signal.aborted && captured === epoch.current
    setLoading(true)
    setPageError(undefined)
    void listRemoteSnippets(client, filters, offset).then(result => {
      if (!current()) return
      setPage(previous => {
        const before = offset && previous?.key === pageKey ? previous.items : []
        const items = new Map(before.map(item => [item.id, item]))
        for (const item of result.items) items.set(item.id, item)
        return { key: pageKey, items: [...items.values()], nextOffset: result.nextOffset }
      })
    }).catch(error => { if (current()) setPageError(error) })
      .finally(() => { if (current()) setLoading(false) })
    return () => abort.abort()
  }, [client, filters, offset, pageKey, revision])

  useEffect(() => {
    const abort = new AbortController()
    const captured = epoch.current
    setGroupsError(undefined)
    void listRemoteSnippetGroups(client, abort.signal).then(value => {
      if (!abort.signal.aborted && captured === epoch.current) setGroups(value)
    }).catch(error => { if (!abort.signal.aborted && captured === epoch.current) setGroupsError(error) })
    return () => abort.abort()
  }, [client, revision])

  useEffect(() => {
    const { groupId } = filters
    if (!groups || groupsError || !groupId || groupId === ungroupedSnippets || groups.some(group => group.id === groupId)) return
    setOffset(0)
    setFilters(previous => previous.groupId === groupId ? { ...previous, groupId: '' } : previous)
  }, [filters, groups, groupsError])

  useEffect(() => {
    if (!selected) return
    const abort = new AbortController()
    const captured = epoch.current
    const current = () => !abort.signal.aborted && captured === epoch.current
    void readRemoteSnippet(client, selected).then(value => {
      if (current()) setDetail({ id: selected, value })
    }).catch(error => { if (current()) setDetail({ id: selected, error }) })
    return () => abort.abort()
  }, [client, revision, selected])

  const dataset = page?.key === pageKey ? page : undefined
  function changeFilter(update: Partial<SnippetFilters>) {
    setOffset(0)
    setFilters(previous => ({ ...previous, ...update }))
  }

  function loadMore() {
    if (loading || !dataset?.nextOffset) return
    if (dataset.nextOffset === offset) setRevision(previous => previous + 1)
    else setOffset(dataset.nextOffset)
  }

  return { filters, changeFilter, search, setSearch, selected, select, page: dataset, groups, loading, pageError, groupsError,
    detail: detail?.id === selected ? detail : undefined, refresh, loadMore }
}
