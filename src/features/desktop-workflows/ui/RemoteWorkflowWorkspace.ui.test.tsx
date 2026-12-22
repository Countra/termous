import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { RemoteError, type Inventory, type RemoteClient } from '#entities/remote-control'
import type { AutomationMessage } from '#common/remote-automation'
import type { Run, Script } from '#entities/desktop-workflow'
import { createRemoteWorkflow } from '../api/remoteWorkflow'
import { WorkflowExecution } from '../model/workspace/WorkflowExecution'
import { WorkflowController } from '../model/workspace/WorkflowController'
import { workflowLayoutStorageKey } from '../model/workspace/workflowLayoutPreferences'
import { useRemoteWorkflowData } from '../model/useRemoteWorkflowData'
import { RemoteWorkflowWorkspace } from './RemoteWorkflowWorkspace'
import { RemoteRunActions } from './execution/RemoteRunActions'
import { RunDialogView } from './execution/RunDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const script: Script = { id: 's', name: '远程测试', description: '', revision: 3, tags: [], created_at: '', updated_at: '' }
const definition = { schema_version: 1 as const, steps: [], parameters: [] }
const run: Run = { id: 'r', name: '远程测试', script_id: 's', version: 3, state: 'paused', phase: 'paused',
  executed: 0, assertions: 0, revision: 4, control_revision: 2, started_at: '2026-12-10T01:00:00Z' }
const access = { access: 'run' as const, exchange: false, analysis: false, revision: 4 }

function fixture(results: Record<string, unknown>) {
  const actions: AutomationMessage[] = []
  const client = {
    bridge: {}, connection: { id: 'test' }, onEvent: () => () => {},
    async request({ operation }: { operation: { case: string; value: AutomationMessage } }) {
      expect(operation.case).toBe('automation')
      const request = operation.value
      actions.push(request)
      const response = await results[request.action]
      if (response instanceof Error) throw response
      return { result: { case: 'automation', value: { payload: JSON.stringify(response) } } }
    },
  } as unknown as RemoteClient
  return { client, actions, remote: createRemoteWorkflow(client, access) }
}

function remoteEditor(width: number) {
  const other = { ...script, id: 'other', name: '另一个流程' }
  const steps = [{ id: 'wait', name: '等待启动', kind: 'delay', action: {}, delay_ms: 500 }]
  const results: Record<string, unknown> = {
    capabilities: { ...access, access: 'manage' }, list: [script, other], sessions: [], listRuns: [], hostSources: [],
    get: { script, version: { definition: { ...definition, steps }, number: 3 } },
  }
  const { client, actions } = fixture(results)
  const inventory = { automation: 'manage', revision: 4n, hosts: [] } as unknown as Inventory
  const measure = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width)
  const onDirtyChange = vi.fn()
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <RemoteWorkflowWorkspace client={client} inventory={inventory} deviceName="目标设备" memory={{}} onDirtyChange={onDirtyChange} onViewDesktop={vi.fn()} />
  </App></ConfigProvider>)
  return { other, results, actions, onDirtyChange, resize: (next: number) => { measure.mockReturnValue(next); fireEvent.resize(window) },
    close: () => { view.unmount(); measure.mockRestore() } }
}

