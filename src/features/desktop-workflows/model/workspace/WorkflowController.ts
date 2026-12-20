import { TermousApiError } from '#shared/api'
import { bindAnalysisGateway } from '#entities/screen-analysis'
import type { WorkflowGateway, WorkflowExchangeGateway } from '#entities/desktop-workflow'
import type { WorkflowFileBridge } from '#common/contracts'
import { WorkflowExchangeController } from '../exchange/WorkflowExchangeController'
import { WorkflowHistoryController } from '../history/WorkflowHistoryController'
import { newDefinition } from '../steps'
import { applyWindowSelection, legacyWindowScope, rememberedWindows } from '../windows'
import { sessionTarget } from '../target'
import { prepareWorkflowForeground, WorkflowExecution } from './WorkflowExecution'
import { workflowFailure, type WorkflowActions, type WorkflowEnvironment, type WorkflowState, type WorkflowSurfaceModel } from './types'
import type { TrialHold, WorkflowMediaGateway } from './types'
import { readWorkflowLayoutPreferences, saveWorkflowLayoutPreferences } from './workflowLayoutPreferences'

// 草稿修改和另存都会生成新对象。仅原草稿重试（含重连）复用请求号，不缓存表单或凭据。
const remoteSaveRequests = new WeakMap<NonNullable<WorkflowState['draft']>, string>()

export class WorkflowController {
  private state: WorkflowState = { dirty: false, view: 'scripts', busy: false,
    presentation: { propertiesVisible: true, queries: { scripts: '', runs: '' }, runFilter: 'all' } }
  private data: Pick<WorkflowSurfaceModel, 'scripts' | 'runs' | 'loading' | 'dataError' | 'catalogStatus'> = { scripts: [], runs: [], loading: true }
  private environment: WorkflowEnvironment = { sessions: [], profiles: [] }
  private listeners = new Set<() => void>()
  private snapshot: WorkflowSurfaceModel
  private serial = 0
  private edits = 0
  private held?: TrialHold & { id: string }
  private executing = false
  private scriptRequest?: AbortController
  private mediaTasks = new Set<Promise<unknown>>()
  readonly execution: WorkflowExecution
  readonly media: WorkflowMediaGateway
  readonly exchange: WorkflowExchangeController
  private readonly history: WorkflowHistoryController
  reload = () => {}
  onViewDesktop: (id: string) => void | Promise<void> = () => {}
  runtimeStatus?: WorkflowMediaGateway['runtimeStatus']
  warmupRuntime?: WorkflowMediaGateway['warmupRuntime']
  onRuntimeSettings?: () => Promise<void>

