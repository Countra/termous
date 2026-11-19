import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Alert, Button, Dropdown, Input, Modal, Tag } from 'antd'
import type { GetRef } from 'antd'
import { ArrowUp, Plus, Square } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { contextActionMenuPopupClassName, modalSurfaceStyles, SelectControl } from '#shared/ui'
import type { CodingAgentExecutionSettings, CodingAgentModel, CodingAgentOptions, CodingAgentResource, CodingAgentAction, CodingAgentCommand, CodingAgentSettingsContext, CodingAgentUsage, CodingAgentGoalState, CodingAgentConnection } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentScope, CodingAgentCatalogEntry } from '#common/coding-agent'
import type { CodingAgentDraftStore } from '../../model/draftStore'
import { displayExecutionOptions, submissionExecutionOptions } from '../../model/executionOptions'
import { CodingAgentPendingOperation } from '../../model/operation'
import { CodingAgentPlanDecision } from './CodingAgentPlanDecision'
import { CodingAgentModelPicker } from '../model-picker/CodingAgentModelPicker'
import { CodingAgentApprovalMenu } from '../CodingAgentApprovalMenu'
import { CodingAgentContextUsage } from '../CodingAgentContextUsage'
import { CodingAgentGoalPanel } from '../CodingAgentGoalPanel'
import { CodingAgentModeChip } from '../CodingAgentModeChip'
import { parseCodingAgentCommand, suggestedCodingAgentCommands, type CodingAgentSlashCommand } from '../../model/commands'
import controls from '../CodingAgentControls.module.scss'
import styles from './CodingAgentComposer.module.scss'

