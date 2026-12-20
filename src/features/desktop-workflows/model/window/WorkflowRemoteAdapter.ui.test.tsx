import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { HostDesktopTarget, WindowRule, WorkflowDetachedCommand } from '#common/contracts'
import type { WorkflowGateway } from '#entities/desktop-workflow'
import type { DetachedClient } from '#shared/detached-window'
import { WorkflowController } from '../workspace/WorkflowController'
import { WorkflowRemoteAdapter } from './WorkflowRemoteAdapter'
import { WorkflowSurfaceAdapter } from './WorkflowSurfaceAdapter'
import { WorkflowCatalog } from '../../ui/catalog/WorkflowCatalog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function fixture() {
  const controller = new WorkflowController({
    run: vi.fn(async (id: string) => ({ run: { id }, steps: [] })),
    runDefinition: vi.fn(),
  } as unknown as WorkflowGateway)
  controller.actions.create('原始名称')
  const host = new WorkflowSurfaceAdapter(controller)
  const deliver = (command: WorkflowDetachedCommand) => host.handle({
    connection: { module: 'desktop-workflow', instance: 'workspace', generation: 'test' },
    kind: 'request', operation: 'command', payload: command,
  })
  const request = vi.fn<(operation: string, command: WorkflowDetachedCommand, timeout: number, id?: string) => ReturnType<typeof deliver>>(
    (_operation, command) => deliver(structuredClone(command)),
  )
  const report = vi.fn()
  const remote = new WorkflowRemoteAdapter({ peer: { request } } as unknown as DetachedClient, report)
  remote.interactive = true
  const connect = () => {
    const { state, execution, environment, scripts, runs, loading, dataError, target } = controller.getSnapshot()
    return remote.connect({ state, execution, environment, scripts, runs, loading, dataError, target }, host.inputSequence)
  }
  return { controller, host, remote, request, deliver, connect, report }
}

it('独立窗口的接管只对点击时的运行生效，不能串到后来打开的报告', async () => {
  const f = fixture()
  try {
    const control = vi.spyOn(f.controller.actions, 'control').mockResolvedValue(undefined)
    f.controller.execution.selectReport('first', true)
    await waitFor(() => expect(f.controller.getSnapshot().execution.report.value?.run.id).toBe('first'))
    const first = f.connect()
    f.controller.execution.selectReport('second', true)
    await waitFor(() => expect(f.controller.getSnapshot().execution.report.value?.run.id).toBe('second'))
    const second = f.connect()
    await expect(first.actions.control('handoff')).rejects.toThrow('workflow_report_unavailable')
    expect(control).not.toHaveBeenCalled()
    await second.actions.control('handoff')
    expect(control).toHaveBeenCalledExactlyOnceWith('handoff')
  } finally { f.controller.dispose() }
})

it('实际点击独立窗口目录刷新按钮不把点击事件传入命令', async () => {
  const f = fixture()
  const refresh = vi.spyOn(f.controller.actions, 'refresh').mockResolvedValue(undefined)
  try {
    render(<WorkflowCatalog scripts={[]} runs={[]} view="scripts" busy={false} loading={false}
      collapsed={false} queries={{ scripts: '', runs: '' }} runFilter="all"
      onCreate={vi.fn()} onSelectScript={vi.fn()} onSelectRun={vi.fn()}
      onToggle={vi.fn()} onQueriesChange={vi.fn()} onRunFilterChange={vi.fn()} onRefresh={f.connect().actions.refresh} />)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.refresh' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledExactlyOnceWith())
    expect(f.report).not.toHaveBeenCalled()
  } finally { f.controller.dispose() }
})