it('远控选择流程后收起流程库，选中步骤和编辑属性时保留画面及草稿', async () => {
  const saved = localStorage.getItem(workflowLayoutStorageKey)
  const view = remoteEditor(620)
  try {
    const select = async () => fireEvent.click(await screen.findByRole('button', { name: script.name }))
    await select()
    const canvas = await screen.findByRole('region', { name: 'desktopWorkflow.editorCanvas' })
    expect(screen.getByRole('button', { name: 'desktopWorkflow.expandLibrary' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.expandProperties' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: /等待启动/ }))
    expect(screen.getByRole('region', { name: 'desktopWorkflow.steps' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.expandProperties' }))
    const input = await screen.findByRole('textbox', { name: 'desktopWorkflow.stepName' })
    expect(view.onDirtyChange).toHaveBeenLastCalledWith(false)
    fireEvent.change(input, { target: { value: '保留修改' } })
    expect(view.onDirtyChange).toHaveBeenLastCalledWith(true)
    fireEvent.keyDown(input, { key: 'Escape', keyCode: 27 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.collapseChain' }))
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.expandLibrary' }))
    await select()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.collapseChain' })).toBeVisible()
    expect(screen.getByText('保留修改')).toBeVisible()
    expect(view.actions.filter(item => item.action === 'get')).toHaveLength(1)
    expect(view.actions.some(item => item.action === 'start')).toBe(false)
    view.resize(1200)
    expect(screen.getByRole('textbox', { name: 'desktopWorkflow.stepName' })).toHaveValue('保留修改')
    expect(screen.getByRole('region', { name: 'desktopWorkflow.editorCanvas' })).toBe(canvas)
    expect(localStorage.getItem(workflowLayoutStorageKey)).toBe(saved)
  } finally { view.close() }
})

it('远控单栏选择步骤不收起宽屏执行链，跨断点保留正在编辑的属性抽屉', async () => {
  const view = remoteEditor(430)
  try {
    fireEvent.click(await screen.findByRole('button', { name: script.name }))
    fireEvent.click(await screen.findByRole('button', { name: /等待启动/ }))
    const canvas = screen.getByRole('region', { name: 'desktopWorkflow.editorCanvas' })
    expect(screen.getByRole('button', { name: 'desktopWorkflow.expandChain' })).toBeVisible()
    view.resize(1200)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.collapseChain' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.collapseProperties' }))
    view.resize(720)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.expandProperties' }))
    const input = await screen.findByRole('textbox', { name: 'desktopWorkflow.stepName' })
    fireEvent.change(input, { target: { value: '继续修改' } })
    view.resize(1200)
    expect(screen.getByRole('textbox', { name: 'desktopWorkflow.stepName' })).toBe(input)
    fireEvent.keyDown(input, { key: 'Escape', keyCode: 27 })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: 'desktopWorkflow.expandProperties' })).toBeVisible()
    expect(screen.getByText('继续修改')).toBeVisible()
    expect(screen.getByRole('region', { name: 'desktopWorkflow.editorCanvas' })).toBe(canvas)
  } finally { view.close() }
})

it('远控流程库可按 Escape 收起，切换执行记录不覆盖本机布局', async () => {
  const saved = localStorage.getItem(workflowLayoutStorageKey)
  const view = remoteEditor(740)
  try {
    fireEvent.click(await screen.findByRole('button', { name: script.name }))
    const expand = () => screen.getByRole('button', { name: 'desktopWorkflow.expandLibrary' })
    fireEvent.click(await screen.findByRole('button', { name: 'desktopWorkflow.expandLibrary' }))
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'desktopWorkflow.search' }), { key: 'Escape' })
    expect(expand()).toHaveFocus()
    fireEvent.click(expand())
    fireEvent.click(screen.getByText('desktopWorkflow.executionHistory'))
    expect(document.querySelector('[data-tour="automation-view"][data-active-view="runs"]')).toHaveAttribute('data-remote')
    fireEvent.click(expand())
    fireEvent.click(screen.getByText('desktopWorkflow.analysisWorkspace.workbench'))
    expect(document.querySelector('[data-tour="automation-view"][data-active-view="scripts"]')).toHaveAttribute('data-remote')
    expect(expand()).toBeVisible()
    expect(localStorage.getItem(workflowLayoutStorageKey)).toBe(saved)
    expect(view.actions.filter(item => item.action === 'get')).toHaveLength(1)
  } finally { view.close() }
})

it('远控流程加载失败时保留流程库，切换成功后恢复左侧步骤', async () => {
  const view = remoteEditor(1200)
  try {
    fireEvent.click(await screen.findByRole('button', { name: script.name }))
    fireEvent.click(await screen.findByRole('button', { name: 'desktopWorkflow.collapseChain' }))
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.expandLibrary' }))
    const other = screen.getByRole('button', { name: view.other.name })
    view.results.get = new RemoteError('remote_request_timeout')
    fireEvent.click(other)
    await waitFor(() => expect(other).not.toHaveAttribute('aria-busy'))
    expect(other).toBeVisible()
    view.results.get = { script: view.other, version: { definition, number: 3 } }
    fireEvent.click(other)
    expect(await screen.findByText('desktopWorkflow.addFirstStep')).toBeVisible()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.expandLibrary' })).toBeVisible()
    expect(screen.getByRole('region', { name: 'desktopWorkflow.editorCanvas' })).toBeVisible()
  } finally { view.close() }
})

