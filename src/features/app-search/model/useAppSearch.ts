import { useCallback, useEffect, useRef, useState } from 'react'
import type { SearchGateway, SearchPage } from '#common/contracts'

type SearchResults = { key: string; firstCursor?: string; page: SearchPage }
const delay = 160

export function useAppSearch(api: SearchGateway, open: boolean, query: string, epoch: number) {
  const text = query.trim()
  const [result, setResult] = useState<SearchResults>()
  const [failedKey, setFailedKey] = useState<string>()
  const [loadingMore, setLoadingMore] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const paging = useRef<AbortController | null>(null)
  const key = JSON.stringify([text, epoch, attempt])
  const page = result?.key === key ? result.page : undefined
  const cursor = page?.next_cursor
  const failed = failedKey === key

  useEffect(() => {
    if (!open || !text) return
    const abort = new AbortController()
    let timer = 0
    let retryDelay = 250
    const load = async () => {
      try {
        const next = await api.search({q: text}, abort.signal)
        if (abort.signal.aborted) return
        setResult(current => {
          // 首屏游标相同时，已加载的后续结果仍属于同一索引版本。
          if (next.next_cursor && current?.key === key && current.firstCursor === next.next_cursor &&
              current.page.next_cursor !== current.firstCursor) return current
          return {key, firstCursor: next.next_cursor, page: next}
        })
        setFailedKey(undefined)
        if (next.state === 'indexing') {
          timer = window.setTimeout(() => void load(), retryDelay)
          retryDelay = Math.min(retryDelay * 2, 1000)
        }
      } catch {
        if (!abort.signal.aborted) setFailedKey(key)
      }
    }
    timer = window.setTimeout(() => void load(), delay)
    return () => {
      abort.abort()
      paging.current?.abort()
      paging.current = null
      window.clearTimeout(timer)
    }
  }, [api, open, text, key])

  const retry = useCallback(() => {
    setFailedKey(undefined)
    setAttempt(value => value + 1)
  }, [])

  const more = useCallback(async () => {
    if (!open || !cursor || paging.current) return
    const abort = new AbortController()
    paging.current = abort
    setFailedKey(undefined)
    setLoadingMore(true)
    try {
      const next = await api.search({q: text, cursor}, abort.signal)
      if (abort.signal.aborted) return
      if (next.state !== 'ready') {
        retry()
        return
      }
      setResult(current => {
        if (!current || current.key !== key || current.page.next_cursor !== cursor) return current
        const base = current.page.items
        const extra = next.items
        const tail = base[base.length - 1]
        const head = extra[0]
        const continues = tail && head && tail.target.type === head.target.type && tail.target.id === head.target.id
        const items = continues
          ? [...base.slice(0, -1), {...head, matches: [...tail.matches, ...head.matches]}, ...extra.slice(1)]
          : [...base, ...extra]
        return {...current, page: {...next, items}}
      })
    } catch {
      if (!abort.signal.aborted) setFailedKey(key)
    } finally {
      if (paging.current === abort) paging.current = null
      if (!abort.signal.aborted) setLoadingMore(false)
    }
  }, [api, cursor, key, open, retry, text])

  return { page, failed, loadingMore: loadingMore && paging.current !== null, more, retry }
}
