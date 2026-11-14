import { useCallback, useEffect, useRef, useState } from 'react'
import type { AgentNavigationEntry, AgentNavigationOptions, AgentNavigationPage } from '#entities/agent'

export const agentNavigationLimit = 600
type Load = (options?: Omit<AgentNavigationOptions, 'signal'>) => Promise<AgentNavigationPage>

export function mergeNavigationEntries(current: AgentNavigationEntry[], incoming: AgentNavigationEntry[], older: boolean) {
  const entries = [...new Map([...current, ...incoming].map(entry => [entry.id, entry])).values()].sort((a, b) => a.sequence - b.sequence)
  return older ? entries.slice(0, agentNavigationLimit) : entries.slice(-agentNavigationLimit)
}

export function useAgentNavigationIndex(load: Load | undefined, version: string | undefined) {
  const [page, setPage] = useState<AgentNavigationPage>()
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef(0)
  const busy = useRef(false)
  const pendingAnchor = useRef<string | undefined>(undefined)
  const loader = useRef(load)
  loader.current = load
  const enabled = Boolean(load)
  const retryRequest = useRef<() => Promise<void>>(() => Promise.resolve())
  const current = useRef(page)
  current.current = page

  const read = async (options?: Omit<AgentNavigationOptions, 'signal'>) => {
    if (!loader.current) return
    if (busy.current) {
      // 快速滚动只保留最新定位，避免丢失目标或让跨窗口请求并发堆积。
      if (options?.anchorMessageId) pendingAnchor.current = options.anchorMessageId
      return
    }
    retryRequest.current = () => read(options)
    const id = ++request.current
    busy.current = true; setLoading(true); setFailed(false)
    try {
      const next = await loader.current(options)
      if (id !== request.current || pendingAnchor.current) return
      const previous = current.current
      if (!options?.cursor || !previous) setPage(next)
      else {
        const older = options.direction === 'before'
        const items = mergeNavigationEntries(previous.items, next.items, older)
        // 淘汰的一端仍可通过其首尾消息重新分页，不把历史截断伪装为到达边界。
        setPage({ items,
          before_cursor: older ? next.before_cursor : items[0]?.id === previous.items[0]?.id ? previous.before_cursor : undefined,
          after_cursor: older ? items[items.length - 1]?.id === previous.items[previous.items.length - 1]?.id ? previous.after_cursor : undefined : next.after_cursor ?? previous.after_cursor,
          has_older: older ? next.has_older : previous.has_older || items[0]?.id !== previous.items[0]?.id,
          has_newer: older ? previous.has_newer || items[items.length - 1]?.id !== previous.items[previous.items.length - 1]?.id : next.has_newer,
        })
      }
    } catch { if (id === request.current) setFailed(true) }
    finally { finish(id) }
  }
  const readRef = useRef(read); readRef.current = read
  const finish = (id: number) => {
    if (id !== request.current) return
    busy.current = false
    const anchorMessageId = pendingAnchor.current
    pendingAnchor.current = undefined
    if (anchorMessageId) void readRef.current({ anchorMessageId, limit: 100 })
    else setLoading(false)
  }
  const invalidate = useCallback(() => { request.current++; busy.current = false; pendingAnchor.current = undefined }, [])
  useEffect(() => {
    invalidate()
    setPage(undefined); setLoading(false); setFailed(false)
    if (enabled) void readRef.current()
    return invalidate
  }, [enabled, invalidate])
  const previousVersion = useRef(version)
  useEffect(() => {
    if (previousVersion.current === version) return
    if (!current.current || busy.current) return
    previousVersion.current = version
    // 运行终态只使预览失效；尾部增量追加提问，不强迫正在翻阅历史的用户返回末尾。
    const latest = current.current
    if (latest && !latest.has_newer) void readRef.current(latest.after_cursor ? { cursor: latest.after_cursor, direction: 'after', limit: 100 } : undefined)
  }, [version, loading])
  const more = (direction: 'before' | 'after') => {
    const entry = direction === 'before' ? page?.items[0] : page?.items[page.items.length - 1]
    if (!entry) return read()
    // 游标由服务端返回；缓存淘汰后通过锚点重建边界，避免客户端拼装私有游标。
    const cursor = direction === 'before' ? page?.before_cursor : page?.after_cursor
    return cursor ? read({ cursor, direction, limit: 100 }) : readBoundary(entry, direction)
  }
  const readBoundary = async (entry: AgentNavigationEntry, direction: 'before' | 'after') => {
    if (!loader.current || busy.current) return
    retryRequest.current = () => readBoundary(entry, direction)
    const id = ++request.current
    busy.current = true; setLoading(true); setFailed(false)
    try {
      const boundary = await loader.current({ anchorMessageId: entry.id, limit: 1 })
      if (id !== request.current || pendingAnchor.current) return
      const cursor = direction === 'before' ? boundary.before_cursor : boundary.after_cursor
      busy.current = false
      if (cursor) await read({ cursor, direction, limit: 100 })
    } catch { if (id === request.current) setFailed(true) }
    finally { finish(id) }
  }
  return { page, loading, failed, more, retry: () => retryRequest.current(), locate: (id: string) => read({ anchorMessageId: id, limit: 100 }) }
}
