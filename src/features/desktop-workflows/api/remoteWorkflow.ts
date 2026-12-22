import { automationRequest, decodeAutomationBytes, encodeAutomationBytes, type AutomationSend } from '#common/remote-automation'
import { isHostDesktopTarget, type HostDesktopSource } from '#common/contracts'
import type { Definition, Located, OCRPreview, Run, Snapshot, StartInput, Step, WorkflowExchangeGateway, WorkflowGateway } from '#entities/desktop-workflow'
import { stepKinds } from '#entities/desktop-workflow'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { analysisRemoteGateway } from '#entities/screen-analysis'
import { TermousApiError } from '#shared/api'
import { remotePreviewStep } from './remotePreview'
import type { WorkflowSession } from '../model/workspace/types'

export interface RemoteWorkflowCapabilities {
  control_handoff_version?: number
  access: 'off' | 'run' | 'manage'; analysis: boolean; exchange: boolean; revision: number
  max_schema_version?: number; max_steps?: number; max_depth?: number; step_kinds?: string[]
}
type Capture = Pick<Snapshot, 'metadata'> & { image: string; screenshot_id?: string }
type AssetScope = { script_id: string; version: number } | { run_id: string }
type Answer = { id: string; revision: number; accept: boolean; username?: string; password?: string; target?: string; frame_id?: string }
const image = (value: string) => new Blob([decodeAutomationBytes(value)], { type: 'image/png' })
const invalid = () => new RemoteError('desktop_invalid_response')

export async function workflowCapabilities(client: RemoteClient, signal: AbortSignal) {
  return automationRequest<RemoteWorkflowCapabilities>(workflowSender(client), 'capabilities', {}, { signal })
}

export async function workflowReceipt(client: RemoteClient, id: string, signal?: AbortSignal) {
  const run = await automationRequest<Run>(workflowSender(client), 'receipt', { id }, { signal })
  if (!run?.id) throw invalid()
  return run
}

function workflowSender(client: RemoteClient): AutomationSend {
  return async value => {
    const response = await client.request({ operation: { case: 'automation', value } })
    if (response.result.case !== 'automation') throw invalid()
    return response.result.value.payload
  }
}