it('模板来源随草稿跨窗口传递，并在宿主回执后保留独立查找区域', async () => {
  const f = fixture()
  const source = { region: { x: 100, y: 50, width: 200, height: 100 }, reference_width: 1000, reference_height: 500 }
  const definition = { schema_version: 1 as const, parameters: [], steps: [{ id: 'image', name: '', kind: 'image.assert' as const, action: {},
    image: { asset_id: 'template', offset: { x: 0, y: 0 }, template_source: source, region: { x: 0, y: 0, width: 900, height: 400 }, reference_width: 1000, reference_height: 500 } }] }
  try {
    const actions = f.connect().actions
    await actions.change({ definition })
    await f.remote.flush()
    expect(f.controller.getSnapshot().state.draft?.definition).toEqual(definition)
    expect(f.connect().state.draft?.definition).toEqual(definition)
  } finally { f.controller.dispose() }
})

it('独立窗口在宿主回执前后同步选窗与对应规则，可清除无法重新核验的旧规则', async () => {
  const f = fixture()
  const oldRule: WindowRule = { application_id: 'old-app', title_match: 'contains', title: '旧窗口' }
  const rule: WindowRule = { application_id: 'current-app', title_match: 'exact', title: '新窗口' }
  const target: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'local', host: { id: 'current', kind: 'window', generation: 1, title: '新窗口' } }
  const sibling = { id: 'other', name: '', kind: 'window.scope' as const, action: {}, window_rule: oldRule }
  try {
    f.controller.actions.change({ definition: { schema_version: 5, parameters: [], steps: [{ ...sibling, id: 'group' }, sibling] } })
    const { state: { draft }, actions } = f.connect()
    const selection = { editingID: draft!.editingID, scopeID: 'group', target }
    const pending = actions.windowSelection({ ...selection, rule })
    const optimistic = f.connect().state
    expect(optimistic.windowSelections?.targets.group).toEqual(target)
    expect(optimistic.draft?.definition.steps).toEqual([{ ...sibling, id: 'group', window_rule: rule }, sibling])
    await f.remote.flush()
    await pending
    expect(f.request).toHaveBeenCalledTimes(1)
    expect(f.controller.getSnapshot().state.windowSelections).toEqual(optimistic.windowSelections)
    expect(f.controller.getSnapshot().state.draft?.definition).toEqual(optimistic.draft?.definition)

    await f.connect().actions.windowSelection({ ...selection, rule: null })
    expect(f.connect().state.draft?.definition.steps.map(step => step.window_rule)).toEqual([undefined, oldRule])
    expect(f.controller.getSnapshot().state.windowSelections?.targets.group).toEqual(target)
  } finally { f.controller.dispose() }
})

it('还未收到宿主回执时，草稿输入按顺序保留选窗规则', async () => {
  const f = fixture()
  const target: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'local', host: { id: 'current', kind: 'window', generation: 1, title: '新窗口' } }
  const rule: WindowRule = { application_id: 'current-app', title_match: 'exact', title: '新窗口' }
  try {
    const { state: { draft }, actions } = f.connect()
    const group = { id: 'group', name: '', kind: 'window.scope' as const, action: {} }
    actions.change({ definition: { schema_version: 5, parameters: [], steps: [group] } })
    actions.windowSelection({ editingID: draft!.editingID, scopeID: group.id, target, rule })
    actions.change({ description: '追加说明' })
    const optimistic = f.connect().state
    expect(optimistic.windowSelections?.targets.group).toEqual(target)
    expect(optimistic.draft?.definition.steps[0]).toEqual({ ...group, window_rule: rule })
    expect(optimistic.draft?.description).toBe('追加说明')
    await f.remote.flush()
    expect(f.controller.getSnapshot().state.draft).toEqual(optimistic.draft)
  } finally { f.controller.dispose() }
})

