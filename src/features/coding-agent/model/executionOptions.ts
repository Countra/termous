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
  if (!overrides.mode) return { ...overrides }
  const displayed = displayExecutionOptions(settings, overrides)
  // 原生模式切换需要模型及强度；其余未修改的权限等选项继续由 Codex 继承。
  return { ...overrides, model: displayed.model, effort: displayed.effort || undefined }
}
