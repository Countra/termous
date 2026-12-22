import type { Definition, Run, Script, WorkflowGateway } from '#entities/desktop-workflow'
import { getTermousBridge } from '#shared/bridge'
import { isTargetAvailable, type WorkflowTarget } from '../target'
import { wasRequestRejected } from '../messages'
import { elementRunRequirements } from '../elements/steps'
import { hasWindowActivation, requiredWindows } from '../windows'
import { hostDesktopTargetKey, type HostDesktopTarget } from '#common/contracts'
import { workflowFailure, type WorkflowEnvironment, type WorkflowExecutionState, type WorkflowLaunch } from './types'

export class WorkflowExecution {
  private state: WorkflowExecutionState = { report: { busy: false, loading: false } }
  private listeners = new Set<() => void>()
  private pending = new Map<string, string>()
  private request?: AbortController
  private definitionRequest?: { id: string; script: string; version: number; controller: AbortController }
  private reportID?: string
  private reportActive = false
  private reportInvalidated = false
  private controlling = false
  private launchSerial = 0
  private recentWindows?: { script: string; version: number; targets: Record<string, HostDesktopTarget> }
  environment: WorkflowEnvironment = { sessions: [], profiles: [] }
  constructor(private readonly gateway: WorkflowGateway, private readonly started: (run: Run) => void, private readonly beforeStart?: () => Promise<void>) {}
  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  readonly getSnapshot = () => this.state
  private update(patch: Partial<WorkflowExecutionState>) { this.state = { ...this.state, ...patch }; for (const listener of this.listeners) listener() }

