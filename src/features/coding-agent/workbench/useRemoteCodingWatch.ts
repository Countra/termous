import { useCallback, useEffect, useRef, useState } from 'react'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { asRecord } from '#common/coding-workbench'
import { decodeCodingAgentEvent } from '#common/coding-agent'
import { isTransientRemoteReadError, type RemoteClient } from '#entities/remote-control'

type Binding = { grantId: string; generation: string; sessionId: string }

export function useRemoteCodingWatch(client: RemoteClient, binding: Binding, refresh: () => void) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const retryRef = useRef<() => void>(() => {})
  const retry = useCallback(() => retryRef.current(), [])
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    const controller = new AbortController()
    let cursor = '', timer: ReturnType<typeof setTimeout>, polling = false, recovering = false
    setReady(false)
    setError('')
    async function poll() {
      if (controller.signal.aborted || polling) return
      polling = true
      try {
        const value = asRecord(await client.coding({ ...binding, action: Action.WATCH, cursor }, controller.signal))
        if (controller.signal.aborted) return
        if (typeof value.cursor !== 'string' || !value.cursor || !Array.isArray(value.events) || typeof value.resync !== 'boolean') throw new Error('coding_watch_invalid')
        const events = value.events.map(decodeCodingAgentEvent)
        if (events.some(event => event.session_id && event.session_id !== binding.sessionId || event.generation !== binding.generation)) throw new Error('coding_watch_invalid')
        setError('')
        if (!cursor) setReady(true)
        else if (recovering || events.length || value.resync) refreshRef.current()
        recovering = false
        cursor = value.cursor
        // 历史页没有与事件流共享的水位。批量补读原生页可避免重复拼接流式文本。
        timer = setTimeout(() => void poll(), events.length ? 500 : 20)
      } catch (cause) {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : String(cause))
        if (!isTransientRemoteReadError(cause)) {
          cursor = ''
          setReady(false)
        }
        recovering = true
        timer = setTimeout(() => void poll(), 4000)
      } finally { polling = false }
    }
    retryRef.current = () => { clearTimeout(timer); void poll() }
    void poll()
    return () => { controller.abort(); clearTimeout(timer); retryRef.current = () => {} }
  }, [client, binding])
  return { ready, error, retry }
}