  constructor(private readonly gateway: WorkflowGateway, exchangeGateway?: WorkflowExchangeGateway, files?: WorkflowFileBridge) {
    if (!gateway.remote) Object.assign(this.state.presentation, readWorkflowLayoutPreferences())
    this.history = new WorkflowHistoryController(gateway, history => this.update({ history }))
    this.exchange = new WorkflowExchangeController(exchangeGateway, files, gateway, {
      context: () => ({ draft: this.state.draft, dirty: this.state.dirty, token: `${this.serial}:${this.edits}:${this.state.draft?.editingID}` }),
      changed: exchange => this.update({ exchange }),
      committed: async (receipt, context) => {
        this.reload()
        if (this.state.busy || context.token !== `${this.serial}:${this.edits}:${this.state.draft?.editingID}`) return
        const value = await gateway.get(receipt.script.id)
        if (context.token !== `${this.serial}:${this.edits}:${this.state.draft?.editingID}`) return
        this.serial++
        this.update({ view: 'scripts', draft: { editingID: crypto.randomUUID(), script: value.script, name: value.script.name,
          description: value.script.description, tags: value.script.tags ?? [], definition: value.version.definition }, dirty: false, selected: undefined })
      },
    })
    this.state.exchange = this.exchange.getSnapshot()
    // 原生类字段先于参数属性赋值；在构造函数内绑定，避免捕获未初始化的 gateway。
    this.media = {
      isTrialHeld: request => this.held?.request === request && this.held.until > Date.now(),
      elements: gateway.elements,
      importAsset: (...args) => this.exchange.asset(...args),
      runtimeStatus: async () => this.runtimeStatus?.() ?? {},
      warmupRuntime: async () => { await this.warmupRuntime?.() },
      openRuntimeSettings: async () => { await this.onRuntimeSettings?.() },
      ...bindAnalysisGateway(gateway),
      ocrDefaults: (...args) => this.gateway.ocrDefaults(...args), previewOCR: (...args) => this.gateway.previewOCR(...args), ocrReport: (...args) => this.gateway.ocrReport(...args),
      openPreview: (...args) => this.gateway.openPreview(...args), closePreview: id => {
        if (this.held?.id === id) this.held = undefined
        return this.gateway.closePreview(id)
      },
      restorePreviewWindow: gateway.restorePreviewWindow?.bind(gateway),
      executePreviewStep: gateway.executePreviewStep && (async (id, input, signal) => {
        signal?.throwIfAborted()
        if (this.executing || this.execution.getSnapshot().launch) throw new TermousApiError('试运行忙', 'desktop_workflow_busy', 409)
        this.executing = true
        try {
          if (!gateway.remote && 'step' in input && input.step.kind === 'window.activate') await prepareWorkflowForeground()
          signal?.throwIfAborted()
          const result = await gateway.executePreviewStep!(id, input, signal)
          if (!signal?.aborted && result.state === 'accepted' && result.hold_ms && result.hold_ms > 0) {
            this.held = { id, request: input.client_request_id, ms: result.hold_ms, until: Date.now() + result.hold_ms }
          } else if (this.held?.id === id) this.held = undefined
          return result
        } finally { this.executing = false }
      }),
      capture: (...args) => this.gateway.capture(...args), windowPoint: this.gateway.windowPoint?.bind(this.gateway), match: (...args) => this.gateway.match(...args), asset: (...args) => this.gateway.asset(...args),
      upload: blob => {
        const task = this.gateway.upload(blob); this.trackMediaTask(task)
        return task
      },
    }
    this.execution = new WorkflowExecution(gateway, run => { this.showRun(run.id); this.reload() }, () => this.releaseTrial())
    this.execution.subscribe(() => this.publish())
    this.snapshot = this.project()
  }
  transferableTrial(id: string): TrialHold | undefined {
    if (this.executing || this.held?.id !== id || this.held.until <= Date.now()) return
    const { request, ms, until } = this.held
    return { request, ms, until }
  }
  private async releaseTrial() {
    if (this.executing) throw new TermousApiError('试运行忙', 'desktop_workflow_busy', 409)
    const previous = this.held
    if (!previous || previous.until <= Date.now()) return
    this.executing = true
    try {
      const result = await this.gateway.executePreviewStep?.(previous.id, { client_request_id: crypto.randomUUID(), release: previous.request })
      if (result?.state !== 'released') throw new TermousApiError('归还控制失败', 'desktop_cleanup_uncertain', 409)
      if (previous === this.held) this.held = undefined
    } finally { this.executing = false }
  }
  readonly trackMediaTask = (task: Promise<unknown>) => {
    this.mediaTasks.add(task)
    void task.then(() => this.mediaTasks.delete(task), () => this.mediaTasks.delete(task))
  }
  async settleMedia() { while (this.mediaTasks.size) await Promise.allSettled([...this.mediaTasks]) }
  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  readonly getSnapshot = () => this.snapshot
  private project(): WorkflowSurfaceModel {
    return { state: this.state, ...this.data, environment: this.environment, execution: this.execution.getSnapshot(),
      target: this.state.chosenTarget ?? sessionTarget(this.environment.sessions, this.environment.activeSessionId), actions: this.actions }
  }
  private publish() { this.snapshot = this.project(); for (const listener of this.listeners) listener() }
  private update(patch: Partial<WorkflowState>) {
    this.state = { ...this.state, ...patch }
    const { history, draft, view, loadingScriptID } = this.state
    if (history && (draft?.editingID !== history.editingID || view !== 'scripts' || (loadingScriptID && loadingScriptID !== history.scriptID))) {
      this.history.close()
      return
    }
    this.publish()
  }
  restoreRemoteDraft(draft: WorkflowState['draft']) {
    if (!this.gateway.remote?.manage || !draft || this.state.draft) return
    this.update({ draft, dirty: true })
  }
  configure(environment: WorkflowEnvironment, data: typeof this.data) {
    this.environment = environment; this.execution.environment = environment; this.data = data; this.publish()
  }
  private async work(action: () => Promise<void>) {
    if (this.state.busy) return
    this.update({ busy: true })
    try { await action() } catch (reason) { this.update({ notice: { id: crypto.randomUUID(), kind: 'error', error: workflowFailure(reason) } }) }
    finally { this.update({ busy: false }) }
  }

