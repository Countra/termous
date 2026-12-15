import type { CodingAgentExecutionSettings, CodingAgentSession } from '#common/coding-agent'

const fieldsToMerge = ['model', 'effort', 'previous_effort', 'settings_digest', 'mode', 'sandbox', 'approval', 'access'] as const

// 旧版摘要可能只在会话顶层提供模型，事件和回执都需要记录这一变化的水位。
export function sessionExecutionSettings(session: CodingAgentSession) {
  const settings = session.execution_settings
  return session.model && !settings?.model ? { ...settings, model: session.model } : settings
}

// 旧主机的局部事件可能只携带模型，不能将旧模型的强度和恢复提示拼到新模型。
function settingsPatch(previous: CodingAgentExecutionSettings | undefined, settings: CodingAgentExecutionSettings) {
  const changedModel = previous?.model && settings.model && previous.model !== settings.model
  if (!changedModel && (settings.effort === undefined || settings.effort === previous?.effort)) return settings
  return {
    ...(changedModel && { effort: '' }),
    ...(previous?.previous_effort !== undefined && { previous_effort: '' }),
    ...(previous?.settings_digest !== undefined && { settings_digest: '' }),
    ...settings,
  }
}

// 只保存有界的设置增量，避免尚未加载的会话或迟到 HTTP 回执丢失原生更新。
export class CodingAgentSettingsUpdates {
  private readonly updates = new Map<string, { values: CodingAgentExecutionSettings; versions: Partial<Record<keyof CodingAgentExecutionSettings, number>> }>()

  clear() { this.updates.clear() }

  remember(id: string, settings: CodingAgentExecutionSettings, sequence: number) {
    const previous = this.updates.get(id)
    const fields = { values: { ...previous?.values }, versions: { ...previous?.versions } }
    const patch = settingsPatch(previous?.values, settings)
    for (const field of fieldsToMerge) {
      const value = patch[field]
      if (value !== undefined && sequence >= (fields.versions[field] ?? 0)) { Object.assign(fields.values, { [field]: value }); fields.versions[field] = sequence }
    }
    this.updates.delete(id)
    this.updates.set(id, fields)
    while (this.updates.size > 256) this.updates.delete(this.updates.keys().next().value!)
  }

  merge(session: CodingAgentSession, started: number): CodingAgentSession {
    const latest = this.updates.get(session.id)
    if (!latest) return session
    const settings: CodingAgentExecutionSettings = {}
    for (const field of fieldsToMerge) {
      if ((latest.versions[field] ?? 0) > started) Object.assign(settings, { [field]: latest.values[field] })
    }
    const base = { model: session.model, ...session.execution_settings }
    return { ...session, model: settings.model ?? session.model, execution_settings: { ...session.execution_settings, ...settingsPatch(base, settings) } }
  }
}

// 部分会话事件保留已知设置；事件的更新水位只记录原始字段。
export function inheritSessionSettings(session: CodingAgentSession, previous?: CodingAgentSession): CodingAgentSession {
  if (!previous?.execution_settings) return session
  const settings = { ...previous.execution_settings, ...settingsPatch(sessionExecutionSettings(previous), sessionExecutionSettings(session) ?? {}) }
  return { ...session, model: settings.model ?? session.model, execution_settings: settings }
}