export function CodingAgentComposer({ api, scope, sessionId, directory, models, running, loaded, busy, turnId, drafts, draftKey, send, upload, onError, planAvailable, planReview, settings = {}, context, usage, compacting, goal, goalCapability, retry = () => undefined, fullAccessEnabled = true, openDetails }: {
  goal?: CodingAgentGoalState; goalCapability?: CodingAgentConnection['capabilities'][string]; retry?: () => void
  settings?: CodingAgentExecutionSettings
  context?: CodingAgentSettingsContext; usage?: CodingAgentUsage; compacting?: boolean; fullAccessEnabled?: boolean; openDetails: (tab: 'mcp' | 'skills') => void
  api: CodingAgentGateway; scope: CodingAgentScope; sessionId: string; directory: string; models: CodingAgentModel[]; running: boolean; loaded: boolean; busy: boolean; turnId?: string; drafts: CodingAgentDraftStore; draftKey: string
  send: (action: CodingAgentAction, body: Partial<CodingAgentCommand>) => Promise<unknown>; upload: (file: File) => Promise<CodingAgentResource>; onError: (error: string) => void; planAvailable: boolean; planReview?: string
}) {
  const { t } = useTranslation(), [uploading, setUploading] = useState(false)
  const entry = useSyncExternalStore(drafts.subscribe, () => drafts.get(draftKey))
  const { text, options, images, skillIds, goalMode, dismissedPlan } = entry.draft
  const setGoalMode = (value: boolean) => drafts.update(draftKey, (draft) => ({ ...draft, goalMode: value }))
  const setOptions = (update: (options: CodingAgentOptions) => CodingAgentOptions) => drafts.update(draftKey, (draft) => ({ ...draft, options: update(draft.options) }))
  const setImages = (update: (images: CodingAgentResource[]) => CodingAgentResource[]) => drafts.update(draftKey, (draft) => ({ ...draft, images: update(draft.images) }))
  const setSkillIds = (value: string[]) => drafts.update(draftKey, (draft) => ({ ...draft, skillIds: value }))
  const [modelOpen, setModelOpen] = useState(false), [skillsOpen, setSkillsOpen] = useState(false), [menuHidden, setMenuHidden] = useState(false), [commandIndex, setCommandIndex] = useState(0)
  const [literal, setLiteral] = useState(false)
  const [planSubmission, setPlanSubmission] = useState<'implement' | 'refine'>()
  const [skills, setSkills] = useState<CodingAgentCatalogEntry[]>([])
  const { source_id, generation } = scope
  useEffect(() => { const controller = new AbortController(); void api.catalog({ source_id, generation }, 'skills', directory, controller.signal).then((items) => { if (!controller.signal.aborted) setSkills(items) }).catch((e: Error) => { if (!controller.signal.aborted) onError(e.message) }); return () => controller.abort() }, [api, source_id, generation, directory, onError])
  const [queueAvailable, setQueueAvailable] = useState(false)
  useEffect(() => {
    setQueueAvailable(false)
    if (!loaded) return
    const controller = new AbortController()
    void api.queue({ source_id, generation }, sessionId, undefined, controller.signal).then(() => { if (!controller.signal.aborted) setQueueAvailable(true) }).catch(() => { /* 版本或会话不支持时不声明队列可用，详情区保留具体读取错误。 */ })
    return () => controller.abort()
  }, [api, source_id, generation, sessionId, loaded])
  const picker = useRef<HTMLInputElement>(null)
  const input = useRef<GetRef<typeof Input.TextArea>>(null)
  const focusPlanInput = useRef(false)
  const updateText = (value: string) => { setMenuHidden(false); setCommandIndex(0); setLiteral(false); drafts.update(draftKey, (draft) => ({ ...draft, text: value })) }
  const uploadBusy = useRef(false)
  async function add(files: File[]) {
    if (uploadBusy.current || !loaded) return
    uploadBusy.current = true; setUploading(true)
    try {
      for (const file of files.slice(0, Math.max(0, 8 - drafts.get(draftKey).draft.images.length))) {
        const image = await upload(file)
        setImages((previous) => [...previous, image].slice(0, 8))
      }
    } catch (e) { onError(e instanceof Error ? e.message : String(e)) }
    finally { uploadBusy.current = false; setUploading(false) }
  }
  const displayed = displayExecutionOptions(settings, options)
  const parsed = parseCodingAgentCommand(text)
  const suggestions = menuHidden ? [] : suggestedCodingAgentCommands(text)
  const disabled = !loaded || busy || !!compacting || entry.submitting
  const showPlanDecision = !!planReview && planReview !== dismissedPlan && loaded && !running && !compacting && !goalMode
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
    const submitted = drafts.begin(draftKey)
    if (!submitted) return
    setPlanSubmission(action)
    try {
      // 确认实施在同一个请求中切换模式；修订只发送可见文字并继承当前的 Plan 设置。
      await send('send', {
        input: { text: implementing ? 'Please implement the plan.' : submitted.text },
        options: implementing ? { mode: 'default', model: displayed.model, effort: displayed.effort } : {},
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
  async function applyOptions(value: CodingAgentOptions) {
    await send('settings', { options: submissionExecutionOptions(settings, value) })
    // 原生设置通知驱动显示；只清除已经提交的同名旧草稿选项。
    setOptions((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !(key in value))))
  }
  function choose(name: CodingAgentSlashCommand) { void submit(running ? 'steer' : 'send', false, name) }
  async function exitPlan() {
    if (disabled || running || !drafts.begin(draftKey)) return
    try { await applyOptions({ mode: 'default' }) }
    catch { /* 失败由命令入口展示，保留原生模式。 */ }
    finally { drafts.finish(draftKey) }
  }
  async function submit(action: CodingAgentAction, sendLiteral = false, selectedCommand?: CodingAgentSlashCommand) {
    if (disabled) return
    const command = selectedCommand ? { name: selectedCommand, argument: '', known: true } : !sendLiteral ? parseCodingAgentCommand(text) : undefined
    const creatingGoal = command?.name === 'goal' && !!command.argument || !command && !sendLiteral && goalMode
    if (command && !command.known) { setLiteral(true); return }
    if (command && ((!['plan', 'goal'].includes(command.name) && !!command.argument) || action === 'queue-add')) { onError(t('codingAgent.commandArguments')); return }
    if (command && (command.name === 'plan' || command.name === 'compact') && running) { onError(t('codingAgent.commandIdleOnly')); return }
    if (command?.name === 'plan' && (!planAvailable || !displayed.model)) { onError(t('codingAgent.planUnavailable')); return }
    if ((command?.name === 'goal' || creatingGoal) && (!goalCapability?.available || goal?.available === false || goal?.error)) { onError(goal?.error || goalCapability?.reason || t('codingAgent.goalUnavailable')); return }
    if ((command?.name === 'goal' || creatingGoal) && settings.mode === 'plan' && running) { onError(t('codingAgent.commandIdleOnly')); return }
    if (creatingGoal && action === 'queue-add') { onError(t('codingAgent.commandArguments')); return }
    if (creatingGoal && (!(command?.argument || text).trim() || [...(command?.argument || text).trim()].length > 4000)) { onError(t('codingAgent.goalObjectiveHint')); return }
    const submitted = drafts.begin(draftKey)
    if (!submitted) return
    try {
      if (creatingGoal) {
        if (settings.mode === 'plan') await applyOptions({ mode: 'default' })
        await send('goal-set', { goal: { objective: (command?.argument || submitted.text).trim(), status: 'active' } })
        // 目标接口只接受文字，附件留给后续普通消息，不能当作已提交附件清理。
        drafts.update(draftKey, (draft) => ({ ...draft, text: draft.text === submitted.text ? '' : draft.text, goalMode: false }))
        drafts.finish(draftKey)
      } else if (command && (command.name !== 'plan' || !command.argument)) {
        switch (command.name) {
          case 'plan': await applyOptions({ mode: settings.mode === 'plan' && !goalMode ? 'default' : 'plan' }); setGoalMode(false); break
          case 'goal':
            if (settings.mode === 'plan') await applyOptions({ mode: 'default' })
            setGoalMode(true)
            break
          case 'compact': await send('compact', {}); break
          case 'skills': setSkillsOpen(true); break
          case 'mcp': openDetails('mcp'); break
        }
        // 命令不消费图片或 Skill，也不清除等待期间的新编辑。
        drafts.update(draftKey, (draft) => ({ ...draft, text: draft.text === submitted.text ? '' : draft.text }))
        drafts.finish(draftKey)
      } else {
        await send(action, { input: { text: command?.name === 'plan' ? command.argument : submitted.text, resource_ids: submitted.images.map((i) => i.id), skill_ids: submitted.skillIds }, options: action === 'send' ? submissionExecutionOptions(settings, { ...submitted.options, ...(command?.name === 'plan' ? { mode: 'plan' } : {}) }) : undefined, turn_id: turnId })
        if (command?.name === 'plan') setGoalMode(false)
        drafts.finish(draftKey, submitted, action === 'send')
      }
      setLiteral(false); setMenuHidden(true)
    } catch { drafts.finish(draftKey) }
  }
  const enabled = !disabled && !uploading && (text.trim().length > 0 || !goalMode && images.length > 0)
  return <div className={styles.composer}>
    <CodingAgentGoalPanel state={goal} activeTurnId={running && settings.mode !== 'plan' ? turnId : undefined} disabled={disabled || !goalCapability?.available} send={send} retry={retry} />
    {showPlanDecision ? <CodingAgentPlanDecision disabled={disabled || uploading} submitting={planSubmission} canImplement={!!displayed.model}
      text={text} onTextChange={updateText} implement={() => void submitPlanDecision('implement')} refine={() => void submitPlanDecision('refine')}
      dismiss={() => { focusPlanInput.current = true; dismissPlan() }} /> : <div className={styles.surface}>
    {!!suggestions.length && <div className={controls['slash-menu']} role="listbox" id="coding-agent-commands" aria-label={t('codingAgent.commands')}>
      {suggestions.map((name, index) => <button type="button" disabled={disabled} id={`coding-command-${name}`} role="option" aria-selected={index === commandIndex} key={name} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(name)}><strong>/{name}</strong><small>{t(`codingAgent.command_${name}`)}</small></button>)}
    </div>}
    <Input.TextArea ref={input} variant="borderless" value={text} onChange={(e) => updateText(e.target.value)} placeholder={t(goalMode ? 'codingAgent.goalPlaceholder' : settings.mode === 'plan' ? 'codingAgent.planPlaceholder' : 'codingAgent.placeholder')} autoSize={{ minRows: 3, maxRows: 10 }} maxLength={128 * 1024} disabled={!loaded}
      aria-controls={suggestions.length ? 'coding-agent-commands' : undefined} aria-activedescendant={suggestions[commandIndex] ? `coding-command-${suggestions[commandIndex]}` : undefined}
      onPaste={(e) => { const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/')); if (files.length) { e.preventDefault(); void add(files) } }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === 'Escape') { setMenuHidden(true); return }
        if (suggestions.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); setCommandIndex((index) => (index + (e.key === 'ArrowDown' ? 1 : suggestions.length - 1)) % suggestions.length); return }
        const suggestion = suggestions[commandIndex]
        if (suggestion && e.key === 'Tab' && !e.shiftKey) {
          e.preventDefault()
          if (enabled) choose(suggestion)
          return
        }
        if (e.key !== 'Enter' || e.shiftKey) return
        e.preventDefault()
        if (!enabled || e.repeat) return
        if (suggestion && !e.ctrlKey && !e.metaKey) choose(suggestion)
        else void submit(running ? 'steer' : 'send')
      }} />
    {literal && <Alert type="info" title={t('codingAgent.unknownCommand')} action={<Button size="small" disabled={!enabled} onClick={() => void submit(running ? 'steer' : 'send', true)}>{t('codingAgent.sendLiteral')}</Button>} />}
    {goalMode && (images.length > 0 || skillIds.length > 0) && <small className={controls['goal-input-hint']}>{t('codingAgent.goalTextOnlyHint')}</small>}
    <div className={styles.attachments}>{images.map((image) => <Tag key={image.id} closable onClose={() => setImages((items) => items.filter((i) => i.id !== image.id))}>{image.name}</Tag>)}{skillIds.map((id) => <Tag key={id} closable onClose={() => setSkillIds(skillIds.filter((value) => value !== id))}>{skills.find((skill) => skill.id === id)?.name ?? 'Skill'}</Tag>)}</div>
    <div className={styles['composer-actions']}>
      <input ref={picker} type="file" accept="image/png,image/jpeg" multiple hidden onChange={(e) => { void add([...e.target.files ?? []]); e.target.value = '' }} />
      <div className={controls['footer-side']}>
        <Modal open={skillsOpen} rootClassName={modalSurfaceStyles.root} onCancel={() => setSkillsOpen(false)} title="Skills" onOk={() => setSkillsOpen(false)}><SelectControl mode="multiple" aria-label="Skills" className={styles.recent} value={skillIds} options={skills.filter((s) => s.enabled).map((s) => ({ value: s.id, label: s.name }))} onChange={(ids) => setSkillIds(ids.slice(0, 16))} /></Modal>
        <Dropdown trigger={['click']} classNames={{ root: contextActionMenuPopupClassName }} menu={{ items: [{ key: 'image', label: t('codingAgent.image'), disabled: disabled || uploading }, { key: 'skills', label: 'Skills', disabled }], onClick: ({ key }) => key === 'image' ? picker.current?.click() : setSkillsOpen(true) }}><Button type="text" className={styles.add} aria-label={t('codingAgent.addContent')} loading={uploading} icon={<Plus size={18} />} /></Dropdown>
        <CodingAgentApprovalMenu access={settings.access} context={context} disabled={disabled} fullAccessEnabled={fullAccessEnabled} apply={applyOptions} />
        {(goalMode || settings.mode === 'plan') && <CodingAgentModeChip mode={goalMode ? 'goal' : 'plan'} disabled={disabled || !goalMode && running} clear={() => { if (goalMode) setGoalMode(false); else void exitPlan(); input.current?.focus({ preventScroll: true }) }} />}
      </div>
      <div className={controls['footer-side']}>
        <CodingAgentContextUsage usage={usage} compacting={compacting} />
        <CodingAgentModelPicker value={displayed} models={models} disabled={disabled} open={modelOpen} onOpenChange={setModelOpen} apply={applyOptions} />
        {running && <Button danger aria-label={t('codingAgent.stop')} icon={<Square size={13} />} onClick={() => { void send('interrupt', { turn_id: turnId }).catch(() => undefined) }} />}
        {running && <Button disabled={!enabled || !queueAvailable || !!parsed || !!goalMode} title={!queueAvailable ? t('codingAgent.queueUnavailable') : t('codingAgent.nativeNextTurn')} onClick={() => void submit('queue-add')}>{t('codingAgent.queue')}</Button>}
        <Button type="primary" shape="circle" className={styles.send} aria-label={t(running ? 'codingAgent.steer' : 'codingAgent.send')} icon={<ArrowUp size={18} />} loading={entry.submitting} disabled={!enabled} onClick={() => void submit(running ? 'steer' : 'send')} />
      </div>
    </div>
    </div>}
  </div>
}