  private showRun(selectedRun = this.state.selectedRun) {
    const request = this.scriptRequest
    if (request) {
      this.scriptRequest = undefined
      request.abort()
      this.update({ selectedRun, view: 'runs', busy: false, loadingScriptID: undefined })
    } else {
      this.update({ selectedRun, view: 'runs' })
    }
  }

  private async loadScript(id: string, canApply?: () => boolean) {
    const { busy, loadingScriptID } = this.state
    if ((busy && !loadingScriptID) || loadingScriptID === id || canApply?.() === false) return false
    this.scriptRequest?.abort()
    const request = new AbortController()
    this.scriptRequest = request
    this.serial++
    this.update({ busy: true, loadingScriptID: id })
    try {
      const value = await this.gateway.get(id, request.signal)
      if (request.signal.aborted || canApply?.() === false) return false
      const draft = { editingID: crypto.randomUUID(), script: value.script, name: value.script.name,
        description: value.script.description, tags: value.script.tags ?? [], definition: value.version.definition }
      this.scriptRequest = undefined
      this.update({ view: 'scripts', draft,
        busy: false, loadingScriptID: undefined, dirty: false, selected: undefined,
        presentation: { ...this.state.presentation, foldedSteps: [] } })
      return true
    } catch (reason) {
      if (!request.signal.aborted) this.update({ notice: { id: crypto.randomUUID(), kind: 'error', error: workflowFailure(reason) } })
      return false
    } finally {
      if (this.scriptRequest === request) {
        this.scriptRequest = undefined
        this.update({ busy: false, loadingScriptID: undefined })
      }
    }
  }

