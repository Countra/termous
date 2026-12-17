import type { CodingAgentExecutionSettings, CodingAgentOptions } from '#common/coding-agent'

export function displayExecutionOptions(settings: CodingAgentExecutionSettings, overrides: CodingAgentOptions): CodingAgentOptions {
  return {
    model: overrides.model ?? settings.model,
    effort: overrides.effort ?? (overrides.model && overrides.model !== settings.model ? undefined : settings.effort),
    mode: overrides.mode ?? settings.mode,
    sandbox: overrides.sandbox ?? settings.sandbox,
    approval: overrides.approval ?? settings.approval,
  }
}

export function submissionExecutionOptions(settings: CodingAgentExecutionSettings, overrides: CodingAgentOptions): CodingAgentOptions {
  // 新主机在提交锁内补齐模式，避免把显示时的旧值当作本次覆盖提交。
  if (!overrides.mode || settings.settings_digest) return { ...overrides }
  const displayed = displayExecutionOptions(settings, overrides)
  // 旧主机仍要求模型及强度随模式传入。
  return { ...overrides, model: displayed.model, effort: displayed.effort || undefined }
}