  open(script: Script, definition: Definition, target: WorkflowTarget, debug: boolean, legacyWindow?: HostDesktopTarget) {
    this.launchSerial++
    if (definition.schema_version >= 6) {
      if (target.mode !== 'host' || target.host?.host.kind !== 'screen') target = { mode: 'host' }
    } else if (elementRunRequirements(definition.steps).window) target = legacyWindow && definition.schema_version < 5
      ? { mode: 'host', id: hostDesktopTargetKey(legacyWindow), host: legacyWindow } : { mode: 'host' }
    this.update({ launch: { script, definition, target, debug, takeover: false, keep: true, busy: false,
      preferredWindows: this.recentWindows?.script === script.id && this.recentWindows.version === script.revision ? this.recentWindows.targets : undefined,
      parameters: Object.fromEntries(definition.parameters.map(parameter => [parameter.id, parameter.sensitive ? '' : parameter.default ?? (parameter.type === 'boolean' ? false : parameter.type === 'number' ? 0 : '')])) } })
  }
  close = () => { if (!this.state.launch?.busy) { this.launchSerial++; this.update({ launch: undefined }) } }
  change = (patch: Partial<Pick<WorkflowLaunch, 'takeover' | 'keep' | 'parameters' | 'target' | 'windowTargets'>>) => {
    const launch = this.state.launch
    if (!launch || launch.busy || launch.request) return
    this.update({ launch: { ...launch, ...patch, ...(patch.target ? { takeover: false } : {}) } })
  }
  start = async () => {
    let launch = this.state.launch
    if (!launch || launch.busy) return
    if (!launch.request) {
      const requirements = elementRunRequirements(launch.definition.steps)
      if (launch.definition.schema_version === 5) {
        const scopes = requiredWindows(launch.definition)
        const targets = launch.windowTargets ?? []
        if (!scopes.length || targets.length !== scopes.length || !scopes.every(({ step }) => targets.some(window => window.scope_id === step.id))) return
      } else if (launch.definition.schema_version >= 6) {
        if (launch.target.host?.host.kind !== 'screen' || requiredWindows(launch.definition).some(group => !group.step.window_rule) ||
          !isTargetAvailable(launch.target, this.environment.sessions, this.environment.profiles, this.environment.hostSources)) return
      } else if (requirements.window) {
        if (requirements.conflictingStep || launch.target.host?.host.kind !== 'window' || launch.takeover) return
      } else if (!isTargetAvailable(launch.target, this.environment.sessions, this.environment.profiles, this.environment.hostSources)) return
    }
    const serial = this.launchSerial
    const receipt = this.gateway.remote && launch.request
    const { target, script } = launch
    launch = { ...launch, busy: true, error: undefined, request: launch.request ?? {
      script_id: script.id, version: script.revision, parameters: launch.parameters, takeover: target.mode === 'host' && launch.takeover,
      ...(!this.gateway.remote && target.mode !== 'host' && launch.definition.schema_version < 5 ? { interactive: true } : {}),
      keep_connection: launch.keep, debug: launch.debug, request_id: crypto.randomUUID(),
      ...(launch.definition.schema_version === 5 ? { window_targets: launch.windowTargets }
        : target.mode === 'host' ? { target: target.host } : target.mode === 'session' ? { session_id: target.id, connection_generation: target.connectionGeneration } : { profile_id: target.id }),
    } }
    this.update({ launch })
    let submitted = !!receipt
    try {
      if (!receipt) await this.beforeStart?.()
      if (serial !== this.launchSerial) return
      if (!this.gateway.remote && hasWindowActivation(launch.definition.steps)) await prepareWorkflowForeground()
      // 已送达的远控启动不能重放，重新确认只查询原请求的回执。
      submitted = true
      const run = receipt ? await this.gateway.remote!.receipt(receipt.request_id) : await this.gateway.start(launch.request!)
      if (this.launchSerial !== serial) return
      if (launch.windowTargets) this.recentWindows = {
        script: script.id, version: script.revision,
        targets: Object.fromEntries(launch.windowTargets.map(item => [item.scope_id, item.target])),
      }
      this.update({ launch: undefined }); this.launchSerial++; this.started(run)
    } catch (reason) {
      const rejected = !submitted || !receipt && wasRequestRejected(reason)
      if (this.launchSerial === serial) this.update({ launch: { ...launch, busy: false, error: workflowFailure(reason), request: rejected ? undefined : launch.request } })
    }
  }
  selectReport(id: string | undefined, active: boolean) {
    const changed = id !== this.reportID
    if (!changed && active && this.gateway.remote && this.state.report.loading && this.request && !this.request.signal.aborted) {
      this.reportInvalidated = true
      return
    }
    this.reportInvalidated = false
    if (changed || (!active && this.state.report.definition?.status === 'loading')) {
      this.definitionRequest?.controller.abort()
      this.definitionRequest = undefined
    }
    if (changed) {
      this.update({ report: { busy: this.controlling, loading: false } })
    }
    this.reportID = id; this.reportActive = active
    void this.refreshReport()
  }
  readonly refreshReport = async (retryDefinition = false) => {
    this.request?.abort()
    const id = this.reportID
    if (!id || !this.reportActive) {
      this.request = undefined
      this.update({ report: { ...this.state.report, loading: false, ...(!id ? { value: undefined } : {}) } }); return
    }
    const controller = new AbortController(); this.request = controller
    this.update({ report: { ...this.state.report, loading: true, error: undefined } })
    try {
      const value = await this.gateway.run(id, controller.signal)
      if (!controller.signal.aborted) {
        this.update({ report: { ...this.state.report, value, error: undefined, loading: false } })
        void this.loadDefinition(value.run, retryDefinition)
      }
    } catch (reason) {
      if (controller.signal.aborted) return
      const error = workflowFailure(reason)
      if (this.gateway.remote && ['remote_resource_forbidden', 'remote_resource_changed', 'remote_stale', 'desktop_workflow_not_found'].includes(error.code ?? '')) {
        this.definitionRequest?.controller.abort()
        this.definitionRequest = undefined
        this.update({ report: { busy: this.controlling, loading: false, error } })
      } else this.update({ report: { ...this.state.report, error, loading: false } })
    }
    if (!controller.signal.aborted && this.reportInvalidated) {
      this.reportInvalidated = false
      void this.refreshReport()
    }
  }
  private async loadDefinition(run: Run, retry: boolean) {
    if (this.gateway.remote && !this.gateway.remote.manage) return
    const previous = this.definitionRequest
    const status = this.state.report.definition?.status
    if (previous?.id === run.id && previous.script === run.script_id && previous.version === run.version
      && !(retry && (status === 'failed' || status === 'unavailable'))) return
    previous?.controller.abort()
    const request = { id: run.id, script: run.script_id, version: run.version, controller: new AbortController() }
    this.definitionRequest = request
    this.update({ report: { ...this.state.report, definition: { runID: run.id, status: 'loading' } } })
    try {
      // 通过运行记录读取固定定义，即使该版本已从流程历史移除。
      const definition = await this.gateway.runDefinition(run.id, request.controller.signal)
      if (this.definitionRequest === request && this.reportID === run.id) this.update({ report: { ...this.state.report,
        definition: { runID: run.id, status: definition ? 'ready' : 'unavailable', value: definition } } })
    } catch (reason) {
      const status = workflowFailure(reason).status === 404 ? 'unavailable' : 'failed'
      if (this.definitionRequest === request && this.reportID === run.id) this.update({ report: { ...this.state.report, definition: { runID: run.id, status } } })
    }
  }
  control = async (action: 'pause' | 'resume' | 'step' | 'cancel' | 'handoff') => {
    const id = this.reportID
    if (!id || this.controlling) return
    const key = `${id}:${action}`
    const requestID = this.pending.get(key) ?? crypto.randomUUID()
    this.pending.set(key, requestID); this.controlling = true
    this.update({ report: { ...this.state.report, busy: true, error: undefined } })
    try {
      const definition = this.state.report.definition?.value
      if (!this.gateway.remote && (action === 'resume' || action === 'step') && definition && hasWindowActivation(definition.steps)) await prepareWorkflowForeground()
      await this.gateway.control(id, requestID, action); this.pending.delete(key)
      if (this.reportID === id && this.reportActive) await this.refreshReport()
    } catch (reason) {
      if (wasRequestRejected(reason)) this.pending.delete(key)
      if (this.reportID === id && this.reportActive) this.reportError(reason)
    } finally { this.controlling = false; this.update({ report: { ...this.state.report, busy: false } }) }
  }
  reportError(reason: unknown) { this.update({ report: { ...this.state.report, error: workflowFailure(reason) } }) }
  dispose() {
    this.reportActive = false
    this.launchSerial++
    this.request?.abort()
    this.definitionRequest?.controller.abort()
    this.definitionRequest = undefined
  }
}

export async function prepareWorkflowForeground() {
  const bridge = getTermousBridge()
  if (bridge?.platform !== 'win32') return
  try { await bridge.grantWorkflowForeground?.() }
  catch { /* 旧壳或窗口关闭时，工作流继续使用桌面进程的原生切换。 */ }
}
