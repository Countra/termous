import type { CodingAgentScope } from '#common/coding-agent'
import { transcriptKey } from '#entities/coding-agent'

function turnKey(scope: CodingAgentScope, sessionId: string, turnId: string) {
  return JSON.stringify([transcriptKey(scope, sessionId), turnId])
}

export class CodingAgentTurnInterrupts {
  private readonly pending = new Set<string>()
  private readonly listeners = new Set<() => void>()

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  has(scope: CodingAgentScope, sessionId: string, turnId: string) {
    return this.pending.has(turnKey(scope, sessionId, turnId))
  }

  begin(scope: CodingAgentScope, sessionId: string, turnId: string) {
    const key = turnKey(scope, sessionId, turnId)
    if (this.pending.has(key)) return
    this.pending.add(key)
    this.listeners.forEach(listener => listener())
    return () => {
      if (this.pending.delete(key)) this.listeners.forEach(listener => listener())
    }
  }
}