it('远控首次进入先确认权限，目录就绪前保留工作台且不显示空数据', async () => {
  let grant!: () => void
  let finishList!: () => void
  let finishRuns!: () => void
  const { client, actions } = fixture({
    capabilities: new Promise(resolve => { grant = () => resolve({ ...access, access: 'manage' }) }),
    list: new Promise(resolve => { finishList = () => resolve([script]) }),
    listRuns: new Promise(resolve => { finishRuns = () => resolve([]) }),
    sessions: [], hostSources: [],
  })
  const inventory = { automation: 'manage', revision: 4n, hosts: [] } as unknown as Inventory
  render(<App><RemoteWorkflowWorkspace client={client} inventory={inventory} deviceName="目标设备"
    memory={{}} onViewDesktop={vi.fn()} /></App>)
  expect(screen.getByRole('status')).toHaveTextContent('desktopWorkflow.remote.loading')
  expect(actions.map(item => item.action)).toEqual(['capabilities'])
  await act(async () => grant())
  const title = await screen.findByText('desktopWorkflow.overviewTitle')
  expect(screen.queryByText('desktopWorkflow.remote.loading')).toBeNull()
  expect(screen.getByText('desktopWorkflow.loading')).toBeVisible()
  expect(screen.queryByText('desktopWorkflow.guide.compose')).toBeNull()
  const summary = screen.getByText('desktopWorkflow.runningNow').closest('[aria-busy]')
  expect(summary).toHaveAttribute('aria-busy', 'true')
  expect(summary).not.toHaveTextContent('0')
  await act(async () => finishList())
  expect(await screen.findByRole('button', { name: script.name })).toBeVisible()
  expect(screen.queryByText('desktopWorkflow.loading')).toBeNull()
  expect(summary).toHaveAttribute('aria-busy', 'true')
  expect(summary).toHaveTextContent('1')
  await act(async () => finishRuns())
  expect(screen.getByText('desktopWorkflow.overviewTitle')).toBe(title)
  expect(summary).toHaveAttribute('aria-busy', 'false')
  expect(screen.getByText('desktopWorkflow.guide.compose')).toBeVisible()
})

it('窄屏流程库首查失败时保留重试入口，恢复后轮询失败不清空已加载的流程', async () => {
  const view = remoteEditor(620)
  try {
    view.results.list = new RemoteError('remote_request_timeout')
    expect(await screen.findByText('desktopWorkflow.remote.scriptsFailed')).toBeVisible()
    expect(screen.queryByText('desktopWorkflow.noWorkflows')).toBeNull()
    const refresh = screen.getByRole('button', { name: 'desktopWorkflow.refresh' })
    view.results.list = [script]
    fireEvent.click(refresh)
    const item = await screen.findByRole('button', { name: script.name })
    view.results.list = new RemoteError('remote_request_timeout')
    fireEvent.click(refresh)
    await waitFor(() => expect(view.actions.filter(action => action.action === 'list')).toHaveLength(3))
    expect(item).toBeVisible()
    expect(screen.queryByText('desktopWorkflow.remote.scriptsFailed')).toBeNull()
  } finally { view.close() }
})

it('远控权限查询失败后仅在重试期间恢复加载提示', async () => {
  const results: Record<string, unknown> = { capabilities: new Error('timeout'), list: [script], listRuns: [], sessions: [] }
  const { client } = fixture(results)
  const inventory = { automation: 'run', revision: 4n, hosts: [] } as unknown as Inventory
  render(<App><RemoteWorkflowWorkspace client={client} inventory={inventory} deviceName="目标设备"
    memory={{}} onViewDesktop={vi.fn()} /></App>)
  const retry = await screen.findByRole('button', { name: 'app.retry' })
  expect(screen.queryByText('desktopWorkflow.remote.loading')).toBeNull()
  let grant!: () => void
  results.capabilities = new Promise(resolve => { grant = () => resolve(access) })
  fireEvent.click(retry)
  expect(screen.getByRole('status')).toHaveTextContent('desktopWorkflow.remote.loading')
  await act(async () => grant())
  expect(await screen.findByText(script.name)).toBeVisible()
  expect(screen.queryByText('desktopWorkflow.remote.loading')).toBeNull()
})

