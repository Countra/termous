import { waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { WindowResolveQuery, WorkflowDetachedMedia } from '#common/contracts'
import type { Definition, Run, WorkflowElementGateway, WorkflowGateway } from '#entities/desktop-workflow'
import type { DetachedClient } from '#shared/detached-window'
import { WorkflowController } from '../workspace/WorkflowController'
import { WorkflowSurfaceAdapter } from './WorkflowSurfaceAdapter'
import { WorkflowMediaHost } from './WorkflowMediaHost'
import { WorkflowRemoteAdapter } from './WorkflowRemoteAdapter'

const connection = { module: 'desktop-workflow', instance: 'workspace', generation: 'test' }

it('独立窗口只能还原所属预览绑定的窗口', async () => {
  const { gateway, controller } = fixture()
  vi.mocked(gateway.openPreview).mockResolvedValue({ id: 'owned', state: 'ready' })
  const restore = gateway.restorePreviewWindow = vi.fn().mockResolvedValue(undefined)
  const media = new WorkflowMediaHost(gateway, controller)
  try {
    await expect(media.handle({ kind: 'restore-window', id: 'foreign' })).rejects.toThrow('workflow_preview_unavailable')
    await media.handle({ kind: 'open', session: 'desktop', generation: 1 })
    await media.handle({ kind: 'restore-window', id: 'owned' })
    await media.handle({ kind: 'close', id: 'owned' })
    await expect(media.handle({ kind: 'restore-window', id: 'owned' })).rejects.toThrow('workflow_preview_unavailable')
    expect(restore).toHaveBeenCalledExactlyOnceWith('owned', expect.any(AbortSignal))
  } finally {
    await media.reset()
    controller.dispose()
  }
})

it('先撤销在途还原，再等待独立预览关闭的回执', async () => {
  const { gateway, controller } = fixture()
  vi.mocked(gateway.openPreview).mockResolvedValue({ id: 'owned', state: 'ready' })
  let finishClose!: () => void
  vi.mocked(gateway.closePreview).mockImplementation(() => new Promise<void>(resolve => { finishClose = resolve }))
  const restore = gateway.restorePreviewWindow = vi.fn((_id: string, signal?: AbortSignal) => new Promise<void>((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  const media = new WorkflowMediaHost(gateway, controller)
  try {
    await media.handle({ kind: 'open', session: 'desktop', generation: 1 })
    const pending = expect(media.handle({ kind: 'restore-window', id: 'owned' })).rejects.toMatchObject({ name: 'AbortError' })
    const closing = media.handle({ kind: 'close', id: 'owned' })
    try {
      expect(restore.mock.calls[0][1]?.aborted).toBe(true)
      await pending
      await expect(media.handle({ kind: 'restore-window', id: 'owned' })).rejects.toThrow('workflow_preview_unavailable')
      expect(restore).toHaveBeenCalledOnce()
    } finally { finishClose(); await closing }
  } finally {
    await media.reset()
    controller.dispose()
  }
})

it('独立窗口只能对所属预览执行步骤，关闭时立即取消在途动作', async () => {
  const { gateway, controller } = fixture()
  vi.mocked(gateway.openPreview).mockResolvedValue({ id: 'owned', state: 'ready' })
  const execute = gateway.executePreviewStep = vi.fn<NonNullable<WorkflowGateway['executePreviewStep']>>((_id, _input, signal) =>
    new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true })))
  const media = new WorkflowMediaHost(gateway, controller)
  const request = { kind: 'execute-step', id: 'owned', input: { client_request_id: 'request', schema_version: 7,
    step: { id: 'key', kind: 'keyboard.key', name: '', action: { code: 'PageDown' } } } } as const
  try {
    await expect(media.handle(request)).rejects.toThrow('workflow_preview_unavailable')
    await media.handle({ kind: 'open', session: 'desktop', generation: 1 })
    const pending = expect(media.handle(request)).rejects.toMatchObject({ name: 'AbortError' })
    await media.handle({ kind: 'close', id: 'owned' })
    expect(execute.mock.calls[0][2]?.aborted).toBe(true)
    await pending
    await expect(media.handle(request)).rejects.toThrow('workflow_preview_unavailable')
    expect(execute).toHaveBeenCalledOnce()
  } finally {
    await media.reset()
    controller.dispose()
  }
})

it('独立窗口 OCR 只接受所属预览，取消后拒绝迟到结果', async () => {
  const { gateway, controller } = fixture()
  vi.mocked(gateway.openPreview).mockResolvedValue({ id: 'owned', state: 'ready' })
  let finish!: (value: unknown) => void
  gateway.previewOCR = vi.fn().mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const media = new WorkflowMediaHost(gateway, controller)
  const query = { text_confidence: .5, ocr_max_side: 1600 }
  await expect(media.handle({ kind: 'ocr-preview', id: 'foreign', request: 'request', query })).rejects.toThrow('workflow_preview_unavailable')
  await media.handle({ kind: 'open', session: 'desktop', generation: 1 })
  const pending = media.handle({ kind: 'ocr-preview', id: 'owned', request: 'request', query })
  const rejected = expect(pending).rejects.toThrow()
  await media.handle({ kind: 'ocr-cancel', id: 'owned', request: 'request' })
  expect(vi.mocked(gateway.previewOCR).mock.calls[0][2]?.aborted).toBe(true)
  finish({})
  await rejected
  await media.reset()
  controller.dispose()
})

it('OCR 图片传输准备期间取消预览也拒绝迟到响应', async () => {
  const { gateway, controller } = fixture()
  vi.mocked(gateway.openPreview).mockResolvedValue({ id: 'owned', state: 'ready' })
  const image = new Blob(['image'], { type: 'image/png' })
  let finish!: (value: ArrayBuffer) => void
  const bytes = vi.spyOn(image, 'arrayBuffer').mockImplementation(() => new Promise(resolve => { finish = resolve }))
  gateway.previewOCR = vi.fn().mockResolvedValue({ image })
  const media = new WorkflowMediaHost(gateway, controller)
  await media.handle({ kind: 'open', session: 'desktop', generation: 1 })
  const pending = media.handle({ kind: 'ocr-preview', id: 'owned', request: 'request', query: { text_confidence: .5, ocr_max_side: 1600 } })
  const rejected = expect(pending).rejects.toThrow()
  await waitFor(() => expect(bytes).toHaveBeenCalledOnce())
  await media.handle({ kind: 'close', id: 'owned' })
  finish(new ArrayBuffer(0))
  await rejected
  controller.dispose()
})

it('OCR 明细读取完成前切换报告或释放窗口，不再交付旧报告正文', async () => {
  for (const reset of [false, true]) {
    const { gateway, controller } = fixture()
    const run = { id: 'run' } as Run
    vi.mocked(gateway.run).mockResolvedValue({ run, steps: [] })
    controller.execution.selectReport(run.id, true)
    await waitFor(() => expect(controller.getSnapshot().execution.report.value?.run.id).toBe('run'))
    let finish!: (value: unknown) => void
    gateway.ocrReport = vi.fn().mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const media = new WorkflowMediaHost(gateway, controller)
    const pending = media.handle({ kind: 'ocr-report', id: 'run', index: 1, offset: 0, limit: 20 })
    const rejected = expect(pending).rejects.toThrow('workflow_report_unavailable')
    if (reset) await media.reset()
    else {
      vi.mocked(gateway.run).mockResolvedValue({ run: { ...run, id: 'next' }, steps: [] })
      controller.execution.selectReport('next', true)
      await waitFor(() => expect(controller.getSnapshot().execution.report.value?.run.id).toBe('next'))
    }
    finish({ items: [] })
    await rejected
    controller.dispose()
  }
})

it('独立窗口接收宿主提供的真实推理设备，不依赖组件检查记录', async () => {
  const { controller } = fixture()
  controller.runtimeStatus = async () => ({ service: { state: 'ready', device: 'cuda' } })
  controller.warmupRuntime = vi.fn().mockResolvedValue(undefined)
  const media = new WorkflowMediaHost(controller.media, controller)
  expect(await media.handle({ kind: 'runtime-status' })).toEqual({ service: { state: 'ready', device: 'cuda' } })
  await media.handle({ kind: 'runtime-warmup' })
  expect(controller.warmupRuntime).toHaveBeenCalledTimes(1)
  controller.dispose()
})

it('独立窗口只允许从所属预览提交，关闭预览不取消已接受任务', async () => {
  const { gateway, controller } = fixture()
  gateway.submitAnalysis = vi.fn().mockResolvedValue({ id: 'analysis' })
  gateway.cancelAnalysis = vi.fn()
  gateway.getAnalysis = vi.fn().mockResolvedValue({ id: 'analysis', state: 'succeeded' })
  vi.mocked(gateway.openPreview).mockResolvedValue({ id: 'owned', state: 'ready' })
  const media = new WorkflowMediaHost(gateway, controller)
  await expect(media.handle({ kind: 'analysis', request: { operation: 'submit', input: { request_id: 'request', source: { kind: 'preview', id: 'foreign' } } } })).rejects.toThrow('workflow_preview_unavailable')
  await media.handle({ kind: 'open', session: 'desktop', generation: 1 })
  await media.handle({ kind: 'analysis', request: { operation: 'submit', input: { request_id: 'request', source: { kind: 'preview', id: 'owned' } } } })
  await media.reset()
  expect(gateway.cancelAnalysis).not.toHaveBeenCalled()
  expect(await media.handle({ kind: 'analysis', request: { operation: 'get', id: 'analysis' } })).toMatchObject({ state: 'succeeded' })
  await media.handle({ kind: 'analysis', request: { operation: 'cancel', id: 'analysis' } })
  expect(gateway.cancelAnalysis).toHaveBeenCalledWith('analysis')
  controller.dispose()
})
function fixture() {
  const gateway = { save: vi.fn(), start: vi.fn(), control: vi.fn(), openPreview: vi.fn(), closePreview: vi.fn().mockResolvedValue(undefined), capture: vi.fn(), upload: vi.fn(), asset: vi.fn(), run: vi.fn() } as unknown as WorkflowGateway
  const controller = new WorkflowController(gateway)
  controller.configure({ sessions: [{ id: 'desktop', profile_name: '桌面', protocol: 'vnc', status: 'streaming', connection_generation: 1 }], profiles: [], activeSessionId: 'desktop' }, { scripts: [], runs: [], loading: false })
  const adapter = new WorkflowSurfaceAdapter(controller)
  controller.actions.create('待保存草稿')
  return { gateway, controller, adapter }
}

it('操作反馈由宿主持有，迟到的消费确认不会清除下一次反馈', async () => {
  const { gateway, controller, adapter } = fixture()
  gateway.validate = vi.fn().mockResolvedValue([])
  await controller.actions.validate()
  const first = controller.getSnapshot().state.notice!
  await controller.actions.validate()
  const second = controller.getSnapshot().state.notice!
  expect(second.id).not.toBe(first.id)
  const packet = { connection, kind: 'request' as const, operation: 'command' as const, payload: { name: 'dismissNotice', args: [first.id] } }
  expect(await adapter.handle(packet)).toMatchObject({ ok: true })
  expect(controller.getSnapshot().state.notice?.id).toBe(second.id)
  expect(await adapter.handle({ ...packet, payload: { ...packet.payload, args: [second.id] } })).toMatchObject({ ok: true })
  expect(controller.getSnapshot().state.notice).toBeUndefined()
  controller.dispose()
})

it('子窗口草稿由唯一宿主持有，旧所有者不能覆盖新草稿，已确认输入可以补回执', async () => {
  const { controller, adapter } = fixture()
  const owner = controller.getSnapshot().state.draft!.editingID
  const packet = { connection, kind: 'request' as const, operation: 'command' as const, payload: { name: 'change', args: [{ name: '独立窗口编辑' }], owner, inputSequence: 1 } }
  expect(await adapter.handle(packet)).toMatchObject({ ok: true })
  expect(controller.getSnapshot().state.draft?.name).toBe('独立窗口编辑')
  controller.actions.create('下一份草稿')
  expect(await adapter.handle(packet)).toMatchObject({ ok: true })
  expect(await adapter.handle({ ...packet, payload: { ...packet.payload, inputSequence: 2 } })).toMatchObject({ ok: false })
  expect(controller.getSnapshot().state.draft?.name).toBe('下一份草稿')
})

it('独立窗口删版绑定编辑者和当次历史弹窗，批量参数严格校验', async () => {
  const { gateway, controller, adapter } = fixture()
  const definition = controller.getSnapshot().state.draft!.definition
  const script = { id: 'script', revision: 3, name: '已保存流程', description: '', tags: [], created_at: '', updated_at: '' }
  const version = (number: number) => ({ number, script_id: script.id, definition, created_at: '' })
  const summary = (number: number) => ({ number, author: { origin: 'app' }, name: script.name, created_at: '', protected: false })
  gateway.get = vi.fn().mockResolvedValue({ script, version: version(3) })
  gateway.versionHistory = vi.fn().mockResolvedValue({ current: summary(3), items: [summary(2), summary(1)], history_count: 2, history_limit: 50, protected_count: 0 })
  gateway.version = vi.fn(async (_id, number) => version(number))
  gateway.deleteVersions = vi.fn().mockResolvedValue({ deleted_versions: [2, 1] })
  try {
    await controller.actions.load(script.id)
    const owner = controller.getSnapshot().state.draft!.editingID
    const base = { connection, kind: 'request' as const, operation: 'command' as const }
    await adapter.handle({ ...base, payload: { name: 'history', args: [], owner } })
    const historyID = controller.getSnapshot().state.history!.id
    const remove = { kind: 'delete', id: historyID, revision: 3, versions: [2, 1] }
    const packet = { ...base, payload: { name: 'historyCommand', args: [remove], owner } }
    expect(await adapter.handle({ ...packet, payload: { ...packet.payload, owner: 'old-editor' } })).toMatchObject({ ok: false })
    expect(await adapter.handle({ ...packet, payload: { ...packet.payload, args: [{ ...remove, versions: [2, 2] }] } })).toMatchObject({ ok: false })
    expect(await adapter.handle({ ...packet, payload: { ...packet.payload, args: [{ ...remove, versions: new Array<number>(1) }] } })).toMatchObject({ ok: false })
    expect(gateway.deleteVersions).not.toHaveBeenCalled()
    expect(await adapter.handle(packet)).toMatchObject({ ok: true })
    expect(gateway.deleteVersions).toHaveBeenCalledExactlyOnceWith(script.id, 3, [2, 1])
    await controller.actions.historyCommand({ kind: 'close', id: historyID })
    await controller.actions.history()
    await adapter.handle(packet)
    expect(gateway.deleteVersions).toHaveBeenCalledOnce()
  } finally { controller.dispose() }
})

it('启动响应丢失后跨视图保留原始参数、会话代次和请求标识', async () => {
  const { gateway, controller } = fixture()
  const definition = controller.getSnapshot().state.draft!.definition
  const script = { id: 'script', revision: 1, name: '脚本', description: '', tags: [], created_at: '', updated_at: '' }
  controller.execution.open(script, definition, controller.getSnapshot().target, true)
  vi.mocked(gateway.start).mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({ id: 'run' } as Run)
  controller.execution.change({ parameters: { value: '原始值' } })
  await controller.actions.start()
  controller.execution.environment = { sessions: [], profiles: [] }
  controller.actions.changeRun({ parameters: { value: '不能覆盖' } })
  await controller.actions.start()
  expect(vi.mocked(gateway.start).mock.calls[1]).toEqual(vi.mocked(gateway.start).mock.calls[0])
  expect(controller.getSnapshot().state.selectedRun).toBe('run')
})

it('跨视图切换不丢失单步请求标识，返回只恢复读取而不取消执行', async () => {
  const { gateway, controller } = fixture()
  vi.mocked(gateway.run).mockResolvedValue({ run: { id: 'run' } as Run, steps: [] })
  vi.mocked(gateway.control).mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({ id: 'run' } as Run)
  controller.execution.selectReport('run', true)
  await controller.actions.control('step')
  controller.execution.selectReport('run', false)
  controller.execution.selectReport('run', true)
  await controller.actions.control('step')
  expect(vi.mocked(gateway.control).mock.calls[1]).toEqual(vi.mocked(gateway.control).mock.calls[0])
  expect(vi.mocked(gateway.control).mock.calls.every(call => call[2] === 'step')).toBe(true)
  controller.dispose()
})

it('媒体能力拒绝跨窗口预览和未发布资源，迟到的观察在窗口释放后关闭', async () => {
  const { gateway, controller } = fixture()
  const media = new WorkflowMediaHost(gateway, controller)
  await expect(media.handle({ kind: 'capture', id: 'foreign' })).rejects.toThrow('workflow_preview_unavailable')
  await expect(media.handle({ kind: 'asset', id: 'foreign' })).rejects.toThrow('workflow_asset_unavailable')
  expect(gateway.capture).not.toHaveBeenCalled()
  expect(gateway.asset).not.toHaveBeenCalled()
  let resolve!: (preview: { id: string; state: string }) => void
  vi.mocked(gateway.openPreview).mockImplementation(() => new Promise(done => { resolve = done }))
  const pending = media.handle({ kind: 'open', session: 'desktop', generation: 1 })
  await media.reset()
  resolve({ id: 'late', state: 'ready' })
  await expect(pending).rejects.toThrow('detached_disconnected')
  expect(gateway.closePreview).toHaveBeenCalledWith('late')
})

it('独立窗口仅能读取当前执行固定版本的模板，切换报告后不保留旧报告的权限', async () => {
  const { gateway, controller } = fixture()
  const media = new WorkflowMediaHost(gateway, controller)
  const definition: Definition = { schema_version: 1, parameters: [], steps: [{ id: 'image', name: '', kind: 'image.assert', action: {}, image: { asset_id: 'historical-template', offset: { x: 0, y: 0 } } }] }
  const run = { id: 'run', script_id: 'script', version: 1 } as Run
  gateway.runDefinition = vi.fn(async id => {
    if (id === 'next') throw Object.assign(new Error('固定版本不存在'), { status: 404 })
    return definition
  })
  vi.mocked(gateway.run).mockResolvedValue({ run, steps: [] })
  vi.mocked(gateway.asset).mockResolvedValue(new Blob(['image'], { type: 'image/png' }))
  controller.execution.selectReport(run.id, true)
  await waitFor(() => expect(controller.getSnapshot().execution.report.definition?.status).toBe('ready'))
  expect(controller.getSnapshot().state.history).toBeUndefined()
  await expect(media.handle({ kind: 'asset', id: 'historical-template' })).resolves.toMatchObject({ type: 'image/png' })
  await expect(media.handle({ kind: 'asset', id: 'foreign-template' })).rejects.toThrow('workflow_asset_unavailable')
  vi.mocked(gateway.run).mockResolvedValue({ run: { ...run, id: 'next', version: 2 }, steps: [] })
  controller.execution.selectReport('next', true)
  await expect(media.handle({ kind: 'asset', id: 'historical-template' })).rejects.toThrow('workflow_asset_unavailable')
  await waitFor(() => expect(controller.getSnapshot().execution.report.definition?.status).toBe('unavailable'))
  await expect(media.handle({ kind: 'asset', id: 'historical-template' })).rejects.toThrow('workflow_asset_unavailable')
  expect(gateway.asset).toHaveBeenCalledOnce()
  controller.dispose()
})

it('独立窗口取消图像读取会传到宿主，不调用任务取消', async () => {
  const { gateway, controller } = fixture()
  let observed: AbortSignal | undefined
  gateway.analysisImage = vi.fn((_id, _kind, signal) => new Promise<Blob>((_resolve, reject) => {
    observed = signal
    signal?.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true })
  }))
  gateway.cancelAnalysis = vi.fn()
  const media = new WorkflowMediaHost(gateway, controller)
  const pending = media.handle({ kind: 'analysis', read_id: 'read', request: { operation: 'image', id: 'analysis', image: 'original' } })
  const rejection = expect(pending).rejects.toThrow('cancelled')
  await media.handle({ kind: 'analysis-read-cancel', id: 'read' })
  await rejection
  expect(observed?.aborted).toBe(true)
  expect(gateway.cancelAnalysis).not.toHaveBeenCalled()
  await media.reset()
  controller.dispose()
})