export function createRemoteWorkflow(client: RemoteClient, access: RemoteWorkflowCapabilities) {
  const manage = access.access === 'manage'
  const send = workflowSender(client)
  let lifetime = new AbortController()
  async function call<T>(action: string, input: object = {}, signal?: AbortSignal, operationId?: string): Promise<T> {
    try {
      // 已发出的打开请求仍需接收租约编号，由调用方随后关闭。离开工作台则停止其余分片与查询。
      const opening = action === 'openPreview' || action === 'elements.open'
      const closing = action === 'closePreview' || action === 'elements.close' || action === 'exchange.release'
      if (!closing) lifetime.signal.throwIfAborted()
      const current = closing || opening ? signal : signal ? AbortSignal.any([lifetime.signal, signal]) : lifetime.signal
      return await automationRequest<T>(send, action, input, { signal: current, operationId })
    } catch (error) {
      if (error instanceof RemoteError && !error.uncertain && !['remote_stale', 'remote_disconnected', 'remote_request_timeout', 'desktop_invalid_response'].includes(error.code)) {
        throw new TermousApiError(error.code, error.code, 400)
      }
      throw error
    }
  }
  async function sources(action: 'hostSources' | 'elements.sources', signal?: AbortSignal) {
    const rows = await call<HostDesktopSource[]>(action, {}, signal)
    if (!Array.isArray(rows) || rows.some(row => !isHostDesktopTarget(row?.target) ||
      typeof row.name !== 'string' || typeof row.read_only !== 'boolean')) throw invalid()
    return rows
  }
  // 素材 ID 不代表访问授权。取图时附带当前版本或报告，交由被控端复核归属。
  const assets = new Map<string, AssetScope>()
  function check(definition: Definition, scope: AssetScope) {
    const unsupported = () => new TermousApiError('workflow_schema_unsupported', 'workflow_schema_unsupported', 400)
    if (!Number.isInteger(definition?.schema_version) || definition.schema_version < 1 || definition.schema_version > Math.min(7, access.max_schema_version ?? 7)) throw unsupported()
    // 旧版空数组可能序列化为 null。未知步骤不可进入编辑器，避免回存时丢失字段。
    definition.parameters ??= []
    definition.steps ??= []
    if (!Array.isArray(definition.parameters) || definition.parameters.length > 64) throw unsupported()
    let count = 0
    const ids = new Set<string>()
    function visit(steps: Step[], depth: number) {
      if (!Array.isArray(steps) || steps.length > 0 && depth > Math.min(8, access.max_depth ?? 8)) throw unsupported()
      for (const step of steps) {
        if (++count > Math.min(256, access.max_steps ?? 256) || !stepKinds.includes(step?.kind) ||
          access.step_kinds && !access.step_kinds.includes(step.kind)) throw unsupported()
        for (const item of [step.image, step.target?.image, step.end_target?.image]) if (item?.asset_id) ids.add(item.asset_id)
        if (step.steps) visit(step.steps, depth + 1)
        if (step.else) visit(step.else, depth + 1)
      }
    }
    visit(definition.steps, 1)
    for (const id of ids) assets.set(id, scope)
    return definition
  }
  const revisions = new Map<string, number>()
  const templates = new Map<string, AssetScope>()
  const getImage = async (method: string, input: object, signal?: AbortSignal) =>
    image((await call<{ data: string }>(method, input, signal)).data)
  const exchange: WorkflowExchangeGateway = {
    inspect: (id, signal) => call('exchange.inspect', { id }, signal),
    commit: (id, input, signal) => call('exchange.commit', { id, input }, signal),
    release: id => call('exchange.release', { id }),
    asset: (id, hash, signal) => getImage('exchange.asset', { id, hash }, signal),
  }
  const gateway: WorkflowGateway = {
    ...analysisRemoteGateway(async (message, signal) => {
      if (message.operation === 'storage' || message.operation === 'clear') throw new RemoteError('remote_resource_forbidden')
      const actions = {
        'action-context': 'validateAnalysisAction', submit: 'submitAnalysis', full: 'analysisFull', render: 'renderAnalysisImage',
        get: 'getAnalysis', list: 'listAnalyses', cancel: 'cancelAnalysis', delete: 'deleteAnalysis',
        elements: 'analysisElements', element: 'analysisElement', spans: 'analysisSpans', span: 'analysisSpan',
        geometry: 'analysisGeometry', diagnostics: 'analysisDiagnostics', image: 'analysisImage', export: 'exportAnalysis',
      } as const
      const { operation, ...input } = message
      const result = await call<{ data: string; type: string; metadata?: unknown }>(actions[operation], input, signal,
        message.operation === 'submit' ? message.input.request_id : undefined)
      if (operation === 'render' || operation === 'image' || operation === 'export') {
        return { bytes: decodeAutomationBytes(result.data).buffer, type: result.type, metadata: result.metadata }
      }
      return result
    }),
    remote: { manage, receipt: id => workflowReceipt(client, id, lifetime.signal) },
    list: signal => call('list', {}, signal),
    async get(id, signal) {
      const value = await call<Awaited<ReturnType<WorkflowGateway['get']>>>('get', { id }, signal)
      check(value.version.definition, { script_id: id, version: value.version.number })
      return value
    },
    save: (id, input, operationID) => call('save', { id, input }, undefined, operationID),
    remove: (id, expected_revision) => call('remove', { id, expected_revision }),
    versionHistory: (id, before, signal) => call('versionHistory', { id, before }, signal),
    async version(id, version, signal) {
      const result = await call<Awaited<ReturnType<WorkflowGateway['version']>>>('version', { id, version }, signal)
      check(result.definition, { script_id: id, version })
      return result
    },
    deleteVersions: (id, expected_revision, versions) => call('deleteVersions', { id, expected_revision, versions }),
    restore: (id, version, expected_revision) => call('restore', { id, version, expected_revision }),
    validate: definition => call('validate', { definition }),
    upload: async file => call('upload', { data: encodeAutomationBytes(new Uint8Array(await file.arrayBuffer())) }),
    asset: (id, signal) => getImage('asset', { id, input: assets.get(id) }, signal),
    hostSources: signal => sources('hostSources', signal),
    openPreview: (session_id, connection_generation, target) => call('openPreview', target ? { target } : { session_id, connection_generation }),
    closePreview: id => call('closePreview', { id }),
    restorePreviewWindow: (id, signal) => call('restorePreviewWindow', { id }, signal),
    executePreviewStep: (id, input, signal) => remotePreviewStep(call, id, input, signal, access.control_handoff_version === 1),
    async capture(id, signal, window_scene) {
      const value = await call<Capture>('capture', { id, window_scene }, signal)
      return { metadata: value.metadata, blob: image(value.image) }
    },
    windowPoint: (id, screenshot_id, point, signal) => call('windowPoint', { id, screenshot_id, point }, signal),
    async match(id, target, signal) {
      const value = await call<Capture & Pick<Located, 'result'>>('match', { id, target }, signal)
      return { capture: { metadata: value.metadata }, result: value.result, image: image(value.image) }
    },
    ocrDefaults: signal => call('ocrDefaults', {}, signal),
    async previewOCR(id, query, signal) {
      const value = await call<Capture & Pick<OCRPreview, 'observation'>>('previewOCR', { id, query }, signal)
      return { capture: { metadata: value.metadata, screenshot_id: value.screenshot_id }, image: image(value.image), observation: value.observation }
    },
    ocrReport: (id, index, offset = 0, limit = 20, signal) => call('ocrReport', { id, index, offset, limit }, signal),
    listRuns: signal => call('listRuns', {}, signal),
    async run(id, signal) {
      const value = await call<Awaited<ReturnType<WorkflowGateway['run']>>>('run', { id }, signal)
      templates.set(id, { script_id: value.run.script_id, version: value.run.version })
      if (value.run.control_revision != null) revisions.set(id, value.run.control_revision)
      for (const step of value.steps ?? []) if (step.asset_id) assets.set(step.asset_id, { run_id: id })
      return value
    },
    runDefinition: async (id, signal) => check(await call('runDefinition', { id }, signal), templates.get(id) ?? { run_id: id }),
    start: input => call('start', { input }, undefined, input.request_id),
    control: (id, requestID, action) => call('control', { id, action, control_revision: revisions.get(id) }, undefined, requestID),
    eventsURL() { throw invalid() },
    elements: {
      sources: signal => sources('elements.sources', signal),
      resolveWindows: (query, signal) => call('elements.resolveWindows', { query }, signal),
      open: target => call('elements.open', { target }),
      close: id => call('elements.close', { id }),
      inspect: (id, screenshot_id, signal) => call('elements.inspect', { id, screenshot_id }, signal),
      resolve: (id, input, signal) => call('elements.resolve', { id, input }, signal),
      read: (id, input, signal) => call('elements.read', { id, input }, signal),
      write: (id, input) => call('elements.write', { id, input }, undefined, input.client_request_id),
      receipt: (id, client_request_id, signal) => call('elements.receipt', { id, input: { client_request_id } }, signal),
      async capture(id, signal) {
        const value = await call<Capture>('elements.capture', { id }, signal)
        if (!value.screenshot_id) throw invalid()
        return { metadata: value.metadata, screenshotID: value.screenshot_id, blob: image(value.image) }
      },
    },
  }
  return {
    gateway, exchange, access,
    activate() { if (lifetime.signal.aborted) lifetime = new AbortController() },
    dispose() {
      lifetime.abort()
      assets.clear()
      templates.clear()
      revisions.clear()
    },
    earlierRuns: (before: string, signal: AbortSignal) => call<Run[]>('listRuns', { query: { before, revision: access.revision } }, signal),
    async preflight(input: StartInput, signal: AbortSignal) {
      const result = await call<{ name: string; protocol: string }>('preflight', { input }, signal)
      const protocols = input.profile_id || input.session_id ? ['rdp', 'vnc'] : ['host']
      if (!result || typeof result.name !== 'string' || !protocols.includes(result.protocol)) throw invalid()
      return result
    },
    async sessions(signal?: AbortSignal) {
      const rows = await call<WorkflowSession[]>('sessions', {}, signal)
      if (!Array.isArray(rows) || rows.some(row => typeof row?.id !== 'string' || !row.id ||
        !Number.isSafeInteger(row.connection_generation) || row.connection_generation <= 0 ||
        !['rdp', 'vnc'].includes(row.protocol) || typeof row.status !== 'string' ||
        typeof row.profile_name !== 'string' || (row.host_name !== undefined && typeof row.host_name !== 'string'))) throw invalid()
      return rows
    },
    answer: (id: string, input: Answer) => call<void>('answer', { id, input }),
    async preview(id: string, signal: AbortSignal) {
      const value = await call<{ image: string; frame_id: string }>('runPreview', { id }, signal)
      return { blob: image(value.image), frame: value.frame_id }
    },
  }
}

export type RemoteWorkflow = ReturnType<typeof createRemoteWorkflow>
