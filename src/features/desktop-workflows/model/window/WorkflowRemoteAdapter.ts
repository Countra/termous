import { isWorkflowDetachedCommand, isWorkflowDetachedMedia, isWorkflowDetachedNoArgumentAction, workflowDetachedActions, workflowDetachedInputs,
  type WorkflowDetachedCommand, type WorkflowDetachedMedia, type WorkflowWindowSelection, type WindowResolution } from '#common/contracts'
import { TermousApiError } from '#shared/api'
import type { DetachedClient } from '#shared/detached-window'
import type { Asset, ImageTarget, Located, Preview, PreviewStepResult, Snapshot } from '#entities/desktop-workflow'
import { analysisRemoteGateway } from '#entities/screen-analysis'
import type { EditorPreview, WorkflowActions, WorkflowFailure, WorkflowMediaGateway, WorkflowSurfaceModel } from '../workspace/types'
import { applyWindowSelection } from '../windows'

interface Echo { sequence: number; command: WorkflowDetachedCommand }
export class WorkflowRemoteAdapter {
  private sequence = 0
  private echoes: Echo[] = []
  private inputs: { id: string; command: WorkflowDetachedCommand }[] = []
  private sendingInputs?: Promise<void>
  private inputFailed = false
  private listeners = new Set<() => void>()
  private revision = 0
  private model?: WorkflowSurfaceModel
  private pendingMedia = new Set<Promise<unknown>>()
  interactive = false
  constructor(readonly client: DetachedClient, private readonly report: () => void) {}
  readonly subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  readonly getSnapshot = () => this.revision
  private changed() { this.revision++; for (const listener of this.listeners) listener() }
  private failed(code: string) {
    const operation = Promise.reject(new Error(code))
    void operation.catch(this.report)
    return operation
  }
  private async request(operation: 'binary' | 'command', payload: unknown, id?: string, timeout = 120000) {
    const response = await this.client.peer.request(operation, payload, timeout, id) as { ok: boolean; value?: unknown; error?: WorkflowFailure }
    if (!response.ok) throw new TermousApiError(response.error?.message ?? 'Request failed', response.error?.code ?? 'detached_operation_failed', response.error?.status ?? 0)
    return response.value
  }
  private flushInputs(retry = true): Promise<void> {
    if (this.sendingInputs) return this.sendingInputs
    if (this.inputFailed && !retry) return Promise.reject(new Error('detached_receipt_unconfirmed'))
    this.inputFailed = false
    // 局部补丁必须按序送达；失败后保留整条输入及其请求标识，后续输入不能越过它。
    const task = Promise.resolve().then(async () => {
      while (this.inputs.length) {
        const input = this.inputs[0]
        await this.request('command', input.command, input.id)
        this.inputs.shift()
      }
    })
    this.sendingInputs = task
    void task.then(() => { this.sendingInputs = undefined }, () => { this.sendingInputs = undefined; this.inputFailed = true })
    return task
  }
  connect(model: Omit<WorkflowSurfaceModel, 'actions'>, acknowledged: number): WorkflowSurfaceModel {
    this.sequence = Math.max(this.sequence, acknowledged)
    this.echoes = this.echoes.filter(echo => echo.sequence > acknowledged)
    let next = structuredClone(model)
    for (const echo of this.echoes) next = optimistic(next, echo.command)
    const actions = Object.fromEntries(workflowDetachedActions.map(name => [name, (...suppliedArgs: unknown[]) => {
      if (!this.interactive) return this.failed('detached_editor_inactive')
      // 只序列化契约声明的业务参数，避免按钮或对话框事件泄漏到 IPC。
      const args = isWorkflowDetachedNoArgumentAction(name) ? [] : suppliedArgs
      // 确认接管等操作可能排在草稿同步之后，必须绑定用户点击时看到的运行。
      const owner = name === 'control' ? next.execution.report.value?.run.id : this.model?.state.draft?.editingID
      const input = (workflowDetachedInputs as readonly string[]).includes(name)
      const command: WorkflowDetachedCommand = { name, args, owner, ...(input ? { inputSequence: ++this.sequence } : {}) }
      if (!isWorkflowDetachedCommand(command)) return this.failed('workflow_command_invalid')
      let operation: Promise<unknown>
      if (input) {
        const last = this.echoes[this.echoes.length - 1]?.command
        const merge = last?.name === name && last.owner === owner && name !== 'windowSelection'
        // 选窗会改写流程定义，只合并相邻输入，避免旧定义跨过选窗覆盖新规则。
        const echo = merge && ['change', 'changeRun', 'presentation'].includes(name)
          ? { ...command, args: [{ ...last.args[0] as object, ...args[0] as object }] } : command
        if (merge) this.echoes.pop()
        this.echoes.push({ sequence: command.inputSequence!, command: echo })
        this.changed()
        this.inputs.push({ id: crypto.randomUUID(), command })
        operation = this.flushInputs(false)
      } else operation = this.flushInputs(false).then(() => this.request('command', command, undefined, name === 'exchange' ? 360000 : 120000))
      void operation.catch(this.report)
      return operation
    }])) as unknown as WorkflowActions
    this.model = { ...next, actions }
    return this.model
  }
  readonly media: WorkflowMediaGateway = {
    elements: {
      sources: signal => this.elementRequest({ operation: 'sources' }, signal),
      resolveWindows: async (windows, signal) => {
        signal?.throwIfAborted()
        const id = crypto.randomUUID()
        const cancel = () => { void this.mediaRequest({ kind: 'window-rules-cancel', id }).catch(this.report) }
        signal?.addEventListener('abort', cancel, { once: true })
        try {
          const result = await this.mediaRequest({ kind: 'window-rules', id, windows }) as WindowResolution[]
          signal?.throwIfAborted()
          return result
        } finally {
          signal?.removeEventListener('abort', cancel)
        }
      },
      open: target => this.elementRequest({ operation: 'open', target }),
      close: id => this.elementRequest({ operation: 'close', id }),
      inspect: (id, screenshot_id, signal) => this.elementRequest({ operation: 'inspect', id, screenshot_id }, signal),
      resolve: (id, selector, signal) => this.elementRequest({ operation: 'resolve', id, selector }, signal),
      read: (id, selector, signal) => this.elementRequest({ operation: 'read', id, selector }, signal),
      write: (id, input) => this.elementRequest({ operation: 'write', id, input }),
      receipt: (id, client_request_id, signal) => this.elementRequest({ operation: 'receipt', id, client_request_id }, signal),
      capture: async (id, signal) => {
        const { metadata, screenshotID, ...binary } = await this.elementRequest<Binary & {
          metadata: Snapshot['metadata']; screenshotID: string
        }>({ operation: 'capture', id }, signal)
        return { metadata, screenshotID, blob: blob(binary) }
      },
    },
    importAsset: async (id, hash, signal) => {
      signal?.throwIfAborted()
      const result = await this.mediaRequest({ kind: 'import-asset', id, hash }) as Binary
      signal?.throwIfAborted(); return blob(result)
    },
    ocrDefaults: async signal => { signal?.throwIfAborted(); const result = await this.mediaRequest({kind:'ocr-defaults'}) as Awaited<ReturnType<WorkflowMediaGateway['ocrDefaults']>>; signal?.throwIfAborted(); return result },
    ocrReport: async (id,index,offset=0,limit=20,signal) => { signal?.throwIfAborted(); const result = await this.mediaRequest({kind:'ocr-report',id,index,offset,limit}) as Awaited<ReturnType<WorkflowMediaGateway['ocrReport']>>; signal?.throwIfAborted(); return result },
    previewOCR: async (id,query,signal) => {
      signal?.throwIfAborted()
      const request = crypto.randomUUID()
      const cancel = () => { void this.mediaRequest({kind:'ocr-cancel',id,request}).catch(this.report) }
      signal?.addEventListener('abort',cancel,{once:true})
      try {
        const result = await this.mediaRequest({kind:'ocr-preview',id,request,query}) as Binary & Omit<Awaited<ReturnType<WorkflowMediaGateway['previewOCR']>>, 'image'>
        signal?.throwIfAborted(); return {capture:result.capture,observation:result.observation,image:blob(result)}
      } finally { signal?.removeEventListener('abort',cancel) }
    },
    runtimeStatus: () => this.mediaRequest({ kind: 'runtime-status' }) as ReturnType<NonNullable<WorkflowMediaGateway['runtimeStatus']>>,
    warmupRuntime: async () => { await this.mediaRequest({ kind: 'runtime-warmup' }) },
    openRuntimeSettings: async () => { await this.mediaRequest({ kind: 'runtime-settings' }) },
    ...analysisRemoteGateway(async (request, signal) => {
      if (!signal || ['submit', 'cancel', 'delete', 'clear'].includes(request.operation)) return this.mediaRequest({ kind: 'analysis', request })
      signal.throwIfAborted()
      const id = crypto.randomUUID()
      const cancel = () => { void this.mediaRequest({ kind: 'analysis-read-cancel', id }).catch(this.report) }
      signal.addEventListener('abort', cancel, { once: true })
      try { return await this.mediaRequest({ kind: 'analysis', request, read_id: id }) }
      finally { signal.removeEventListener('abort', cancel) }
    }),
    openPreview: (session, generation, target) => this.mediaRequest(target ? { kind: 'open-host', target } : { kind: 'open', session, generation }) as Promise<Preview>,
    openEditorPreview: (session, generation, editor) => this.mediaRequest({ kind: 'open', session, generation, editor }) as Promise<EditorPreview>,
    closePreview: async id => {
      try { await this.mediaRequest({ kind: 'close', id }) }
      catch (error) {
        // 已交还编辑权且通道随窗口关闭时，剩余预览由宿主统一回收。
        if (this.interactive || !(error instanceof Error) || error.message !== 'detached_disconnected') throw error
      }
    },
    restorePreviewWindow: async (id, signal) => {
      signal?.throwIfAborted()
      await this.mediaRequest({ kind: 'restore-window', id })
      signal?.throwIfAborted()
    },
    executePreviewStep: async (id, input, signal) => {
      signal?.throwIfAborted()
      try { if ('step' in input) await this.flushInputs(false) }
      catch {
        signal?.throwIfAborted()
        this.report()
        throw new TermousApiError('工作流草稿同步失败', 'desktop_workflow_draft_sync_failed', 409)
      }
      signal?.throwIfAborted()
      const result = await this.mediaRequest({ kind: 'execute-step', id, input: { ...input } }, { timeout: 150_000, waitForHandoff: false })
      signal?.throwIfAborted()
      return result as PreviewStepResult
    },
    upload: async blob => this.mediaRequest({ kind: 'upload', type: blob.type, bytes: await blob.arrayBuffer() }) as Promise<Asset>,
    asset: async (id, signal) => {
      signal?.throwIfAborted()
      const result = await this.mediaRequest({ kind: 'asset', id }) as Binary
      signal?.throwIfAborted(); return blob(result)
    },
    capture: async (id, signal, scene) => {
      signal?.throwIfAborted()
      const result = await this.mediaRequest({ kind: 'capture', id, scene }) as Binary & Pick<Snapshot, 'metadata'>
      signal?.throwIfAborted(); return { metadata: result.metadata, blob: blob(result) }
    },
    windowPoint: async (id, screenshot, point, signal) => {
      signal?.throwIfAborted()
      const result = await this.mediaRequest({ kind: 'window-point', id, screenshot, ...point })
      signal?.throwIfAborted()
      return result as import('#entities/desktop-workflow').Target
    },
    match: async (id, target: ImageTarget, signal) => {
      signal?.throwIfAborted()
      const result = await this.mediaRequest({ kind: 'match', id, target: target as unknown as Record<string, unknown> }) as Binary & Pick<Located, 'capture' | 'result'>
      signal?.throwIfAborted(); return { capture: result.capture, result: result.result, image: blob(result) }
    },
  }
  private async elementRequest<T>(request: Extract<WorkflowDetachedMedia, { kind: 'elements' }>['request'], signal?: AbortSignal) {
    signal?.throwIfAborted()
    const result = await this.mediaRequest({ kind: 'elements', request })
    signal?.throwIfAborted()
    return result as T
  }
  private mediaRequest(payload: WorkflowDetachedMedia, { timeout = 120_000, waitForHandoff = true } = {}) {
    if (!isWorkflowDetachedMedia(payload)) return Promise.reject(new Error('workflow_media_invalid'))
    const task = this.request('binary', payload, undefined, timeout)
    if (waitForHandoff) this.trackMediaTask(task)
    return task
  }
  readonly trackMediaTask = (task: Promise<unknown>) => {
    this.pendingMedia.add(task)
    void task.then(() => this.pendingMedia.delete(task), () => this.pendingMedia.delete(task))
  }
  async flush() {
    while (this.pendingMedia.size) await Promise.all([...this.pendingMedia])
    await this.flushInputs()
  }
}
interface Binary { bytes: ArrayBuffer; type: string }
const blob = (value: Binary) => new Blob([value.bytes], { type: value.type })

function optimistic(model: Omit<WorkflowSurfaceModel, 'actions'>, command: WorkflowDetachedCommand) {
  const [arg] = command.args
  const state = model.state
  switch (command.name) {
    case 'change': if (state.draft && state.draft.editingID === command.owner) { state.draft = { ...state.draft, ...arg as object }; state.dirty = true }; break
    case 'selectStep': state.selected = arg as string | undefined; break
    case 'windowSelection': Object.assign(state, applyWindowSelection(state, arg as WorkflowWindowSelection)); break
    case 'view': state.view = arg as WorkflowSurfaceModel['state']['view']; break
    case 'target': state.chosenTarget = arg as WorkflowSurfaceModel['target']; model.target = state.chosenTarget
      if (model.execution.launch && !model.execution.launch.request) model.execution.launch.target = model.target
      break
    case 'presentation': state.presentation = { ...state.presentation, ...arg as object }; break
    case 'changeRun': if (model.execution.launch && !model.execution.launch.request) model.execution.launch = { ...model.execution.launch, ...arg as object }; break
  }
  return model
}
