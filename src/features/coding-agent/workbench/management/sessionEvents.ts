import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { decodeCodingAgentEvent, type CodingAgentEvent, type CodingAgentScope, type CodingAgentSnapshot } from '#common/coding-agent'
import { asRecord } from '#common/coding-workbench'
import type { ManagementCall } from './transport'

export function watchManagedSession(call: ManagementCall, scope: CodingAgentScope, sessionId: string, snapshot: (signal: AbortSignal) => Promise<CodingAgentSnapshot>,
  emit: (event: CodingAgentEvent) => void, baseline: (events: CodingAgentEvent[]) => void, onError: (error: Error) => void) {
  const controller = new AbortController()
  let cursor = '', timer: ReturnType<typeof setTimeout>
  const poll = async () => {
    let delay = 50
    try {
      const value = asRecord(await call(Action.WATCH, { grantId: '', generation: scope.generation, sessionId, cursor, management: { sourceId: scope.source_id } }, controller.signal))
      if (!Array.isArray(value.events) || typeof value.cursor !== 'string' || !value.cursor || typeof value.resync !== 'boolean') throw new Error('coding_watch_invalid')
      if (controller.signal.aborted) return
      const events = value.events.map(decodeCodingAgentEvent)
      if (events.some(e => e.generation !== scope.generation || e.source_id !== scope.source_id || e.session_id && e.session_id !== sessionId)) throw new Error('coding_watch_invalid')
      const deleted = events.find(e => e.type === 'invalidate' && e.reason === 'deleted' && e.session_id === sessionId)
      if (deleted) {
        emit(deleted)
        return
      }
      if (!cursor || value.resync || events.some(e => e.type === 'invalidate')) {
        // 历史不一定已持久化当前流式正文。将完整活动项叠加到下一次最新页读取。
        baseline(events)
        const current = await snapshot(controller.signal)
        if (!controller.signal.aborted) emit({ ...current.connection, type: 'snapshot', sequence: current.sequence, snapshot: current })
      } else if (!controller.signal.aborted) events.forEach(emit)
      cursor = value.cursor
    } catch (cause) {
      if (controller.signal.aborted) return
      if (cause instanceof Error && cause.message === 'coding_access_denied') {
        emit({ ...scope, type: 'access-revoked', session_id: sessionId, sequence: 0 })
        return
      }
      onError(cause instanceof Error ? cause : new Error(String(cause)))
      cursor = ''
      delay = 4000
    }
    if (!controller.signal.aborted) timer = setTimeout(() => void poll(), delay)
  }
  void poll()
  return () => { controller.abort(); clearTimeout(timer) }
}
