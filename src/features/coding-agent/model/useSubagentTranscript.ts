import { useEffect, useMemo, useRef, useState } from 'react'
import type { CodingAgentEvent, CodingAgentScope } from '#common/coding-agent'
import { applyHistoryEvent, continuousHistory, extendHistoryStart, refreshHistory,
  transcriptKey, type CodingAgentGateway } from '#entities/coding-agent'
import type { SubagentEvents } from './subagentEvents'

export function useSubagentTranscript(api: Pick<CodingAgentGateway, 'history'>, scope: CodingAgentScope, id: string, root: string, events: SubagentEvents, refresh: number) {
  const key = transcriptKey(scope, id), parent = transcriptKey(scope, root), cache = events.histories
  const [history, setHistory] = useState(() => cache.get(key))
  const [reading, setReading] = useState<'head' | 'older'>()
  const [failure, setFailure] = useState<'head' | 'older'>()
  const [attempt, setAttempt] = useState(0)
  const request = useRef<AbortController | undefined>(undefined)
  const gapRecoveryAttempted = useRef(false)
  const replay = useRef<{ events: CodingAgentEvent[]; missedThrough: number; missedTurn: boolean } | undefined>(undefined)
  const retryHead = () => setAttempt(value => value + 1)

  useEffect(() => cache.retain(key, parent), [cache, key, parent])
  useEffect(() => events.watch(id, event => {
    if (event.type === 'access-revoked') {
      request.current?.abort(); request.current = undefined
      replay.current = undefined
      setHistory(undefined); setReading(undefined); setFailure(undefined)
      return
    }
    if (event.type === 'invalidate') {
      retryHead()
      return
    }
    const pending = replay.current
    if (pending && (event.item || event.type === 'delta' || event.type === 'turn')) {
      if (pending.events.length >= 256) {
        const missed = pending.events.shift()!
        pending.missedThrough = missed.sequence
        pending.missedTurn ||= missed.type === 'turn'
      }
      pending.events.push(event)
    }
    const updated = cache.get(key)
    if (!updated?.dirty && (event.item || event.type === 'delta')) gapRecoveryAttempted.current = false
    setHistory(updated)
  }), [cache, key, events, id])

  useEffect(() => {
    request.current?.abort()
    request.current = undefined
    setFailure(undefined)
    const before = cache.get(key)
    setHistory(before)
    if (before && !before.dirty) { setReading(undefined); return }
    const controller = new AbortController(), started = events.sequence
    const pending = { events: [] as CodingAgentEvent[], missedThrough: 0, missedTurn: false }
    replay.current = pending
    request.current = controller
    setReading('head')
    void api.history(scope, id, undefined, controller.signal).then(page => {
      if (controller.signal.aborted || !cache.ownedBy(key, parent)) return
      const through = Math.max(page.sequence ?? 0, started)
      const previous = before && continuousHistory(before)
      const head = refreshHistory(previous, page, through, through, previous?.items)
      // 实时正文水位只覆盖消息项；读取期间发生的轮次结束仍须合并到较早取得的轮次摘要。
      const value = pending.events.filter(event => event.sequence > (event.type === 'turn' ? started : through)).reduce(applyHistoryEvent, head)
      if (pending.missedTurn || pending.missedThrough > through) value.dirty = true
      cache.set(key, value); setHistory(value)
    }).catch(() => {
      if (!controller.signal.aborted) setFailure('head')
    }).finally(() => {
      if (request.current === controller) {
        request.current = undefined; replay.current = undefined; setReading(undefined)
      }
    })
    return () => { controller.abort(); replay.current = undefined }
  }, [api, scope, id, events, key, parent, cache, refresh, attempt])
  useEffect(() => () => { request.current?.abort(); request.current = undefined }, [key])
  const dirty = history?.dirty
  useEffect(() => {
    // 一段缺少起始消息的增量只补读一次；已有分页请求先完成，失败后保留原文供主动重试。
    if (dirty && !reading && !failure && !request.current && !gapRecoveryAttempted.current) {
      gapRecoveryAttempted.current = true
      retryHead()
    }
  }, [dirty, reading, failure])

  async function older() {
    const previous = cache.get(key)
    if (request.current || !previous?.next_cursor) return
    const controller = new AbortController()
    request.current = controller
    setReading('older'); setFailure(undefined)
    try {
      const response = await api.history(scope, id, previous.next_cursor, controller.signal)
      const current = cache.get(key)
      if (current && !controller.signal.aborted && cache.ownedBy(key, parent) && current.next_cursor === previous.next_cursor) {
        const value = extendHistoryStart(current, response)
        cache.set(key, value); setHistory(value)
      }
    } catch {
      if (!controller.signal.aborted) setFailure('older')
    } finally {
      if (request.current === controller) { request.current = undefined; setReading(undefined) }
    }
  }
  const transcript = useMemo(() => history && continuousHistory(history), [history])
  return { history: transcript, reading, failure, older, retryHead }
}
