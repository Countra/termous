import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { CodingAgentConnection, CodingAgentOptions, CodingAgentSession, CodingAgentSettings, CodingAgentSettingsPatch } from '#common/coding-agent'
import { fullAccessModeEnabled, selectsFullAccess } from '../../model/permissionPresets'

export type CodingAgentSettingsTab = 'general' | 'session' | 'defaults' | 'advanced' | 'display'
interface SettingsDraft { showReasoningSummaries: boolean; window: number | null; limit: number | null; budget: number | null; defaults: CodingAgentOptions; fullAccessEnabled: boolean }

function initialDraft(saved: CodingAgentSettings): SettingsDraft {
  return { showReasoningSummaries: saved.show_reasoning_summaries ?? false, window: saved.codex?.context.window ?? null, limit: saved.codex?.context.compact_limit ?? null, budget: saved.codex?.goal?.token_budget ?? null, defaults: saved.codex?.defaults ?? {}, fullAccessEnabled: fullAccessModeEnabled(saved) }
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
  if (draft.showReasoningSummaries !== base.showReasoningSummaries) patch.show_reasoning_summaries = draft.showReasoningSummaries
  return patch
}

export function useCodingAgentSettingsEditor({ saved, connection, session, busy, save, apply, close, initialTab = 'general' }: {
  saved: CodingAgentSettings; connection: CodingAgentConnection; session?: CodingAgentSession; busy: boolean
  save: (patch: CodingAgentSettingsPatch) => Promise<void>; apply: (options: CodingAgentOptions) => Promise<void>; close: () => void
  initialTab?: CodingAgentSettingsTab
}) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<CodingAgentSettingsTab>(initialTab === 'session' && !session ? 'general' : initialTab)
  const [draft, setDraft] = useState(() => initialDraft(saved))
  const [base, setBase] = useState(() => initialDraft(saved))
  const [overrides, setOverrides] = useState<CodingAgentOptions>({})
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [localCommitted, setLocalCommitted] = useState(false)
  const submitting = useRef(false)
  const valid = [draft.window, draft.limit, draft.budget].every(value => value === null || Number.isSafeInteger(value) && value > 0)
  const canApply = !!session?.loaded && session.input_allowed !== false && !session.compacting && connection.state === 'connected'
  const target = { source: connection.source_id, generation: connection.generation, session: session?.id, canApply }
  const currentTarget = useRef(target), mounted = useRef(true)
  currentTarget.current = target
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const hasSessionChanges = Object.values(overrides).some(value => value !== undefined)
  const patch = settingsPatch(draft, base)
  const hasLocalChanges = Object.keys(patch).length > 0
  const hasChanges = hasLocalChanges || hasSessionChanges
  // 所有页签共用草稿与校验，关闭选择入口不撤销已有的完全访问默认值。
  const blockedDraft = !draft.fullAccessEnabled && (selectsFullAccess(overrides) || selectsFullAccess(draft.defaults) && !selectsFullAccess(base.defaults))
  const disabled = busy || pending
  const unavailableSession = hasSessionChanges && !canApply
  const cannotSubmit = disabled || !hasChanges || !valid || blockedDraft || unavailableSession

  function edit<K extends keyof SettingsDraft>(key: K, value: SettingsDraft[K]) {
    if (submitting.current) return
    setDraft(current => ({ ...current, [key]: value }))
    setError('')
  }
  function editSession(value: CodingAgentOptions) {
    if (submitting.current) return
    setOverrides(value)
    setError('')
  }
  async function submit() {
    if (cannotSubmit || submitting.current) return
    submitting.current = true
    setPending(true)
    setError('')
    let localSaved = false
    let applyingSession = false
    try {
      if (hasLocalChanges) {
        await save(patch)
        if (!mounted.current) return
        // 本机保存与原生应用不共享事务；后者失败时重试只提交尚未确认的部分。
        setBase(draft)
        setLocalCommitted(true)
        localSaved = true
      }
      if (hasSessionChanges) {
        applyingSession = true
        // 本机保存期间可能断开或切换会话，不能继续提交旧目标的权限。
        const latest = currentTarget.current
        if (!latest.canApply || latest.source !== target.source || latest.generation !== target.generation || latest.session !== target.session) throw new Error(t('codingAgent.settingsSessionUnavailable'))
        await apply(overrides)
        if (!mounted.current) return
        setOverrides({})
      }
      if (mounted.current) close()
    } catch (cause) {
      if (!mounted.current) return
      const detail = cause instanceof Error ? cause.message : String(cause)
      setError(applyingSession && (localSaved || localCommitted) ? `${t('codingAgent.settingsPartialSave')} ${detail}` : detail)
    } finally { submitting.current = false; if (mounted.current) setPending(false) }
  }
  return {
    ...draft, tab, setTab, overrides, pending, error, valid, canApply, hasChanges, hasSessionChanges, blockedDraft, unavailableSession, disabled, cannotSubmit,
    setShowReasoningSummaries: (value: boolean) => edit('showReasoningSummaries', value),
    setWindow: (value: number | null) => edit('window', value),
    setLimit: (value: number | null) => edit('limit', value),
    setBudget: (value: number | null) => edit('budget', value),
    setFullAccessEnabled: (value: boolean) => edit('fullAccessEnabled', value),
    setDefaults: (value: CodingAgentOptions) => edit('defaults', value),
    setOverrides: editSession, submit,
  }
}
