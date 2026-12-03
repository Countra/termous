import { bindAnalysisGateway } from '#entities/screen-analysis'
import type { WorkflowGateway, WorkflowExchangeGateway } from '#entities/desktop-workflow'
import type { WorkflowFileBridge } from '#common/contracts'
import { WorkflowExchangeController } from '../exchange/WorkflowExchangeController'
import { newDefinition } from '../steps'
import { applyWindowSelection, legacyWindowScope, rememberedWindows } from '../windows'
import { sessionTarget } from '../target'
import { prepareWorkflowForeground, WorkflowExecution } from './WorkflowExecution'
import { workflowFailure, type WorkflowActions, type WorkflowEnvironment, type WorkflowState, type WorkflowSurfaceModel } from './types'
import type { WorkflowMediaGateway } from './types'
import { readWorkflowLayoutPreferences, saveWorkflowLayoutPreferences } from './workflowLayoutPreferences'

export class WorkflowController {
  private state: WorkflowState = { dirty: false, view: 'scripts', busy: false,
    presentation: { propertiesVisible: true, ...readWorkflowLayoutPreferences(), queries: { scripts: '', runs: '' }, runFilter: 'all' } }
  private data: Pick<WorkflowSurfaceModel, 'scripts' | 'runs' | 'loading' | 'dataError'> = { scripts: [], runs: [], loading: true }
  private environment: WorkflowEnvironment = { sessions: [], profiles: [] }
  private listeners = new Set<() => void>()
  private snapshot: WorkflowSurfaceModel
  private serial = 0
  private edits = 0
  private scriptRequest?: AbortController
  private mediaTasks = new Set<Promise<unknown>>()
  readonly execution: WorkflowExecution
  readonly media: WorkflowMediaGateway
  readonly exchange: WorkflowExchangeController
  reload = () => {}
  onViewDesktop: (id: string) => void | Promise<void> = () => {}
  runtimeStatus?: WorkflowMediaGateway['runtimeStatus']
  warmupRuntime?: WorkflowMediaGateway['warmupRuntime']
  onRuntimeSettings?: () => Promise<void>

  constructor(private readonly gateway: WorkflowGateway, exchangeGateway?: WorkflowExchangeGateway, files?: WorkflowFileBridge) {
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
          description: value.script.description, tags: value.script.tags ?? [], definition: value.version.definition }, dirty: false, selected: undefined, versions: undefined })
      },
    })
    this.state.exchange = this.exchange.getSnapshot()
    // 原生类字段先于参数属性赋值；在构造函数内绑定，避免捕获未初始化的 gateway。
    this.media = {
      elements: gateway.elements,
      importAsset: (...args) => this.exchange.asset(...args),
      runtimeStatus: async () => this.runtimeStatus?.() ?? {},
      warmupRuntime: async () => { await this.warmupRuntime?.() },
      openRuntimeSettings: async () => { await this.onRuntimeSettings?.() },
      ...bindAnalysisGateway(gateway),
      ocrDefaults: (...args) => this.gateway.ocrDefaults(...args), previewOCR: (...args) => this.gateway.previewOCR(...args), ocrReport: (...args) => this.gateway.ocrReport(...args),
      openPreview: (...args) => this.gateway.openPreview(...args), closePreview: id => this.gateway.closePreview(id),
      restorePreviewWindow: gateway.restorePreviewWindow?.bind(gateway),
      executePreviewStep: gateway.executePreviewStep && (async (id, input, signal) => {
        signal?.throwIfAborted()
        if (input.step.kind === 'window.activate') await prepareWorkflowForeground()
        signal?.throwIfAborted()
        return gateway.executePreviewStep!(id, input, signal)
      }),
      capture: (...args) => this.gateway.capture(...args), windowPoint: this.gateway.windowPoint?.bind(this.gateway), match: (...args) => this.gateway.match(...args), asset: (...args) => this.gateway.asset(...args),
      upload: blob => {
        const task = this.gateway.upload(blob); this.trackMediaTask(task)
        return task
      },
    }
    this.execution = new WorkflowExecution(gateway, run => { this.showRun(run.id); this.reload() })
    this.execution.subscribe(() => this.publish())
    this.snapshot = this.project()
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
  private update(patch: Partial<WorkflowState>) { this.state = { ...this.state, ...patch }; this.publish() }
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

  readonly actions: WorkflowActions = {
    exchange: command => this.exchange.dispatch(command),
    create: name => {
      if (this.state.busy) return
      this.serial++
      this.update({ view: 'scripts', draft: { editingID: crypto.randomUUID(), name, description: '', tags: [], definition: newDefinition() },
        dirty: true, selected: undefined, versions: undefined, presentation: { ...this.state.presentation, foldedSteps: [] } })
    },
    load: async id => {
      const { busy, loadingScriptID } = this.state
      if ((busy && !loadingScriptID) || loadingScriptID === id) return false
      this.scriptRequest?.abort()
      const request = new AbortController()
      this.scriptRequest = request
      this.serial++
      this.update({ busy: true, loadingScriptID: id })
      try {
        const value = await this.gateway.get(id, request.signal)
        if (request.signal.aborted) return false
        const draft = { editingID: crypto.randomUUID(), script: value.script, name: value.script.name,
          description: value.script.description, tags: value.script.tags ?? [], definition: value.version.definition }
        this.scriptRequest = undefined
        this.update({ view: 'scripts', draft,
          busy: false, loadingScriptID: undefined, dirty: false, selected: undefined, versions: undefined,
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
    },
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
        const script = await this.gateway.save(draft.script?.id, { expected_revision: draft.script?.revision ?? 0,
          name: draft.name, description: draft.description, tags: draft.tags, definition: draft.definition })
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
    history: async () => { if (this.state.draft?.script) await this.work(async () => this.update({ versions: await this.gateway.versions(this.state.draft!.script!.id) })) },
    closeHistory: () => this.update({ versions: undefined }),
    restore: async number => {
      const script = this.state.draft?.script
      if (!script) return
      let restored = false
      await this.work(async () => { await this.gateway.restore(script.id, number, script.revision); this.update({ versions: undefined }); this.reload(); restored = true })
      if (restored) await this.actions.load(script.id)
    },
    remove: async () => {
      const script = this.state.draft?.script
      if (!script) return
      if (this.state.busy) return
      this.update({ busy: true })
      try { await this.gateway.remove(script.id, script.revision); this.update({ draft: undefined, dirty: false, versions: undefined }); this.reload() }
      catch (reason) { this.update({ notice: { id: crypto.randomUUID(), kind: 'error', error: workflowFailure(reason) } }); throw reason }
      finally { this.update({ busy: false }) }
    },
    copy: name => {
      if (this.state.draft && !this.state.busy) this.update({ draft: { ...structuredClone(this.state.draft), editingID: crypto.randomUUID(), script: undefined, name }, dirty: true, versions: undefined })
    },
    openRun: debug => {
      const draft = this.state.draft
      if (!draft?.script || this.state.dirty || this.state.busy || this.execution.getSnapshot().launch) return
      const target = this.snapshot.target
      this.update({ chosenTarget: target })
      this.execution.open(draft.script, draft.definition, target, debug, rememberedWindows(this.state)?.[legacyWindowScope])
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
      // 主窗口统一落盘，独立窗口沿用已有命令回传，避免两端分别保存旧快照。
      saveWorkflowLayoutPreferences(previous, presentation)
      this.update({ presentation })
    },
  }
  activate() { this.exchange.activate() }
  dispose() { this.serial++; this.scriptRequest?.abort(); this.exchange.dispose(); this.execution.dispose() }
}