it('仅运行权限在窄屏直接显示流程库，没有流程时不引导用户新建', async () => {
  const { client } = fixture({ capabilities: access, list: [], listRuns: [], sessions: [] })
  const inventory = { automation: 'run', revision: 4n, hosts: [] } as unknown as Inventory
  const measure = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(620)
  try {
    render(<App><RemoteWorkflowWorkspace client={client} inventory={inventory} deviceName="目标设备"
      memory={{}} onViewDesktop={vi.fn()} /></App>)
    expect(await screen.findByRole('button', { name: 'desktopWorkflow.collapseLibrary' })).toBeVisible()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('desktopWorkflow.remote.noRunnable'))
    expect(screen.queryByText('desktopWorkflow.noWorkflows')).toBeNull()
    expect(screen.queryByText('desktopWorkflow.create')).toBeNull()
  } finally { measure.mockRestore() }
})

it('远控运行级展示可执行版本，不加载编辑器、OCR 设置和分析记录', async () => {
  const { client, actions } = fixture({ capabilities: access, list: [script], sessions: [], listRuns: [], hostSources: [],
    get: { script, version: { definition, number: 3 } } })
  const inventory = { automation: 'run', revision: 4n, hosts: [] } as unknown as Inventory
  render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <RemoteWorkflowWorkspace client={client} inventory={inventory} deviceName="目标设备" memory={{}} onViewDesktop={vi.fn()} />
  </App></ConfigProvider>)
  fireEvent.click(await screen.findByText(script.name))
  expect(await screen.findByText('desktopWorkflow.startRun · v3')).toBeEnabled()
  expect(screen.queryByText('desktopWorkflow.create')).toBeNull()
  expect(actions.map(item => item.action).sort()).toEqual(['capabilities', 'get', 'list', 'listRuns', 'sessions'])
  fireEvent.click(screen.getByText('desktopWorkflow.startRun · v3'))
  await waitFor(() => expect(actions.some(item => item.action === 'hostSources')).toBe(true))
})

it('权限清单与被控端版本不一致时，禁止恢复草稿或读取上次运行', async () => {
  const { client, actions } = fixture({ capabilities: { ...access, access: 'manage', revision: 5 } })
  const inventory = { automation: 'manage', revision: 4n, hosts: [] } as unknown as Inventory
  render(<App><RemoteWorkflowWorkspace client={client} inventory={inventory} deviceName="目标设备"
    memory={{ pending: 'old-request' }} onViewDesktop={vi.fn()} /></App>)
  expect(await screen.findByText('desktopWorkflow.remote.unavailable')).toBeInTheDocument()
  expect(screen.queryByText('desktopWorkflow.remote.loading')).toBeNull()
  expect(actions.map(item => item.action)).toEqual(['capabilities'])
})

it('远程草稿保存回执丢失后复用原编号，重新编辑时再生成新编号', async () => {
  const { client, actions } = fixture({ save: new RemoteError('remote_request_failed', true) })
  const create = () => new WorkflowController(createRemoteWorkflow(client, { ...access, access: 'manage' }).gateway)
  const first = create()
  first.actions.create('草稿')
  await first.actions.save()
  const draft = first.getSnapshot().state.draft
  first.dispose()
  const second = create()
  second.restoreRemoteDraft(draft)
  await second.actions.save()
  second.actions.change({ name: '另一个名称' })
  await second.actions.save()
  expect(actions.map(item => item.action)).toEqual(['save', 'save', 'save'])
  expect(actions[0].operationId).toBe(actions[1].operationId)
  expect(actions[2].operationId).not.toBe(actions[0].operationId)
  second.dispose()
})

