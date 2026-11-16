import type { CodingAgentExecutionSettings, CodingAgentSession } from '#common/coding-agent'

// 只保存有界的设置增量，避免尚未加载的会话或迟到 HTTP 回执丢失原生更新。
export class CodingAgentSettingsUpdates {
  private readonly updates = new Map<string, Partial<Record<keyof CodingAgentExecutionSettings, { sequence: number; value: string }>>>()

  clear() { this.updates.clear() }

  remember(id: string, settings: CodingAgentExecutionSettings, sequence: number) {
    const fields = { ...this.updates.get(id) }
    for (const field of ['model', 'effort', 'mode', 'sandbox', 'approval'] as const) {
      const value = settings[field]
      if (value !== undefined && sequence >= (fields[field]?.sequence ?? 0)) fields[field] = { sequence, value }
    }
    this.updates.delete(id)
    this.updates.set(id, fields)
    while (this.updates.size > 256) this.updates.delete(this.updates.keys().next().value!)
  }

  merge(session: CodingAgentSession, started: number): CodingAgentSession {
    const latest = this.updates.get(session.id)
    if (!latest) return session
    const settings: CodingAgentExecutionSettings = {}
    for (const field of ['model', 'effort', 'mode', 'sandbox', 'approval'] as const) {
      const update = latest[field]
      if (update && update.sequence > started) settings[field] = update.value
    }
    return { ...session, model: settings.model ?? session.model, execution_settings: { ...session.execution_settings, ...settings } }
  }
}

// 部分会话事件保留已知设置；事件的更新水位只记录原始字段。
export function inheritSessionSettings(session: CodingAgentSession, previous?: CodingAgentSession): CodingAgentSession {
  if (!previous?.execution_settings) return session
  const settings = { ...previous.execution_settings, ...session.execution_settings }
  if (session.model) settings.model = session.model
  return { ...session, model: settings.model ?? session.model, execution_settings: settings }
}
