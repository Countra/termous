import { useRef, useState } from 'react'
import type { CodingAgentOptions, CodingAgentSettings, CodingAgentSettingsPatch } from '#common/coding-agent'
import { fullAccessModeEnabled, selectsFullAccess } from '../../model/permissionPresets'

// undefined 表示按目标工作目录优先代我审批，空对象表示用户明确选择继承原生权限。
interface SettingsDraft { executable: string; installationId: string; showReasoningSummaries: boolean; window: number | null; limit: number | null; budget: number | null; defaults?: CodingAgentOptions; fullAccessEnabled: boolean }

function initialDraft(saved: CodingAgentSettings): SettingsDraft {
  const codex = saved.codex
  const defaults = codex && (codex.inherit_permissions || Object.values(codex.defaults).some(Boolean)) ? codex.defaults : undefined
  return { executable: saved.executable, installationId: saved.installation_id, showReasoningSummaries: saved.show_reasoning_summaries ?? false, window: codex?.context.window ?? null, limit: codex?.context.compact_limit ?? null, budget: codex?.goal?.token_budget ?? null, defaults, fullAccessEnabled: fullAccessModeEnabled(saved) }
}
function sameOptions(a?: CodingAgentOptions, b?: CodingAgentOptions) {
  if (!a || !b) return a === b
  return (Object.keys({ ...a, ...b }) as (keyof CodingAgentOptions)[]).every(key => a[key] === b[key])
}
function settingsPatch(draft: SettingsDraft, base: SettingsDraft): CodingAgentSettingsPatch {
  const codex: NonNullable<CodingAgentSettingsPatch['codex']> = {}
  if (draft.window !== base.window || draft.limit !== base.limit) codex.context = { window: draft.window ?? undefined, compact_limit: draft.limit ?? undefined }
  if (draft.budget !== base.budget) codex.goal = { token_budget: draft.budget ?? undefined }
  if (draft.fullAccessEnabled !== base.fullAccessEnabled) codex.mode_availability = { full_access: draft.fullAccessEnabled }
  if (!sameOptions(draft.defaults, base.defaults)) {
    codex.defaults = draft.defaults ?? {}
    codex.inherit_permissions = !!draft.defaults && !Object.values(draft.defaults).some(Boolean)
  }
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
  return {
    executable: sourceChanged ? draft.executable : latest.executable,
    installationId: sourceChanged ? draft.installationId : latest.installationId,
    showReasoningSummaries: draft.showReasoningSummaries === base.showReasoningSummaries ? latest.showReasoningSummaries : draft.showReasoningSummaries,
    window: draft.window === base.window ? latest.window : draft.window,
    limit: draft.limit === base.limit ? latest.limit : draft.limit,
    budget: draft.budget === base.budget ? latest.budget : draft.budget,
    fullAccessEnabled: draft.fullAccessEnabled === base.fullAccessEnabled ? latest.fullAccessEnabled : draft.fullAccessEnabled,
    // 与 Core 的权限组写入边界一致，避免把不同窗口的沙箱和审批策略拼成用户未选择的组合。
    defaults: sameOptions(draft.defaults, base.defaults) ? latest.defaults : draft.defaults,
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
  const blockedDraft = !draft.fullAccessEnabled && selectsFullAccess(draft.defaults ?? {}) && !selectsFullAccess(base.defaults ?? {})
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
    setDefaults: (value: CodingAgentOptions | undefined) => edit('defaults', value),
    submit,
  }
}