it('会话和执行记录独立更新，慢查询不阻塞另一侧，失效会话及时移除', async () => {
  vi.useFakeTimers()
  const session = { id: 'session', profile_name: '工作机', protocol: 'rdp', connection_generation: 1, status: 'ready' } as const
  const results: Record<string, unknown> = { list: [script], listRuns: [], sessions: [session] }
  const { remote, client } = fixture(results)
  let finishHistory!: (runs: Run[]) => void
  vi.spyOn(remote.gateway, 'listRuns').mockImplementationOnce(() => new Promise(resolve => { finishHistory = resolve }))
  const view = renderHook(() => useRemoteWorkflowData(remote, client))
  const tick = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  try {
    await tick(600)
    expect(view.result.current.sessionStatus).toBe('ready')
    expect(view.result.current.data.sessions).toEqual([session])
    expect(view.result.current.data.loading).toBe(true)
    await act(async () => { finishHistory([]) })
    let failSessions!: (error: Error) => void
    vi.spyOn(remote, 'sessions').mockImplementationOnce(() => new Promise((_, reject) => { failSessions = reject }))
    results.listRuns = [run]
    await tick(5100)
    expect(view.result.current.data.runs).toEqual([run])
    expect(view.result.current.sessionStatus).toBe('ready')
    await tick(400)
    expect(view.result.current.sessionStatus).toBe('loading')
    expect(view.result.current.data.sessions).toEqual([session])
    await act(async () => { failSessions(new RemoteError('remote_resource_forbidden')) })
    expect(view.result.current.sessionStatus).toBe('failed')
    expect(view.result.current.data.sessions).toEqual([])
    expect(view.result.current.data.runs).toEqual([run])
    await tick(5000)
    expect(view.result.current.sessionStatus).toBe('ready')
    expect(view.result.current.data.sessions).toEqual([session])
  } finally { view.unmount(); vi.useRealTimers() }
})

it('来源响应缺少目标身份或连接代次时拒绝进入选择器', async () => {
  const { remote } = fixture({ hostSources: [{ name: '窗口', read_only: false, target: {} }],
    sessions: [{ id: 's', protocol: 'rdp', profile_name: '工作机', status: 'ready' }] })
  await expect(remote.gateway.hostSources!()).rejects.toMatchObject({ code: 'desktop_invalid_response' })
  await expect(remote.sessions()).rejects.toMatchObject({ code: 'desktop_invalid_response' })
})

it('加载更早记录按末条与授权版本翻页，失败保留游标，首屏轮询期间不漏项、不重复翻页', async () => {
  const page = (first: number, count = 100) => Array.from({ length: count }, (_, i) => ({ ...run, id: 'r' + (first - i) }))
  const results: Record<string, unknown> = { list: [], listRuns: page(200), sessions: [] }
  const { client, actions } = fixture(results)
  const remote = createRemoteWorkflow(client, { ...access, revision: 4 })
  vi.useFakeTimers()
  try {
    const { result, unmount } = renderHook(() => useRemoteWorkflowData(remote, client))
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(result.current.data.runs).toHaveLength(100)
    results.listRuns = new RemoteError('remote_request_timeout')
    await act(async () => { result.current.pagination!.load(); result.current.pagination!.load() })
    expect(result.current.pagination?.failed).toBe(true)
    results.listRuns = page(100)
    await act(async () => { result.current.pagination!.load() })
    expect(result.current.data.runs).toHaveLength(200)
    results.listRuns = page(201)
    await act(async () => vi.advanceTimersByTimeAsync(1500))
    expect(result.current.data.runs.map(item => item.id)).toEqual(page(201, 201).map(item => item.id))
    results.listRuns = page(0, 1)
    await act(async () => { result.current.pagination!.load() })
    expect(result.current.pagination).toBeUndefined()
    expect(result.current.data.runs).toHaveLength(202)
    expect(actions.filter(item => item.action === 'listRuns').map(item => JSON.parse(item.payload))).toEqual([
      {}, { query: { before: 'r101', revision: 4 } }, { query: { before: 'r101', revision: 4 } }, {},
      { query: { before: 'r1', revision: 4 } },
    ])
    unmount()
  } finally { vi.useRealTimers() }
})

