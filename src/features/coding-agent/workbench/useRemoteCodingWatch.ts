import { useCallback, useEffect, useRef, useState } from 'react'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { asRecord } from '#common/coding-workbench'
import { decodeCodingAgentEvent } from '#common/coding-agent'
import type { RemoteClient } from '#entities/remote-control'

type Binding = { grantId: string; generation: string; sessionId: string }

export function useRemoteCodingWatch(client: RemoteClient, binding: Binding, refresh: () => void) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt(n => n + 1), [])
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    const controller = new AbortController()
    let cursor = '', timer: ReturnType<typeof setTimeout>
    setReady(false)
    setError('')
    async function poll() {
      try {
        const value = asRecord(await client.coding({ ...binding, action: Action.WATCH, cursor }, controller.signal))
        if (controller.signal.aborted) return
        if (typeof value.cursor !== 'string' || !value.cursor || !Array.isArray(value.events) || typeof value.resync !== 'boolean') throw new Error('coding_watch_invalid')
        const events = value.events.map(decodeCodingAgentEvent)
        if (events.some(event => event.session_id && event.session_id !== binding.sessionId || event.generation !== binding.generation)) throw new Error('coding_watch_invalid')
        if (!cursor) setReady(true)
        else if (events.length || value.resync) refreshRef.current()
        cursor = value.cursor
        // 历史页没有与事件流共享的水位。批量补读原生页可避免重复拼接流式文本。
        timer = setTimeout(() => void poll(), events.length ? 500 : 20)
      } catch (cause) {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : String(cause))
        setReady(false)
        timer = setTimeout(retry, 4000)
      }
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [client, binding, attempt, retry])
  return { ready, error, retry }
}
