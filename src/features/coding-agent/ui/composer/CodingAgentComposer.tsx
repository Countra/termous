import { useContext, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Alert, Button, Dropdown, Input, Tooltip } from 'antd'
import type { GetRef } from 'antd'
import { Check, ListPlus, Pencil, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { contextActionMenuPopupClassName } from '#shared/ui'
import { localFilePathStyle, type CodingAgentFileReference, type CodingAgentExecutionSettings, type CodingAgentModel, type CodingAgentOptions, type CodingAgentResource, type CodingAgentAction, type CodingAgentDocument, type CodingAgentCommand, type CodingAgentSettingsContext, type CodingAgentUsage, type CodingAgentGoalState, type CodingAgentConnection } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { CodingAgentHost } from '../hostControls'
import { getTermousBridge } from '#shared/bridge'
import type { CodingAgentScope } from '#common/coding-agent'
import type { CodingAgentDraftStore } from '../../model/draftStore'
import { displayExecutionOptions, submissionExecutionOptions } from '../../model/executionOptions'
import { pickReasoning, reasoningDigest } from '../../model/reasoning'
import { useReasoningConfirmation } from '../model-picker/useReasoningConfirmation'
import { CodingAgentPendingOperation } from '../../model/operation'
import { codingAgentFeedback, isReasoningConflict, type CodingAgentFeedback } from '../../model/feedback'
import { useCodingAgentQueue } from '../../model/useCodingAgentQueue'
import { useCodingAgentSkillCatalog } from '../../model/useCodingAgentSkillCatalog'
import { CodingAgentQueue } from './queue/CodingAgentQueue'
import { CodingAgentPlanDecision } from './CodingAgentPlanDecision'
import { CodingAgentDraftAttachments } from './CodingAgentDraftAttachments'
import { CodingAgentDraftSkills } from './CodingAgentDraftSkills'
import { CodingAgentComposerSuggestions, CodingAgentComposerSuggestionStatus, type CodingAgentComposerOption } from './CodingAgentComposerSuggestions'
import { CodingAgentComposerPrimaryAction } from './CodingAgentComposerPrimaryAction'
import { codingAgentImageBlob } from '../../model/imageData'
import { attachedTextBytes, attachedTextTotalLimit, readCodingAgentAttachedText } from '../../model/attachedText'
import { CodingAgentModelPicker } from '../model-picker/CodingAgentModelPicker'
import { CodingAgentFeedbackNotice } from '../primitives/CodingAgentFeedbackNotice'
import { CodingAgentApprovalMenu } from '../CodingAgentApprovalMenu'
import { CodingAgentContextUsage } from '../CodingAgentContextUsage'
import { CodingAgentGoalPanel } from '../CodingAgentGoalPanel'
import { CodingAgentModeChip } from '../CodingAgentModeChip'
import { codingAgentTriggerAt, parseCodingAgentCommand, removeCodingAgentTrigger, suggestedCodingAgentCommands, type CodingAgentInputTrigger, type CodingAgentSlashCommand } from '../../model/commands'
import controls from '../CodingAgentControls.module.scss'
import styles from './CodingAgentComposer.module.scss'

const messageByteLimit = 128 * 1024
const attachmentLimit = 8
const skillLimit = 16
const encoder = new TextEncoder()
const imageSelection = /\.(?:png|jpe?g|webp|gif)$/i
const rasterImage = /^image\/(?:png|jpeg|webp|gif)$/i

export function CodingAgentComposer({ api, scope, sessionId, directory, models, running, stopping = false, loaded, busy, turnId, drafts, draftKey, send, upload, onError, planAvailable, planReview, reviewDocument, settings = {}, context, usage, compacting, goal, goalCapability, retry = () => undefined, fullAccessEnabled = true, openMcpDetails, queueVersion, queuePending }: {
  queueVersion: number; queuePending: boolean
  goal?: CodingAgentGoalState; goalCapability?: CodingAgentConnection['capabilities'][string]; retry?: () => void
  settings?: CodingAgentExecutionSettings
  context?: CodingAgentSettingsContext; usage?: CodingAgentUsage; compacting?: boolean; fullAccessEnabled?: boolean; openMcpDetails: () => void
  api: CodingAgentGateway; scope: CodingAgentScope; sessionId: string; directory: string; models: CodingAgentModel[]; running: boolean; stopping?: boolean; loaded: boolean; busy: boolean; turnId?: string; drafts: CodingAgentDraftStore; draftKey: string
  send: (action: CodingAgentAction, body: Partial<CodingAgentCommand>) => Promise<unknown>; upload: (file: File, signal?: AbortSignal) => Promise<CodingAgentResource>; onError: (error: string, operation?: string) => void; planAvailable: boolean; planReview?: string; reviewDocument?: CodingAgentDocument
}) {
  const { t } = useTranslation(), [uploading, setUploading] = useState(false)
  const host = useContext(CodingAgentHost)
  const permits = useCallback((action: CodingAgentAction) => !host || host.permits(sessionId, action), [host, sessionId])
  const turnOptionsOnly = !!host && !permits('settings') && permits('send')
  const canSelectOptions = permits('settings') || turnOptionsOnly && !running
  const entry = useSyncExternalStore(drafts.subscribe, () => drafts.get(draftKey))
  const { text, options, reasoning, images, fileRefs, skillIds, goalMode, dismissedPlan } = entry.draft
  const setGoalMode = (value: boolean) => drafts.update(draftKey, (draft) => ({ ...draft, goalMode: value }))
  const setOptions = (update: (options: CodingAgentOptions) => CodingAgentOptions) => drafts.update(draftKey, (draft) => ({ ...draft, options: update(draft.options) }))
  const [modelOpen, setModelOpen] = useState(false)
  const [settingsFeedback, setSettingsFeedback] = useState<CodingAgentFeedback>()
  const [goalFeedback, setGoalFeedback] = useState<CodingAgentFeedback>()
  const [trigger, setTrigger] = useState<CodingAgentInputTrigger>()
  const [activeSuggestion, setActiveSuggestion] = useState(0)
  const suggestionId = useId()
  const [literal, setLiteral] = useState(false)
  const [planSubmission, setPlanSubmission] = useState<'implement' | 'refine'>()
  const { source_id, generation } = scope
  const { skills, loading: skillsLoading, failed: skillsFailed, retry: retrySkills } = useCodingAgentSkillCatalog(api, scope, directory, trigger?.kind === 'skill' || skillIds.length > 0, sessionId)
  const queue = useCodingAgentQueue(api, scope, sessionId, loaded, queueVersion)
  const loadQueueImage = useCallback(async (id: string, cursor: string, signal?: AbortSignal) => {
    const image = await api.queueImage({ source_id, generation }, sessionId, id, cursor, signal)
    return codingAgentImageBlob(image, signal)
  }, [api, source_id, generation, sessionId])
  const [queueEdit, setQueueEdit] = useState<{ id: string; original: string; text: string }>()
  const [queueEditError, setQueueEditError] = useState('')
  const [savingQueueEdit, setSavingQueueEdit] = useState(false)
  const queueEditSubmitting = useRef(false)
  const remoteUpload = useRef<AbortController>(null)
  const settingsRead = useRef<AbortController>(null)
  useEffect(() => () => { remoteUpload.current?.abort(); settingsRead.current?.abort() }, [])
  const picker = useRef<HTMLInputElement>(null)
  const input = useRef<GetRef<typeof Input.TextArea>>(null)
  const restoreCaret = useRef<{ caret: number; text: string } | undefined>(undefined)
  const focusPlanInput = useRef(false)
  const updateText = (value: string) => { setLiteral(false); drafts.update(draftKey, draft => ({ ...draft, text: value })) }
  const uploadBusy = useRef(false)
  const localFiles = host ? undefined : getTermousBridge()?.files

  function addPath(file: CodingAgentFileReference) {
    if (!localFilePathStyle(file.path) || file.path.length > 4096) {
      throw new Error(t('codingAgent.attachmentPathUnavailable'))
    }
    drafts.update(draftKey, draft => {
      if (draft.images.length + draft.fileRefs.length >= attachmentLimit || draft.fileRefs.some(ref => ref.path === file.path)) return draft
      return { ...draft, fileRefs: [...draft.fileRefs, file] }
    })
  }

  async function chooseFolder() {
    try {
      const paths = await (host ? host.pick({ directory, sessionId }) : localFiles?.pickDirectory())
      if (paths?.[0]) addPath({ path: paths[0], kind: 'directory' })
    } catch (cause) {
      onError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function add(files: File[]) {
    if (uploadBusy.current || !loaded || host?.attachments === false) return
    uploadBusy.current = true; setUploading(true)
    const controller = host ? new AbortController() : undefined
    remoteUpload.current = controller ?? null
    let error: string | undefined
    try {
      for (const file of files) {
        const draft = drafts.get(draftKey).draft
        if (draft.images.length + draft.fileRefs.length >= attachmentLimit) break
        if (host && !rasterImage.test(file.type) && draft.images.reduce((size, f) => size + (f.text === undefined ? 0 : f.size), file.size) > 32 * 1024) { error = 'coding_attachment_limit'; break }
        try {
          if (host || rasterImage.test(file.type) || imageSelection.test(file.name)) {
            const textContent = host && !rasterImage.test(file.type) && file.size <= 12 * 1024 ? await file.text() : undefined
            controller?.signal.throwIfAborted()
            const image = await upload(file, controller?.signal)
            controller?.signal.throwIfAborted()
            drafts.update(draftKey, current => current.images.length + current.fileRefs.length >= attachmentLimit
              ? current : { ...current, images: [...current.images, { ...image, blob: file, text: textContent }] })
          } else {
            const path = getTermousBridge()?.codingAgentFiles?.pathForFile?.(file)
            if (!path) throw new Error(t('codingAgent.attachmentPathUnavailable'))
            if (draft.fileRefs.some(ref => ref.path === path)) continue
            const used = draft.fileRefs.reduce((bytes, ref) => bytes + (ref.text ? attachedTextBytes(ref.text) : 0), 0)
            const content = await readCodingAgentAttachedText(file, attachedTextTotalLimit - used)
            addPath({ path, kind: 'file', ...(content ? { text: content } : {}) })
          }
        } catch (cause) {
          if (controller?.signal.aborted) return
          error ??= cause instanceof Error ? cause.message : String(cause)
        }
      }
      if (error !== undefined) onError(error, 'upload')
    }
    finally { remoteUpload.current = null; uploadBusy.current = false; if (!controller?.signal.aborted) setUploading(false) }
  }
  const displayed = displayExecutionOptions(settings, options)
  const canPersist = canSelectOptions && !running && models.some(model => model.id === displayed.model && model.supports_persistent)
  const check = useReasoningConfirmation(settings, models, loaded && permits('send') && !running && !compacting)
  const parsed = parseCodingAgentCommand(text)
  const disabled = !loaded || busy || !!compacting || !!entry.submission
  const canStop = running && !!turnId && permits('interrupt')
  const sendingAction = running ? 'steer' : 'send'
  const canSendMessage = permits(sendingAction) && (!running || !!turnId && !stopping)
  const hasAttachments = images.length + fileRefs.length > 0
  const hasContent = text.trim().length > 0 || !goalMode && hasAttachments
  const enabled = !disabled && !uploading && hasContent
  const awaitingReceipt = !!entry.pending && drafts.awaitingReceipt(draftKey)
  // 轮次事件可能先于发送回执到达。原消息不能触发展开，补充或入队提交期间则保持原布局。
  const canQueue = running && !stopping && !compacting && hasContent && !parsed && !goalMode
    && entry.submission !== 'send' && !awaitingReceipt && permits('queue-add') && queue.available
  const queueEnabled = canQueue && enabled && !queuePending
  const sendEnabled = enabled && !awaitingReceipt && (canSendMessage || !!parsed || goalMode)
  const attachmentPickerDisabled = host?.attachments === false || disabled || uploading || images.length + fileRefs.length >= attachmentLimit
  const suggestions = useMemo<CodingAgentComposerOption[]>(() => {
    if (!trigger || queueEdit || disabled || uploading) return []
    if (trigger.kind === 'command') return suggestedCodingAgentCommands(trigger.query).filter(key => {
      if (key === 'persistent') return canPersist
      return key === 'mcp' || (key === 'plan' ? canSelectOptions : permits(key === 'goal' ? 'goal-set' : 'compact'))
    }).map(key => ({ kind: 'command', key }))
    if (skillIds.length >= skillLimit) return []
    const query = trigger.query.toLowerCase()
    const ranked = skills.filter(skill => skill.enabled && !skillIds.includes(skill.id)).flatMap(skill => {
      const name = skill.name.toLowerCase()
      const rank = name.startsWith(query) ? 0 : name.includes(query) ? 1 : skill.description.toLowerCase().includes(query) ? 2 : -1
      return rank < 0 ? [] : [{ skill, rank }]
    })
    return ranked.sort((a, b) => a.rank - b.rank).map(({ skill }) => ({ kind: 'skill', key: skill.id, entry: skill }))
  }, [trigger, queueEdit, disabled, uploading, skills, skillIds, permits, canSelectOptions, canPersist])
  const activeIndex = Math.min(activeSuggestion, Math.max(0, suggestions.length - 1))
  const suggestion = suggestions[activeIndex]
  const showSkillFeedback = trigger?.kind === 'skill' && !disabled && !uploading && skillIds.length < skillLimit
  useLayoutEffect(() => {
    const pending = restoreCaret.current
    restoreCaret.current = undefined
    const textarea = input.current?.resizableTextArea?.textArea
    if (pending?.text === text && textarea && document.activeElement === textarea) {
      textarea.setSelectionRange(pending.caret, pending.caret)
    }
  }, [text])
  const showPlanDecision = !!planReview && planReview !== dismissedPlan && loaded && !running && !compacting && !goalMode && !queueEdit
  const queuedItem = queueEdit && queue.page?.items.find(item => item.id === queueEdit.id)
  const queueItemChanged = !!queueEdit && (!queuedItem?.editable || queuedItem.text !== queueEdit.original && queuedItem.text !== queueEdit.text)
  const canEditQueue = permits('queue-update')
  const queueEditEnabled = !!queueEdit && canEditQueue && !disabled && !queuePending && !queue.loading && queue.available
    && !queueItemChanged && !savingQueueEdit && !!queueEdit.text.trim() && encoder.encode(queueEdit.text).length <= messageByteLimit
  const queueEditId = queueEdit?.id
  useEffect(() => {
    if (queueEditId) input.current?.focus({ cursor: 'end', preventScroll: true })
  }, [queueEditId])

  function editQueuedMessage(item: { id: string; text: string }) {
    if (!permits('queue-update')) return
    setTrigger(undefined)
    setQueueEdit({ ...item, original: item.text })
    setQueueEditError('')
    setModelOpen(false)
  }

  function closeQueueEdit() {
    setQueueEdit(undefined)
    setQueueEditError('')
    input.current?.focus({ preventScroll: true })
  }

  async function submitQueueEdit() {
    if (!queueEdit || !queueEditEnabled || queueEditSubmitting.current || !permits('queue-update')) return
    if (queueEdit.text === queuedItem?.text) {
      closeQueueEdit()
      return
    }
    queueEditSubmitting.current = true
    setSavingQueueEdit(true)
    setQueueEditError('')
    try {
      // 使用原有队列 ID 原位更新，输入框里的普通草稿始终由草稿仓库单独保存。
      await send('queue-update', { queue_id: queueEdit.id, input: { text: queueEdit.text } })
      closeQueueEdit()
    } catch (cause) {
      if (!(cause instanceof CodingAgentPendingOperation)) setQueueEditError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      queueEditSubmitting.current = false
      setSavingQueueEdit(false)
    }
  }
  useEffect(() => {
    if (showPlanDecision || !focusPlanInput.current) return
    focusPlanInput.current = false
    input.current?.focus({ preventScroll: true })
  }, [showPlanDecision])
  function dismissPlan() {
    drafts.update(draftKey, draft => ({ ...draft, dismissedPlan: planReview }))
  }
  async function submitPlanDecision(action: 'implement' | 'refine') {
    if (!showPlanDecision || disabled || uploading) return
    const implementing = action === 'implement'
    if (implementing ? !displayed.model : !text.trim()) return
    const submitted = drafts.begin(draftKey, 'send')
    if (!submitted) return
    setPlanSubmission(action)
    try {
      // 确认实施在同一个请求中切换模式；修订只发送可见文字并继承当前的 Plan 设置。
      await send('send', {
        input: { text: implementing ? 'Please implement the plan.' : submitted.text },
        ...(reviewDocument ? { review: { action, turn_id: reviewDocument.turn_id, item_id: reviewDocument.item_id, digest: reviewDocument.digest } }
          : { options: implementing ? submissionExecutionOptions(settings.settings_digest ? settings : displayed, { mode: 'default' }) : {} }),
      })
      drafts.update(draftKey, draft => ({
        ...draft,
        dismissedPlan: planReview,
        text: !implementing && draft.text === submitted.text ? '' : draft.text,
      }))
    } catch (error) {
      // 回执不确定时交给已有的操作对账，保留用户文字，并撤下旧方案的确认卡。
      if (error instanceof CodingAgentPendingOperation) dismissPlan()
    } finally {
      setPlanSubmission(undefined)
      drafts.finish(draftKey)
    }
  }
  async function readSessionSettings() {
    settingsRead.current?.abort()
    const controller = new AbortController()
    settingsRead.current = controller
    const latest = await api.session(scope, sessionId, controller.signal)
    controller.signal.throwIfAborted()
    if (latest.id !== sessionId) throw new Error('CODING_AGENT_CONTRACT_INVALID')
    return { model: latest.model, ...latest.execution_settings }
  }
  async function applyOptions(value: CodingAgentOptions) {
    if (turnOptionsOnly) {
      // 协作者只随下一条消息提交模型与模式，主机的会话配置由管理授权控制。
      if (running || Object.keys(value).some(key => !['model', 'effort', 'mode'].includes(key))) return
      if (value.model || value.effort) {
        drafts.update(draftKey, draft => ({
          ...draft, options: { ...draft.options, model: displayed.model, ...value },
          reasoning: pickReasoning(settings, displayed, value, draft.reasoning),
        }))
      } else setOptions(current => ({ ...current, ...value }))
      return
    }
    setSettingsFeedback(undefined)
    try {
      const confirmed = !settings.settings_digest && (value.model || value.effort) ? await readSessionSettings() : settings
      if (confirmed.model !== settings.model || confirmed.effort !== settings.effort) {
        retry()
        throw new Error(t('codingAgent.reasoningChanged'))
      }
      const submitted = submissionExecutionOptions(confirmed, value)
      await send('settings', { options: submitted, ...reasoningDigest(confirmed, submitted) })
    } catch (error) {
      if (!(error instanceof CodingAgentPendingOperation)) setSettingsFeedback(codingAgentFeedback(error, 'settings'))
      throw error
    }
    // 原生设置通知驱动显示；只清除已经提交的同名旧草稿选项。
    setOptions((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !(key in value))))
  }
  function choose(option: CodingAgentComposerOption) {
    if (!trigger || disabled || uploading || text.slice(trigger.start, trigger.end) !== trigger.fragment) return
    if (option.kind === 'command') {
      void submit(sendingAction, false, { name: option.key, trigger })
      return
    }
    const next = removeCodingAgentTrigger(text, trigger)
    restoreCaret.current = next
    drafts.update(draftKey, draft => {
      if (draft.text !== text || draft.skillIds.length >= skillLimit || draft.skillIds.includes(option.key)) return draft
      return { ...draft, text: next.text, skillIds: [...draft.skillIds, option.key] }
    })
    setTrigger(undefined)
  }
  async function exitPlan() {
    if (disabled || running || !drafts.begin(draftKey)) return
    try { await applyOptions({ mode: 'default' }) }
    catch { /* 失败由命令入口展示，保留原生模式。 */ }
    finally { drafts.finish(draftKey) }
  }
  async function interrupt() {
    if (!running || stopping || !turnId || !permits('interrupt')) return
    try { await send('interrupt', { turn_id: turnId }) }
    catch { /* 命令层展示错误或待确认回执。 */ }
  }
  async function submit(action: 'send' | 'steer' | 'queue-add', sendLiteral = false, selectedCommand?: { name: CodingAgentSlashCommand; trigger: CodingAgentInputTrigger }) {
    if (disabled || action === 'queue-add' && !queueEnabled) return
    const command = selectedCommand ? { name: selectedCommand.name, argument: '', known: true } : sendLiteral ? undefined : parsed
    const creatingGoal = command?.name === 'goal' && !!command.argument || !command && !sendLiteral && goalMode
    if (host && (command?.name === 'goal' && !permits('goal-set') || command?.name === 'compact' && !permits('compact') || command?.name === 'plan' && !canSelectOptions)) { onError(t('codingAgent.unsupported')); return }
    const persistent = command?.name === 'persistent'
    const sendingMessage = !creatingGoal && (!command || (command.name === 'plan' || persistent) && !!command.argument)
    if (sendingMessage && drafts.awaitingReceipt(draftKey)) { onError(t('codingAgent.operationuncertain')); return }
    if (sendingMessage && (!permits(action) || action === 'steer' && (!turnId || stopping))) return
    if (command && !command.known) { setLiteral(true); return }
    if (command && !['plan', 'goal', 'persistent'].includes(command.name) && command.argument) { onError(t('codingAgent.commandArguments')); return }
    if (command && (command.name === 'plan' || command.name === 'compact' || persistent) && running) { onError(t('codingAgent.commandIdleOnly')); return }
    if (persistent && !canPersist) { onError(t('codingAgent.persistentUnavailable')); return }
    if (command?.name === 'plan' && (!planAvailable || !displayed.model)) { onError(t('codingAgent.planUnavailable')); return }
    if ((command?.name === 'goal' || creatingGoal) && (!goalCapability?.available || goal?.available === false || goal?.error)) { onError(goal?.error || goalCapability?.reason || t('codingAgent.goalUnavailable')); return }
    if ((command?.name === 'goal' || creatingGoal) && displayed.mode === 'plan' && running) { onError(t('codingAgent.commandIdleOnly')); return }
    if (creatingGoal && (!(command?.argument || text).trim() || [...(command?.argument || text).trim()].length > 4000)) { onError(t('codingAgent.goalObjectiveHint')); return }
    const submitted = drafts.begin(draftKey, sendingMessage ? action : 'command')
    if (!submitted) return
    try {
      if (creatingGoal) {
        setGoalFeedback(undefined)
        if (displayed.mode === 'plan') await applyOptions({ mode: 'default' })
        try {
          await send('goal-set', { goal: { objective: (command?.argument || submitted.text).trim(), status: 'active' } })
        } catch (error) {
          if (!(error instanceof CodingAgentPendingOperation)) setGoalFeedback(codingAgentFeedback(error, 'goal-set'))
          throw error
        }
        // 目标接口只接受文字，附件留给后续普通消息，不能当作已提交附件清理。
        drafts.update(draftKey, (draft) => ({ ...draft, text: draft.text === submitted.text ? '' : draft.text, goalMode: false }))
        drafts.finish(draftKey)
      } else if (command && !sendingMessage) {
        switch (command.name) {
          case 'persistent':
            if (displayed.effort !== 'persistent') await applyOptions({ effort: 'persistent' })
            break
          case 'plan': await applyOptions({ mode: displayed.mode === 'plan' && !goalMode ? 'default' : 'plan' }); setGoalMode(false); break
          case 'goal':
            if (displayed.mode === 'plan') await applyOptions({ mode: 'default' })
            setGoalMode(true)
            break
          case 'compact': await send('compact', {}); break
          case 'mcp': openMcpDetails(); break
        }
        // 命令不消费图片或 Skill，也不清除等待期间的新编辑。
        drafts.update(draftKey, draft => {
          if (draft.text !== submitted.text) return draft
          if (!selectedCommand) return { ...draft, text: '' }
          const next = removeCodingAgentTrigger(draft.text, selectedCommand.trigger)
          restoreCaret.current = next
          return { ...draft, text: next.text }
        })
        drafts.finish(draftKey)
      } else {
        let selected = submitted.options, confirmed = settings
        if (action === 'send' && (selected.model || selected.effort || persistent)) {
          const selection = persistent ? { ...selected, model: displayed.model, effort: 'persistent' } : selected
          const result = await check.confirm(selection, submitted.reasoning, readSessionSettings)
            .catch(error => { onError(t('codingAgent.reasoningChanged')); throw error })
          if (!result) { drafts.finish(draftKey); return }
          selected = result.options; confirmed = result.settings
        }
        const applied = action === 'send' ? submissionExecutionOptions(confirmed, { ...selected, ...(command?.name === 'plan' ? { mode: 'plan' } : {}) }) : undefined
        await send(action, { input: {
          text: command?.argument || submitted.text,
          resource_ids: submitted.images.map(image => image.id), skill_ids: submitted.skillIds,
          ...(submitted.fileRefs.length ? { file_refs: submitted.fileRefs } : {}),
        }, options: applied, ...(applied && reasoningDigest(confirmed, applied)), turn_id: turnId })
        if (command?.name === 'plan') setGoalMode(false)
        drafts.finish(draftKey, submitted, action === 'send')
      }
      setLiteral(false); setTrigger(undefined)
    } catch (error) {
      if (persistent && sendingMessage && isReasoningConflict(error)) check.markCommandConflict()
      if (sendingMessage && error instanceof CodingAgentPendingOperation && error.operation.action === action) drafts.pending(draftKey, error.operation.id, submitted)
      else drafts.finish(draftKey)
    }
  }
  function sendDraft(action: 'send' | 'steer' | 'queue-add') {
    input.current?.focus({ preventScroll: true })
    void submit(action)
  }
  const submitPrimary = queueEdit
    ? queueEditEnabled ? submitQueueEdit : undefined
    : sendEnabled ? () => sendDraft(sendingAction) : undefined
  const primaryAction = <CodingAgentComposerPrimaryAction running={running} stopping={stopping}
    hasContent={hasContent} steering={running && !parsed && !goalMode && canSendMessage}
    submitting={queueEdit ? savingQueueEdit : !!entry.submission} editing={!!queueEdit}
    onStop={canStop ? () => void interrupt() : undefined}
    onSubmit={submitPrimary} />
  return <div className={styles.composer} data-tour="coding-agent-composer">
    {check.dialog}
    {goalFeedback && <CodingAgentFeedbackNotice feedback={goalFeedback} dismiss={() => setGoalFeedback(undefined)} />}
    {settingsFeedback && <CodingAgentFeedbackNotice feedback={settingsFeedback} dismiss={() => setSettingsFeedback(undefined)} />}
    <CodingAgentGoalPanel state={goal} activeTurnId={running && displayed.mode !== 'plan' ? turnId : undefined} disabled={disabled || !goalCapability?.available || !permits('goal-set')} send={send} retry={retry} />
    <CodingAgentQueue permits={permits} queue={queue} running={running} disabled={disabled || queuePending} pending={queuePending}
      editingId={queueEditId} onEdit={editQueuedMessage} send={send}
      loadImage={loadQueueImage} imageVersion={queueVersion} />
    {showPlanDecision ? <CodingAgentPlanDecision disabled={disabled || uploading} submitting={planSubmission} canImplement={!!displayed.model}
      text={text} onTextChange={updateText} implement={() => void submitPlanDecision('implement')} refine={() => void submitPlanDecision('refine')}
      dismiss={() => { focusPlanInput.current = true; dismissPlan() }} /> : <div className={styles.surface}>
    {trigger && suggestion && <CodingAgentComposerSuggestions id={suggestionId} kind={trigger.kind} options={suggestions}
      active={activeIndex} select={choose} highlight={setActiveSuggestion} />}
    {showSkillFeedback && (skillsLoading || skillsFailed) && <CodingAgentComposerSuggestionStatus>
      {t(skillsLoading ? 'codingAgent.loading' : 'codingAgent.skillSuggestionsFailed')}
    </CodingAgentComposerSuggestionStatus>}
    {!queueEdit && <CodingAgentDraftAttachments images={images} files={fileRefs}
      removeImage={id => {
        drafts.update(draftKey, draft => ({ ...draft, images: draft.images.filter(image => image.id !== id) }))
        void api.discardUpload?.(scope, id, sessionId).catch((cause: Error) => onError(cause.message))
      }}
      removeFile={file => drafts.update(draftKey, draft => ({ ...draft, fileRefs: draft.fileRefs.filter(ref => ref !== file) }))} />}
    {!queueEdit && <CodingAgentDraftSkills ids={skillIds} skills={skills}
      remove={id => drafts.update(draftKey, draft => ({ ...draft, skillIds: draft.skillIds.filter(value => value !== id) }))} />}
    <Input.TextArea ref={input} variant="borderless" value={queueEdit?.text ?? text}
      aria-label={queueEdit ? t('codingAgent.queueEdit') : undefined}
      onChange={event => {
        if (queueEdit) setQueueEdit({ ...queueEdit, text: event.target.value })
        else {
          const field = event.target, native = event.nativeEvent as InputEvent
          updateText(field.value)
          setActiveSuggestion(0)
          if (native.inputType === 'insertFromPaste' || native.inputType === 'insertFromDrop') {
            setTrigger(undefined)
            return
          }
          // 在旧正文前插入触发词时，已有后缀仍属于正文，不能一起吃掉。
          const insertedSymbol = native.data === '/' || native.data === '@'
          const end = insertedSymbol ? field.selectionStart : trigger ? trigger.end + field.value.length - text.length : undefined
          const next = codingAgentTriggerAt(field.value, field.selectionStart, field.selectionEnd, end)
          if (skillsFailed && next?.kind === 'skill' && insertedSymbol) retrySkills()
          setTrigger(next)
        }
      }} placeholder={t(queueEdit ? 'codingAgent.queueEdit' : goalMode ? 'codingAgent.goalPlaceholder' : displayed.mode === 'plan' ? 'codingAgent.planPlaceholder' : 'codingAgent.placeholder')}
      autoSize={{ minRows: 3, maxRows: 10 }} maxLength={messageByteLimit} disabled={!loaded} readOnly={savingQueueEdit || !!queueEdit && !canEditQueue}
      aria-controls={suggestion ? suggestionId : undefined} aria-activedescendant={suggestion ? `${suggestionId}-${activeIndex}` : undefined}
      onSelect={event => {
        if (!trigger) return
        const field = event.currentTarget
        const next = codingAgentTriggerAt(field.value, field.selectionStart, field.selectionEnd, trigger.end)
        if (next?.start !== trigger.start) setTrigger(undefined)
        else if (next.caret !== trigger.caret) { setTrigger(next); setActiveSuggestion(0) }
      }}
      onBlur={() => setTrigger(undefined)}
      onPaste={queueEdit ? undefined : (e) => { setTrigger(undefined); const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void add(files) } }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (queueEdit) {
          if (e.key === 'Escape' && !queueEditSubmitting.current) {
            e.stopPropagation()
            closeQueueEdit()
          }
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            if (!e.ctrlKey && !e.repeat) void submitQueueEdit()
          }
          return
        }
        if (e.key === 'Escape') {
          if (suggestion || showSkillFeedback && (skillsLoading || skillsFailed)) { e.preventDefault(); e.stopPropagation() }
          setTrigger(undefined)
          return
        }
        if (suggestion && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
          e.preventDefault()
          setActiveSuggestion((activeIndex + (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length)
          return
        }
        if (suggestion && e.key === 'Tab' && !e.shiftKey) {
          e.preventDefault()
          choose(suggestion)
          return
        }
        if (e.key !== 'Enter' || e.shiftKey || e.altKey) return
        e.preventDefault()
        if (!enabled || e.repeat) return
        if (e.ctrlKey) {
          if (!e.metaKey && queueEnabled) void submit('queue-add')
          return
        }
        if (!e.metaKey) {
          if (suggestion) { choose(suggestion); return }
          if (showSkillFeedback && skillsLoading) return
        }
        if (sendEnabled) void submit(sendingAction)
      }} />
    {queueEdit ? <>
      {queueEditError && <CodingAgentFeedbackNotice feedback={{ operation: 'queue-update', message: queueEditError }} dismiss={() => setQueueEditError('')} />}
      {!canEditQueue ? <Alert type="info" title={t('codingAgent.queueEditReadOnly')} />
        : queueItemChanged && !queue.loading && !queue.error && <Alert type="info" title={t('codingAgent.queueEditChanged')} />}
      <div className={styles['composer-actions']}>
        <span className={styles['queue-edit-label']}><Pencil size={14} aria-hidden="true" />{t('codingAgent.queueEdit')}</span>
        <div className={controls['footer-side']}>
          <Button type="text" disabled={savingQueueEdit} onClick={closeQueueEdit}>{t('codingAgent.cancel')}</Button>
          <div className={styles['submit-actions']}>
            {running && <Tooltip title={t('codingAgent.save')} trigger={['hover', 'focus']}>
              <Button type="text" className={styles['secondary-action']} aria-label={t('codingAgent.save')} aria-keyshortcuts="Enter"
                icon={<Check size={17} aria-hidden="true" />} loading={savingQueueEdit} disabled={!queueEditEnabled}
                onClick={() => void submitQueueEdit()} />
            </Tooltip>}
            {primaryAction}
          </div>
        </div>
      </div>
    </> : <>
    {literal && <Alert type="info" title={t('codingAgent.unknownCommand')} action={<Button size="small" disabled={!sendEnabled || !canSendMessage} onClick={() => void submit(sendingAction, true)}>{t('codingAgent.sendLiteral')}</Button>} />}
    {goalMode && (hasAttachments || skillIds.length > 0) && <small className={controls['goal-input-hint']}>{t('codingAgent.goalTextOnlyHint')}</small>}
    <div className={styles['composer-actions']}>
      <input ref={picker} type="file" accept={host || getTermousBridge()?.codingAgentFiles?.pathForFile ? undefined : 'image/png,image/jpeg,image/gif,image/webp'}
        multiple hidden onChange={(e) => { void add([...e.target.files ?? []]); e.target.value = '' }} />
      <div className={controls['footer-side']}>
        <Dropdown trigger={['click']} classNames={{ root: contextActionMenuPopupClassName }} menu={{ items: [
          { key: 'files', label: t('codingAgent.addFiles'), disabled: attachmentPickerDisabled },
          ...(host ? [{ key: 'host-file', label: t('codingAgent.hostFile'), disabled }] : []),
          { key: 'directory', label: t('codingAgent.addFolder'), disabled: disabled || (!host && !localFiles) },
        ], onClick: ({ key }) => {
          if (key === 'files') picker.current?.click()
          else if (key === 'directory') void chooseFolder()
          else if (key === 'host-file') void host?.pick({ files: true, directory, sessionId }).then(paths => { if (paths[0]) addPath({ kind: 'file', path: paths[0] }) }).catch((e: Error) => onError(e.message))
        } }}><Button type="text" className={styles.add} aria-label={t('codingAgent.addContent')} loading={uploading} icon={<Plus size={18} />} /></Dropdown>
        <CodingAgentApprovalMenu access={settings.access} context={context} disabled={disabled || !permits('settings')} fullAccessEnabled={fullAccessEnabled} apply={applyOptions} />
        {(goalMode || displayed.mode === 'plan') && <CodingAgentModeChip mode={goalMode ? 'goal' : 'plan'} disabled={disabled || !goalMode && running} clear={() => { if (goalMode) setGoalMode(false); else void exitPlan(); input.current?.focus({ preventScroll: true }) }} />}
      </div>
      <div className={`${controls['footer-side']} ${styles['message-tools']}`}>
        <CodingAgentContextUsage usage={usage} compacting={compacting} />
        <CodingAgentModelPicker value={displayed} models={models} previousEffort={reasoning ? reasoning.previous : settings.previous_effort}
          disabled={disabled || !canSelectOptions} open={modelOpen} onOpenChange={setModelOpen} apply={applyOptions} />
        <div className={styles['submit-actions']} data-queue={canQueue || undefined}>
          {canQueue && <Tooltip trigger={['hover', 'focus']} title={<>{t('codingAgent.queue')}<kbd className={styles['action-shortcut']}>Ctrl+Enter</kbd></>}>
            <Button type="text" className={styles['queue-action']} aria-label={t('codingAgent.queue')} aria-keyshortcuts="Control+Enter"
              icon={<ListPlus size={16} aria-hidden="true" />} disabled={!queueEnabled}
              onClick={event => { if (event.detail <= 1) sendDraft('queue-add') }} />
          </Tooltip>}
          {primaryAction}
        </div>
      </div>
    </div>
    </>}
    </div>}
  </div>
}