it('远控空参数与步骤兼容旧版空值，未来格式和未知步骤不进入编辑器', async () => {
  const gateway = (value: unknown) => fixture({ get: { script, version: { definition: value, number: 3 } } }).remote.gateway
  const result = await gateway({ schema_version: 1, parameters: null, steps: null }).get('s')
  expect(result.version.definition).toEqual(definition)
  for (const value of [{ schema_version: 8 }, { schema_version: 7, steps: [{ kind: 'unknown' }] }]) {
    await expect(gateway(value).get('s')).rejects.toMatchObject({ code: 'workflow_schema_unsupported' })
  }
})

it('远程重连只核对未决启动回执，结果明确后展示原任务报告', async () => {
  const { client, actions } = fixture({ capabilities: access, receipt: run, run: { run, steps: [] },
    list: [script], sessions: [], listRuns: [run] })
  const memory = { pending: 'start-id', run: undefined }
  const inventory = { automation: 'run', revision: 4n, hosts: [] } as unknown as Inventory
  render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <RemoteWorkflowWorkspace client={client} inventory={inventory} deviceName="目标设备" memory={memory} onViewDesktop={vi.fn()} />
  </App></ConfigProvider>)
  await waitFor(() => expect(actions.some(item => item.action === 'run')).toBe(true))
  expect(memory).toMatchObject({ pending: undefined, run: run.id })
  expect(actions.filter(item => item.action === 'receipt')).toHaveLength(1)
  expect(actions.some(item => item.action === 'start')).toBe(false)
})

it('切换目标后旧预检不能放行，预检不携带运行参数', async () => {
  const { remote } = fixture({})
  const pending = new Map<string, (value: { name: string; protocol: string }) => void>()
  const inspect = vi.spyOn(remote, 'preflight').mockImplementation(input => new Promise(resolve => {
    pending.set(input.profile_id!, resolve)
  }))
  const launch = (id: string) => ({
    debug: false, script, definition, keep: false, takeover: false, busy: false,
    target: { mode: 'profile' as const, id }, parameters: { arg: 'value' },
  })
  const profiles = ['a', 'b'].map(id => ({ id, name: id, protocol: 'rdp' as const }))
  const onSubmit = vi.fn()
  const dialog = (id: string) => <RunDialogView remote={remote} launch={launch(id)}
    environment={{ sessions: [], profiles }} onTargetChange={vi.fn()} onChange={vi.fn()} onSubmit={onSubmit} onClose={vi.fn()} />
  const view = render(dialog('a'))
  expect(await screen.findByText('desktopWorkflow.remote.checking')).toBeInTheDocument()
  view.rerender(dialog('b'))
  await act(async () => pending.get('a')!({ name: 'a', protocol: 'rdp' }))
  const submit = screen.getByRole('button', { name: 'desktopWorkflow.run' })
  expect(submit).toBeDisabled()
  await act(async () => pending.get('b')!({ name: 'b', protocol: 'rdp' }))
  expect(submit).toBeEnabled()
  expect(inspect.mock.calls.map(([input]) => input.parameters)).toEqual([{}, {}])
  fireEvent.click(submit)
  expect(onSubmit).toHaveBeenCalledTimes(1)
})

it('远控启动结果不明时只查询原请求编号，禁止重复启动', async () => {
  const { remote, actions } = fixture({ start: new RemoteError('remote_request_failed', true), receipt: run })
  const started = vi.fn()
  const execution = new WorkflowExecution(remote.gateway, started)
  execution.environment = { sessions: [], profiles: [{ id: 'target', protocol: 'rdp', name: 'desktop' }] }
  execution.open(script, definition, { mode: 'profile', id: 'target' }, false)
  await execution.start()
  expect(execution.getSnapshot().launch?.request).toBeDefined()
  await execution.start()
  expect(actions.map(item => item.action)).toEqual(['start', 'receipt'])
  expect(JSON.parse(actions[1].payload)).toEqual({ id: actions[0].operationId })
  expect(started).toHaveBeenCalledExactlyOnceWith(run)
  execution.dispose()
})

