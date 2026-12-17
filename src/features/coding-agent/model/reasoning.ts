import type { CodingAgentExecutionSettings, CodingAgentModel, CodingAgentOptions } from '#common/coding-agent'
import type { TFunction } from 'i18next'

const legacyEfforts = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'])

export function effortName(t: TFunction, effort?: string) {
  if (!effort) return t('codingAgent.selectEffort')
  if (effort === 'persistent') return 'Persistent'
  return legacyEfforts.has(effort) ? t(`codingAgent.effort_${effort}`, { defaultValue: effort }) : effort
}

// 旧主机透传原生目录，却只允许提交当时 Core 认识的档位。
export function reasoningLevels(model?: CodingAgentModel) {
  const levels = [...new Set(model?.efforts.filter(value => value && value !== 'persistent' &&
    (model.supports_persistent !== undefined || legacyEfforts.has(value))))]
  const fallback = model && levels.includes(model.default_effort) ? model.default_effort : undefined
  return { levels, fallback, persistent: model?.supports_persistent === true }
}

type Choice = Pick<CodingAgentOptions, 'model' | 'effort'>
export interface ReasoningDraft {
  base: Choice & Pick<CodingAgentExecutionSettings, 'settings_digest'>
  previous?: string
}

export function pickReasoning(settings: CodingAgentExecutionSettings, current: Choice, choice: Choice, draft?: ReasoningDraft): ReasoningDraft {
  const previous = current.effort === 'persistent' ? draft?.previous ?? settings.previous_effort : current.effort
  return {
    base: { model: settings.model, effort: settings.effort, settings_digest: settings.settings_digest },
    previous: choice.effort === 'persistent' && (!choice.model || choice.model === current.model) ? previous : undefined,
  }
}

export function reasoningStatus(models: CodingAgentModel[], current: CodingAgentExecutionSettings, desired: Choice, draft?: ReasoningDraft) {
  const model = models.find(item => item.id === desired.model)
  const { levels, persistent } = reasoningLevels(model)
  const valid = !!model && (!desired.effort || (desired.effort === 'persistent' ? persistent : levels.includes(desired.effort)))
  const changed = !!draft && (draft.base.model !== current.model || draft.base.effort !== current.effort ||
    !!(draft.base.settings_digest && current.settings_digest && draft.base.settings_digest !== current.settings_digest))
  const same = current.model === desired.model && current.effort === desired.effort
  return { valid, same, conflict: !same && (changed || !valid) }
}

export function reasoningDigest(settings: CodingAgentExecutionSettings, choice: Choice) {
  return settings.settings_digest && (choice.model || choice.effort) ? { expected_settings_digest: settings.settings_digest } : {}
}
