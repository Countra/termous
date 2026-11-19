import { useRef, useState } from 'react'
import type { CodingAgentOptions, CodingAgentSettings, CodingAgentSettingsPatch } from '#common/coding-agent'
import { fullAccessModeEnabled, selectsFullAccess } from '../../model/permissionPresets'

interface SettingsDraft { executable: string; installationId: string; showReasoningSummaries: boolean; window: number | null; limit: number | null; budget: number | null; defaults: CodingAgentOptions; fullAccessEnabled: boolean }

function initialDraft(saved: CodingAgentSettings): SettingsDraft {
  return { executable: saved.executable, installationId: saved.installation_id, showReasoningSummaries: saved.show_reasoning_summaries ?? false, window: saved.codex?.context.window ?? null, limit: saved.codex?.context.compact_limit ?? null, budget: saved.codex?.goal?.token_budget ?? null, defaults: saved.codex?.defaults ?? {}, fullAccessEnabled: fullAccessModeEnabled(saved) }
}
function sameOptions(a: CodingAgentOptions, b: CodingAgentOptions) {
  return (Object.keys({ ...a, ...b }) as (keyof CodingAgentOptions)[]).every(key => a[key] === b[key])
}
function settingsPatch(draft: SettingsDraft, base: SettingsDraft): CodingAgentSettingsPatch {
  const codex: NonNullable<CodingAgentSettingsPatch['codex']> = {}
  if (draft.window !== base.window || draft.limit !== base.limit) codex.context = { window: draft.window ?? undefined, compact_limit: draft.limit ?? undefined }
  if (draft.budget !== base.budget) codex.goal = { token_budget: draft.budget ?? undefined }
  if (draft.fullAccessEnabled !== base.fullAccessEnabled) codex.mode_availability = { full_access: draft.fullAccessEnabled }
  if (!sameOptions(draft.defaults, base.defaults)) codex.defaults = draft.defaults
  const patch: CodingAgentSettingsPatch = {}
  if (Object.keys(codex).length) patch.codex = codex
  if (draft.executable !== base.executable || draft.installationId !== base.installationId) {
    patch.executable = draft.executable
    patch.installation_id = draft.installationId
  }
  if (draft.showReasoningSummaries !== base.showReasoningSummaries) patch.show_reasoning_summaries = draft.showReasoningSummaries
  return patch
}

function rebaseDraft(draft: SettingsDraft, base: SettingsDraft, latest: SettingsDraft): SettingsDraft {
  const sourceChanged = draft.executable !== base.executable || draft.installationId !== base.installationId
  const defaults = { ...latest.defaults }
  if (draft.defaults.permissions !== base.defaults.permissions || draft.defaults.sandbox !== base.defaults.sandbox) {
    defaults.permissions = draft.defaults.permissions
    defaults.sandbox = draft.defaults.sandbox
  }
  for (const key of Object.keys({ ...draft.defaults, ...base.defaults }) as (keyof CodingAgentOptions)[]) {
    if (draft.defaults[key] !== base.defaults[key]) defaults[key] = draft.defaults[key]
  }
  return {
    executable: sourceChanged ? draft.executable : latest.executable,
    installationId: sourceChanged ? draft.installationId : latest.installationId,
    showReasoningSummaries: draft.showReasoningSummaries === base.showReasoningSummaries ? latest.showReasoningSummaries : draft.showReasoningSummaries,
    window: draft.window === base.window ? latest.window : draft.window,
    limit: draft.limit === base.limit ? latest.limit : draft.limit,
    budget: draft.budget === base.budget ? latest.budget : draft.budget,
    fullAccessEnabled: draft.fullAccessEnabled === base.fullAccessEnabled ? latest.fullAccessEnabled : draft.fullAccessEnabled,
    defaults,
  }
}

export function useCodingAgentSettingsEditor({ saved, save }: {
  saved: CodingAgentSettings
  save: (patch: CodingAgentSettingsPatch) => Promise<CodingAgentSettings>
}) {
  const [draft, setDraft] = useState(() => initialDraft(saved))
  const [source, setSource] = useState(saved)
  const [base, setBase] = useState(() => initialDraft(saved))
  if (source !== saved) {
    // 保存冲突后接纳最新版本，只保留本次实际编辑的字段。
    const latest = initialDraft(saved)
    setSource(saved)
    setDraft(rebaseDraft(draft, base, latest))
    setBase(latest)
  }
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const valid = [draft.window, draft.limit, draft.budget].every(value => value === null || Number.isSafeInteger(value) && value > 0)
  const patch = settingsPatch(draft, base)
  const hasChanges = Object.keys(patch).length > 0
  // 关闭入口不会撤销已有的完全访问默认值。
  const blockedDraft = !draft.fullAccessEnabled && selectsFullAccess(draft.defaults) && !selectsFullAccess(base.defaults)
  const invalidExecutable = draft.executable !== base.executable && (draft.executable.length > 4096 || draft.executable.includes('\0'))
  const cannotSubmit = pending || !hasChanges || !valid || invalidExecutable || blockedDraft

  function edit<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    if (submitting.current) return
    setDraft(current => ({ ...current, [key]: value }))
    setError('')
  }
  async function submit() {
    if (cannotSubmit || submitting.current) return
    submitting.current = true
    setPending(true)
    setError('')
    try {
      const next = await save(patch)
      const committed = initialDraft(next)
      setBase(committed)
      setDraft(committed)
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { submitting.current = false; setPending(false) }
  }
  return {
    ...draft, pending, error, valid, hasChanges, blockedDraft, disabled: pending, invalidExecutable,
    setInstallation: (executable: string, installationId: string) => {
      if (submitting.current) return
      setDraft(current => ({ ...current, executable, installationId }))
      setError('')
    },
    reset: () => { if (!submitting.current) { setDraft(base); setError('') } },
    setShowReasoningSummaries: (value: boolean) => edit('showReasoningSummaries', value),
    setWindow: (value: number | null) => edit('window', value),
    setLimit: (value: number | null) => edit('limit', value),
    setBudget: (value: number | null) => edit('budget', value),
    setFullAccessEnabled: (value: boolean) => edit('fullAccessEnabled', value),
    setDefaults: (value: CodingAgentOptions) => edit('defaults', value),
    submit,
  }
}