it('输入发送失败后阻止后续补丁越过，显式重试保留每条修改和请求标识', async () => {
  const f = fixture()
  f.request.mockRejectedValueOnce(new Error('发送失败'))
  const actions = f.connect().actions
  const first = actions.change({ name: '修改名称' })
  const second = actions.change({ description: '补充说明' })
  const third = actions.presentation({ catalogCollapsed: true })
  await Promise.allSettled([first, second, third])
  expect(f.request).toHaveBeenCalledTimes(1)
  expect(f.controller.getSnapshot().state.draft?.name).toBe('原始名称')
  expect(f.connect().state.draft).toMatchObject({ name: '修改名称', description: '补充说明' })
  await expect(actions.save()).rejects.toThrow('detached_receipt_unconfirmed')
  expect(f.request).toHaveBeenCalledTimes(1)
  await f.remote.flush()
  expect(f.request).toHaveBeenCalledTimes(4)
  expect(f.request.mock.calls[1]).toEqual(f.request.mock.calls[0])
  expect(f.controller.getSnapshot().state.draft).toMatchObject({ name: '修改名称', description: '补充说明' })
  expect(f.controller.getSnapshot().state.presentation.catalogCollapsed).toBe(true)
  expect(f.host.inputSequence).toBe(3)
  f.controller.dispose()
})

it('宿主应用输入后回执丢失，重试只补确认并按序发送剩余输入', async () => {
  const f = fixture()
  const change = vi.spyOn(f.controller.actions, 'change')
  f.request.mockImplementationOnce(async (_operation, command) => {
    await f.deliver(command)
    throw new Error('回执丢失')
  })
  const actions = f.connect().actions
  const first = actions.change({ name: '已接收名称' })
  const second = actions.change({ description: '后续说明' })
  await Promise.allSettled([first, second])
  expect(f.connect().state.draft).toMatchObject({ name: '已接收名称', description: '后续说明' })
  await f.remote.flush()
  expect(change).toHaveBeenCalledTimes(2)
  expect(f.request.mock.calls[1]).toEqual(f.request.mock.calls[0])
  expect(f.host.inputSequence).toBe(2)
  expect(f.controller.getSnapshot().state.draft).toMatchObject({ name: '已接收名称', description: '后续说明' })
  f.controller.dispose()
})

it('收回窗口等待尚未开始上传的媒体编辑，并确认其最后一次草稿写入', async () => {
  const f = fixture()
  const actions = f.connect().actions
  let encode!: () => void
  const task = new Promise<void>(resolve => { encode = resolve }).then(() => actions.change({ description: '裁剪上传后的模板配置' }))
  f.remote.trackMediaTask(task)
  let returned = false
  const handoff = f.remote.flush().then(() => { returned = true })
  await Promise.resolve()
  expect(returned).toBe(false)
  expect(f.request).not.toHaveBeenCalled()
  encode()
  await handoff
  expect(f.controller.getSnapshot().state.draft?.description).toBe('裁剪上传后的模板配置')
  f.controller.dispose()
})

it('单步执行等待已提交的草稿输入，耗时派发不阻塞窗口交接', async () => {
  const f = fixture()
  const input = { schema_version: 7, client_request_id: 'step-request',
    step: { id: 'key', name: '', kind: 'keyboard.key' as const, action: { code: 'Enter' } } }
  let finish!: () => void
  f.request.mockImplementationOnce((_, command) => f.deliver(command))
    .mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ ok: true, value: { state: 'accepted' } })
    }))
  const changed = f.connect().actions.change({ description: '待确认的草稿编辑' })
  const running = f.remote.media.executePreviewStep!('preview', input)
  let handedOff = false
  const handoff = f.remote.flush().then(() => { handedOff = true })
  try {
    await changed
    await waitFor(() => expect(f.request).toHaveBeenCalledTimes(2))
    expect(f.request.mock.calls.map(([operation]) => operation)).toEqual(['command', 'binary'])
    await waitFor(() => expect(handedOff).toBe(true))
    expect(f.controller.getSnapshot().state.draft?.description).toBe('待确认的草稿编辑')
  } finally {
    finish?.()
    await Promise.allSettled([running, handoff])
    f.controller.dispose()
  }
})
