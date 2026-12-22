import { afterEach, expect, it, vi } from 'vitest'
import type { WorkflowGateway } from '#entities/desktop-workflow'
import { WorkflowController } from '../workspace/WorkflowController'
import { WorkflowSurfaceAdapter } from './WorkflowSurfaceAdapter'

afterEach(() => { vi.useRealTimers() })

const trial = { client_request_id: 'step', schema_version: 1,
  step: { id: 'key', name: '', kind: 'keyboard.key', action: { code: 'Enter' } } } as const

async function setup() {
  vi.useFakeTimers()
  let sequence = 0
  const open = vi.fn(async () => ({ id: 'preview-' + ++sequence, state: 'ready' }))
  const close = vi.fn().mockResolvedValue(undefined)
  const execute = vi.fn().mockResolvedValue({ state: 'accepted', hold_ms: 180_000 })
  const controller = new WorkflowController({ openPreview: open, closePreview: close, executePreviewStep: execute } as unknown as WorkflowGateway)
  const configure = (generation: number) => controller.configure({
    sessions: [{ id: 'desktop', protocol: 'rdp', profile_name: '桌面', status: 'streaming', connection_generation: generation }],
    activeSessionId: 'desktop', profiles: [],
  }, { scripts: [], runs: [], loading: false })
  configure(1)
  controller.actions.create('测试')
  const editor = controller.getSnapshot().state.draft!.editingID
  const adapter = new WorkflowSurfaceAdapter(controller)
  const { id } = await adapter.embedded.openEditorPreview!('desktop', 1, editor)
  await adapter.embedded.executePreviewStep!(id, trial)
  const request = { kind: 'open', session: 'desktop', generation: 1, editor } as const
  const detach = async () => {
    adapter.previews.offer('detached')
    await adapter.embedded.closePreview(id)
  }
  return { adapter, controller, configure, open, close, execute, id, request, detach }
}

it('独立窗口只领取原有控制期限，分析预览不参与交接，返回失败时原窗口仍持有预览', async () => {
  const { adapter, controller, open, close, execute, id, request, detach } = await setup()
  try {
    const until = Date.now() + 180_000
    vi.advanceTimersByTime(175_000)
    await detach()
    const analysis = await adapter.media.handle({ kind: 'open', session: 'desktop', generation: 1 })
    expect(analysis).toEqual({ id: 'preview-2', state: 'ready' })
    const transferred = await adapter.media.handle(request)
    expect(transferred).toMatchObject({ id, hold: { request: 'step', ms: 180_000, until } })
    adapter.previews.offer('embedded')
    expect(await adapter.embedded.openEditorPreview!('desktop', 1, request.editor)).toEqual(transferred)
    await adapter.embedded.closePreview(id)
    expect(close).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledTimes(2)
    expect(execute).toHaveBeenCalledOnce()
    expect(controller.transferableTrial(id)?.until).toBe(until)
    vi.advanceTimersByTime(5000)
    expect(controller.transferableTrial(id)).toBeUndefined()
    await adapter.media.reset()
    expect(close).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledWith(id)
  } finally { controller.dispose() }
})

it.each(['重连', '更换草稿', '到期', '未接收', '窗口关闭'] as const)('%s后不得沿用原控制权', async reason => {
  const { adapter, controller, configure, close, id, request, detach } = await setup()
  try {
    if (reason === '到期') vi.advanceTimersByTime(179_000)
    await detach()
    expect(close).not.toHaveBeenCalled()
    if (reason === '重连') configure(2)
    if (reason === '更换草稿') controller.actions.create('另一个流程')
    if (reason === '到期') vi.advanceTimersByTime(1000)
    if (reason === '未接收') vi.advanceTimersByTime(10_000)
    if (reason === '窗口关闭') adapter.previews.cancel('detached')
    const next = await adapter.media.handle({ ...request, generation: reason === '重连' ? 2 : 1,
      editor: controller.getSnapshot().state.draft!.editingID })
    expect(next).toEqual({ id: 'preview-2', state: 'ready' })
    expect(close).toHaveBeenCalledExactlyOnceWith(id)
    await adapter.media.reset()
  } finally { controller.dispose() }
})

it.each(['awaiting_confirmation', 'not_dispatched', 'released'] as const)('最新回执为 %s 时不再交接上一条控制权', async state => {
  const { adapter, controller, execute, close, id, request, detach } = await setup()
  try {
    execute.mockResolvedValueOnce({ state })
    const input = state === 'released' ? { client_request_id: 'release', release: 'step' }
      : { ...trial, client_request_id: 'next' }
    await adapter.embedded.executePreviewStep!(id, input)
    await detach()
    expect(close).toHaveBeenCalledExactlyOnceWith(id)
    expect(await adapter.media.handle(request)).toEqual({ id: 'preview-2', state: 'ready' })
    expect(execute).toHaveBeenCalledTimes(2)
    await adapter.media.reset()
  } finally { controller.dispose() }
})

it('上一条试跑仍在执行时不移交旧回执，迟到的结果不恢复控制', async () => {
  const { adapter, controller, execute, close, id, request, detach } = await setup()
  try {
    let finish!: () => void
    execute.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve({ state: 'accepted', hold_ms: 180_000 }) }))
    const signal = new AbortController()
    const action = adapter.embedded.executePreviewStep!(id, { ...trial, client_request_id: 'later' }, signal.signal)
    await detach()
    signal.abort()
    expect(close).toHaveBeenCalledExactlyOnceWith(id)
    finish()
    await action
    expect(controller.transferableTrial(id)).toBeUndefined()
    expect(await adapter.media.handle(request)).toEqual({ id: 'preview-2', state: 'ready' })
    await adapter.media.reset()
  } finally { controller.dispose() }
})
