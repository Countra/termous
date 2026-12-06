import { codingAgentSourceKey, type CodingAgentEvent, type CodingAgentScope, type CodingAgentSubagent } from '#common/coding-agent'
import { applyHistoryEvent, TranscriptCache, transcriptKey } from '#entities/coding-agent'

interface Observed { value: CodingAgentSubagent; sequence: number }
type EventListener = (event: CodingAgentEvent) => void

export class SubagentEvents {
  private readonly listeners = new Set<() => void>()
  private readonly detailListeners = new Map<string, Set<EventListener>>()
  private current = { records: new Map<string, Observed>(), refresh: 0 }
  sequence = 0
  constructor(readonly histories = new TranscriptCache()) {}

  snapshot = () => this.current

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  watch(id: string, listener: EventListener) {
    const listeners = this.detailListeners.get(id) ?? new Set<EventListener>()
    listeners.add(listener)
    this.detailListeners.set(id, listeners)
    return () => {
      listeners.delete(listener)
      if (!listeners.size) this.detailListeners.delete(id)
    }
  }

  revoke(event: CodingAgentEvent) {
    if (!event.session_id) return
    const key = transcriptKey(event, event.session_id)
    const affected = [...this.detailListeners].filter(([id]) => id === event.session_id || this.histories.ownedBy(transcriptKey(event, id), key))
    this.histories.delete(key)
    for (const [, listeners] of affected) for (const listener of listeners) listener(event)
  }

  removeSession(event: CodingAgentEvent) {
    this.sequence = Math.max(this.sequence, event.sequence)
    const records = new Map(this.current.records)
    if (event.session_id) records.delete(event.session_id)
    this.current = { ...this.current, records, refresh: this.current.refresh + 1 }
    this.revoke({ ...event, type: 'access-revoked' })
    this.notify()
  }

  resync(scope: CodingAgentScope, previous: CodingAgentScope, sequence: number) {
    this.sequence = sequence
    const same = codingAgentSourceKey(scope) === codingAgentSourceKey(previous) && scope.generation === previous.generation
    this.current = { records: same ? this.current.records : new Map(), refresh: this.current.refresh + 1 }
    this.notify()
  }

  receive(event: CodingAgentEvent) {
    this.sequence = event.sequence
    if (event.subagent_updates?.length) {
      const records = new Map(this.current.records)
      for (const value of event.subagent_updates) {
        records.delete(value.id)
        records.set(value.id, { value, sequence: event.sequence })
      }
      while (records.size > 512) records.delete(records.keys().next().value!)
      this.current = { ...this.current, records }
      this.notify()
    }
    if (event.child && event.session_id) {
      const key = transcriptKey(event, event.session_id), previous = this.histories.get(key)
      if (previous) {
        const next = event.type === 'invalidate' ? { ...previous, dirty: true } : applyHistoryEvent(previous, event)
        if (next !== previous) this.histories.set(key, next)
      }
      for (const listener of this.detailListeners.get(event.session_id) ?? []) listener(event)
    }
  }

  private notify() {
    for (const listener of this.listeners) listener()
  }
}
