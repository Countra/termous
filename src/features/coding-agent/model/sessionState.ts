import type { CodingAgentSession } from '#common/coding-agent'

type SessionState = Pick<CodingAgentSession, 'status' | 'loaded' | 'turn_id' | 'failure' | 'input_allowed'>

// 历史会话不一定在运行快照中；按字段保存状态水位，错误不能回退状态或轮次。
export class CodingAgentSessionState {
  private readonly updates = new Map<string, { values: Partial<SessionState>; versions: Partial<Record<keyof SessionState, number>> }>()

  clear() { this.updates.clear() }

  remember(id: string, value: Partial<SessionState>, sequence: number) {
    const previous = this.updates.get(id)
    const entry = { values: { ...previous?.values }, versions: { ...previous?.versions } }
    for (const field of ['status', 'loaded', 'turn_id', 'failure', 'input_allowed'] as const) {
      // 显式 undefined 可清除上一轮错误，缺省字段则不覆盖已知状态。
      if (Object.prototype.hasOwnProperty.call(value, field) && sequence >= (entry.versions[field] ?? 0)) {
        Object.assign(entry.values, { [field]: value[field] }); entry.versions[field] = sequence
      }
    }
    this.updates.delete(id); this.updates.set(id, entry)
    while (this.updates.size > 256) this.updates.delete(this.updates.keys().next().value!)
  }

  merge(session: CodingAgentSession, started: number): CodingAgentSession {
    const entry = this.updates.get(session.id)
    if (!entry) return session
    const state: Partial<SessionState> = {}
    for (const field of ['status', 'loaded', 'turn_id', 'failure', 'input_allowed'] as const) {
      if ((entry.versions[field] ?? 0) > started) Object.assign(state, { [field]: entry.values[field] })
    }
    return { ...session, ...state }
  }
}