  readonly actions: WorkflowActions = {
    exchange: command => this.exchange.dispatch(command),
    create: name => {
      if (this.state.busy) return
      this.serial++
      this.update({ view: 'scripts', draft: { editingID: crypto.randomUUID(), name, description: '', tags: [], definition: newDefinition() },
        dirty: true, selected: undefined, presentation: { ...this.state.presentation, foldedSteps: [] } })
    },
    load: id => this.loadScript(id),
    change: patch => {
      if (!this.state.draft) return
      this.edits++; this.update({ draft: { ...this.state.draft, ...patch }, dirty: true })
    },
    selectStep: selected => this.update({ selected }),
    target: target => { this.update({ chosenTarget: target }); this.execution.change({ target }) },
    windowSelection: selection => {
      const patch = applyWindowSelection(this.state, selection)
      if (!patch) return
      if (patch.draft) this.edits++
      this.update(patch)
    },
    view: view => { if (view === 'runs') this.showRun(); else this.update({ view }) },
    showRun: selectedRun => this.showRun(selectedRun),
    save: async () => {
      const draft = this.state.draft
      if (!draft) return
      const edits = this.edits
      await this.work(async () => {
        const input = { expected_revision: draft.script?.revision ?? 0,
          name: draft.name, description: draft.description, tags: draft.tags, definition: draft.definition }
        const requestID = this.gateway.remote ? remoteSaveRequests.get(draft) ?? crypto.randomUUID() : undefined
        if (requestID) remoteSaveRequests.set(draft, requestID)
        const script = requestID ? await this.gateway.save(draft.script?.id, input, requestID) : await this.gateway.save(draft.script?.id, input)
        // 保存期间模板上传仍可能完成，只更新版本信息，保留之后的草稿修改。
        if (this.state.draft?.editingID === draft.editingID) this.update({ draft: { ...this.state.draft, script }, dirty: this.edits !== edits })
        this.reload()
      })
    },
    validate: async () => {
      const draft = this.state.draft
      if (draft) await this.work(async () => {
        const diagnostics = await this.gateway.validate(draft.definition)
        this.update({ notice: { id: crypto.randomUUID(), kind: 'validation', editor: draft.editingID, diagnostics } })
      })
    },
    history: async () => {
      const { draft, busy, view } = this.state
      if (draft?.script && !busy && view === 'scripts') await this.history.open(draft.editingID, draft.script)
    },
    historyCommand: async command => {
      const { history, busy } = this.state
      if (!history || busy && command.kind !== 'close') return
      const edits = this.edits
      await this.history.dispatch(command, async () => {
        this.reload()
        // 重载期间也可能有模板上传结果写回草稿，应用读取结果前再次确认归属和编辑次数。
        return this.loadScript(history.scriptID, () => this.state.history?.id === history.id &&
          this.state.draft?.editingID === history.editingID && this.edits === edits)
      })
    },
    remove: async () => {
      const script = this.state.draft?.script
      if (!script) return
      if (this.state.busy) return
      this.update({ busy: true })
      try { await this.gateway.remove(script.id, script.revision); this.update({ draft: undefined, dirty: false }); this.reload() }
      catch (reason) { this.update({ notice: { id: crypto.randomUUID(), kind: 'error', error: workflowFailure(reason) } }); throw reason }
      finally { this.update({ busy: false }) }
    },
    copy: name => {
      if (this.state.draft && !this.state.busy) this.update({ draft: { ...structuredClone(this.state.draft), editingID: crypto.randomUUID(), script: undefined, name }, dirty: true })
    },
    openRun: debug => {
      const draft = this.state.draft
      if (!draft?.script || this.state.dirty || this.state.busy || this.execution.getSnapshot().launch) return
      const open = () => {
        if (draft !== this.state.draft || !draft.script || this.state.view !== 'scripts') return
        const target = this.snapshot.target
        this.update({ chosenTarget: target })
        this.execution.open(draft.script, draft.definition, target, debug, rememberedWindows(this.state)?.[legacyWindowScope])
      }
      // 远控弹窗会立即预检目标。先归还自己的试跑，避免被判为另一任务占用。
      if (this.executing || (this.gateway.remote && this.held)) {
        const serial = this.serial
        void this.work(async () => {
          await this.releaseTrial()
          if (serial === this.serial) open()
        })
      } else open()
    },
    closeRun: () => this.execution.close(),
    changeRun: patch => this.execution.change(patch),
    start: () => this.execution.start(),
    control: action => this.execution.control(action),
    refresh: () => this.reload(),
    refreshReport: () => this.execution.refreshReport(true),
    viewDesktop: async id => { try { await this.onViewDesktop(id) } catch (reason) { this.execution.reportError(reason) } },
    dismissNotice: id => { if (this.state.notice?.id === id) this.update({ notice: undefined }) },
    presentation: patch => {
      const previous = this.state.presentation
      const presentation = { ...previous, ...patch }
      // 本机布局由主窗口统一落盘。远控编辑器和执行记录只在当前连接内共享偏好。
      if (!this.gateway.remote) saveWorkflowLayoutPreferences(previous, presentation)
      this.update({ presentation })
    },
  }
  activate() { this.exchange.activate() }
  dispose() { this.serial++; this.scriptRequest?.abort(); this.history.close(); this.exchange.dispose(); this.execution.dispose() }
}