it('查看远程报告按当前运行获取证据，只提交已展示的控制修订', async () => {
  const { remote, actions } = fixture({ run: { run, steps: [{ asset_id: 'evidence' }] }, asset: { data: 'AQID' }, control: run })
  await remote.gateway.run('r')
  expect((await remote.gateway.asset('evidence')).size).toBe(3)
  await remote.gateway.control('r', 'request', 'cancel')
  expect(JSON.parse(actions[1].payload)).toEqual({ id: 'evidence', input: { run_id: 'r' } })
  expect(JSON.parse(actions[2].payload)).toEqual({ id: 'r', control_revision: 2, action: 'cancel' })
  expect(actions[2].operationId).toBe('request')
})

it('离开工作台中止进行中的大对象分片，但仍允许释放已经打开的预览', async () => {
  const { actions, remote } = fixture({ 'content.put': {}, 'content.close': {}, closePreview: {} })
  const operation = remote.gateway.validate({ ...definition, steps: [
    { id: 'text', kind: 'keyboard.text', name: '', action: { text: '测试'.repeat(3000) } },
  ] })
  remote.dispose()
  await expect(operation).rejects.toMatchObject({ name: 'AbortError' })
  await remote.gateway.closePreview('preview')
  expect(actions.map(item => item.action)).toEqual(['content.put', 'content.close', 'closePreview'])
})

it('目标权限失效立即移除旧报告和操作入口，短暂超时保留上次成功结果', async () => {
  const results: Record<string, unknown> = { run: { run, steps: [] } }
  const { remote } = fixture(results)
  const execution = new WorkflowExecution(remote.gateway, vi.fn())
  execution.selectReport(run.id, true)
  await waitFor(() => expect(execution.getSnapshot().report.value?.run.id).toBe(run.id))
  results.run = new RemoteError('remote_request_timeout')
  await execution.refreshReport()
  expect(execution.getSnapshot().report.value?.run.id).toBe(run.id)
  results.run = new RemoteError('remote_resource_forbidden')
  await execution.refreshReport()
  expect(execution.getSnapshot().report.value).toBeUndefined()
  expect(execution.getSnapshot().report.error?.code).toBe('remote_resource_forbidden')
  execution.dispose()
})

it('长步骤只发起一次，等待期间按原编号查询回执', async () => {
  const { remote, actions } = fixture({ executePreviewStep: { state: 'processing' }, previewReceipt: { state: 'accepted' } })
  vi.useFakeTimers()
  try {
    const task = remote.gateway.executePreviewStep!('preview', {
      client_request_id: 'operation', schema_version: 1,
      step: { id: 'step', name: '点击', kind: 'pointer.click', action: {} },
    })
    await vi.advanceTimersByTimeAsync(1000)
    expect(await task).toEqual({ state: 'accepted' })
    expect(actions.map(item => item.action)).toEqual(['executePreviewStep', 'previewReceipt'])
    expect(JSON.parse(actions[1].payload)).toEqual({ id: 'preview', input: { client_request_id: 'operation' } })
  } finally { vi.useRealTimers() }
})

it('解锁确认等待实际预览加载，提交只包含最新帧编号和待办修订', async () => {
  const { remote, actions } = fixture({ runPreview: { image: 'AQID', frame_id: 'latest' }, answer: {} })
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview', revokeObjectURL })
  const refresh = vi.fn().mockResolvedValue(undefined)
  try {
    render(<RemoteRunActions remote={remote} run={{ ...run, pending: { id: 'pending', kind: 'unlock', revision: 4 } }} refresh={refresh} />)
    const confirm = screen.getByText('desktopWorkflow.remote.confirmFrame').closest('button')
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByText('desktopWorkflow.remote.preview'))
    const preview = await screen.findByAltText('desktopWorkflow.remote.preview')
    expect(confirm).toBeDisabled()
    fireEvent.load(preview)
    await waitFor(() => expect(screen.getByRole('button', { name: 'desktopWorkflow.remote.confirmFrame' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.remote.confirmFrame' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(actions.map(item => item.action)).toEqual(['runPreview', 'answer'])
    expect(JSON.parse(actions[1].payload)).toEqual({ id: 'r', input: { accept: true, revision: 4, id: 'pending', frame_id: 'latest' } })
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview'))
  } finally { vi.unstubAllGlobals() }
})
