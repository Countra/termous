import { useEffect, useRef, useState } from 'react'
import type { CodingAgentQueuePage, CodingAgentScope } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { TermousApiError } from '#shared/api'

function appendPage(current: CodingAgentQueuePage, next: CodingAgentQueuePage): CodingAgentQueuePage {
  const items = new Map(current.items.map(item => [item.id, item]))
  for (const item of next.items) items.set(item.id, item)
  return { ...next, items: [...items.values()] }
}

export function useCodingAgentQueue(api: CodingAgentGateway, { source_id, generation }: CodingAgentScope, sessionId: string, enabled: boolean, version: number) {
  const [page, setPage] = useState<CodingAgentQueuePage>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const request = useRef<AbortController | undefined>(undefined)
  const pagesRead = useRef(1)
  const retry = () => setRefresh(value => value + 1)

  useEffect(() => {
    if (!enabled) { setLoading(false); return }
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    async function read() {
      const scope = { source_id, generation }
      let result = await api.queue(scope, sessionId, undefined, controller.signal)
      // 按最新游标重读已展开的范围，编辑后仍能看到原来位于后续页的消息。
      let count = 1
      while (!controller.signal.aborted && result.next_cursor && count < pagesRead.current) {
        const cursor = result.next_cursor
        result = appendPage(result, await api.queue(scope, sessionId, cursor, controller.signal))
        count++
        if (result.next_cursor === cursor) break
      }
      if (controller.signal.aborted) return
      pagesRead.current = count
      setPage(result)
    }
    void read().catch((cause: unknown) => {
      if (controller.signal.aborted) return
      if (cause instanceof TermousApiError && cause.code === 'CODING_AGENT_QUEUE_UNSUPPORTED') {
        setPage(undefined)
        return
      }
      setError(cause instanceof Error ? cause.message : String(cause))
    }).finally(() => {
      if (request.current === controller) { request.current = undefined; setLoading(false) }
    })
    return () => {
      // 原生队列变动后游标可能失效，刷新时同时取消旧的翻页读取。
      request.current?.abort()
      request.current = undefined
    }
  }, [api, enabled, source_id, generation, sessionId, version, refresh])

  async function more() {
    const cursor = page?.next_cursor
    if (!enabled || !cursor || request.current) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    try {
      const next = await api.queue({ source_id, generation }, sessionId, cursor, controller.signal)
      if (controller.signal.aborted) return
      pagesRead.current++
      setPage(current => current?.next_cursor === cursor ? appendPage(current, next) : current)
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      if (request.current === controller) { request.current = undefined; setLoading(false) }
    }
  }

  return { page, error, loading, retry, more, available: enabled && !!page && !error }
}