it.each(['取消', '断开'])('独立窗口%s时终止 Core 窗口规则查询并丢弃迟到结果', async action => {
  const { gateway, controller } = fixture()
  let finish!: () => void
  const resolveWindows = vi.fn<NonNullable<WorkflowElementGateway['resolveWindows']>>(
    () => new Promise(resolve => { finish = () => resolve([]) }),
  )
  gateway.elements = {
    resolveWindows, sources: vi.fn(), open: vi.fn(), close: vi.fn(), capture: vi.fn(), inspect: vi.fn(),
    resolve: vi.fn(), read: vi.fn(), write: vi.fn(), receipt: vi.fn(),
  }
  const media = new WorkflowMediaHost(gateway, controller)
  const request = (_operation: string, payload: WorkflowDetachedMedia) =>
    media.handle(structuredClone(payload)).then(value => ({ ok: true, value }))
  const report = vi.fn()
  const remote = new WorkflowRemoteAdapter({ peer: { request } } as unknown as DetachedClient, report)
  const abort = new AbortController()
  const windows: WindowResolveQuery[] = [{ scope_id: 'scope', rule: { application_id: 'app', title_match: 'any' } }]
  try {
    const pending = remote.media.elements!.resolveWindows!(windows, abort.signal)
    const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(resolveWindows).toHaveBeenCalledWith(windows, expect.any(AbortSignal))
    const signal = resolveWindows.mock.calls[0][1]
    if (action === '取消') abort.abort()
    else await media.reset()
    expect(signal?.aborted).toBe(true)
    finish()
    await rejection
    expect(report).not.toHaveBeenCalled()
  } finally {
    await media.reset()
    controller.dispose()
  }
})
