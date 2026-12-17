import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import { describe, expect, it, vi } from 'vitest'
import { screenAnalysisDefaults, type AnalysisRecord, type HostDesktopTarget } from '#common/contracts'
import type { Definition, Run, Script, WorkflowGateway } from '#entities/desktop-workflow'
import type { RemoteDesktopAccessProfile, RemoteDesktopSession } from '#entities/remote-desktop'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { sessionTarget, type WorkflowTarget } from '../model/target'
import { RunDialogView } from './execution/RunDialog'
import { WorkflowWorkspace } from './WorkflowWorkspace'
import { RunReportView } from './execution/RunReport'
import { WorkflowExecution } from '../model/workspace/WorkflowExecution'
import type { WorkflowProfile, WorkflowSession } from '../model/workspace/types'
import { ParameterDialog } from './editor/ParameterDialog'
import { ScreenshotEditor } from './editor/ScreenshotEditor'
import { StepProperties } from './editor/StepProperties'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
class SocketFixture {
  static current: SocketFixture
  constructor() { SocketFixture.current = this }
  onopen?: () => void; onclose?: () => void; onmessage?: () => void
  close() {}
}
function gateway(): WorkflowGateway {
  return { list: vi.fn().mockResolvedValue([]), listRuns: vi.fn().mockResolvedValue([]), get: vi.fn(), save: vi.fn(), remove: vi.fn(), versionHistory: vi.fn(), version: vi.fn(), deleteVersions: vi.fn(), runDefinition: vi.fn(), restore: vi.fn(), validate: vi.fn().mockResolvedValue([]), upload: vi.fn(), asset: vi.fn(), ocrDefaults: vi.fn().mockResolvedValue({text_confidence:.5,ocr_max_side:1600}), previewOCR: vi.fn(), ocrReport: vi.fn(), openPreview: vi.fn(), closePreview: vi.fn(), capture: vi.fn(), match: vi.fn(), validateAnalysisAction: vi.fn(), analysisFull: vi.fn(), renderAnalysisImage: vi.fn(), submitAnalysis: vi.fn(), getAnalysis: vi.fn(), listAnalyses: vi.fn(), cancelAnalysis: vi.fn(), clearAnalyses: vi.fn(), analysisElements: vi.fn(), analysisElement: vi.fn(), analysisSpans: vi.fn(), analysisSpan: vi.fn(), analysisGeometry: vi.fn(), analysisDiagnostics: vi.fn(), exportAnalysis: vi.fn(), analysisStorage: vi.fn(), analysisImage: vi.fn(), deleteAnalysis: vi.fn().mockResolvedValue(undefined), run: vi.fn(), start: vi.fn(), control: vi.fn(), eventsURL: () => 'ws://127.0.0.1/events' }
}
const wrapper = ({ children }: { children: React.ReactNode }) => <ConfigProvider theme={{ token: { motion: false } }}><App>{children}</App></ConfigProvider>

// 测试装配真实执行模型与展示组件；生产环境统一由流程宿主持有状态。
function RunDialog({ target, onTargetChange, gateway, script, definition, sessions, profiles, debug, onStarted, onClose }: {
  target: WorkflowTarget; onTargetChange: (target: WorkflowTarget) => void; gateway: WorkflowGateway; script: Script; definition: Definition
  sessions: WorkflowSession[]; profiles: WorkflowProfile[]; debug: boolean; onStarted: (run: Run) => void; onClose: () => void
}) {
  const started = useRef(onStarted); started.current = onStarted
  const controller = useMemo(() => new WorkflowExecution(gateway, run => started.current(run)), [gateway])
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const opening = useRef({ script, definition, target, debug }); opening.current = { script, definition, target, debug }
  useLayoutEffect(() => { const value = opening.current; controller.open(value.script, value.definition, value.target, value.debug) }, [controller])
  useLayoutEffect(() => { controller.environment = { sessions, profiles }; controller.change({ target }) }, [controller, sessions, profiles, target])
  useEffect(() => () => controller.dispose(), [controller])
  return state.launch && <RunDialogView launch={state.launch} environment={{ sessions, profiles }} onTargetChange={value => { controller.change({ target: value }); onTargetChange(value) }} onChange={controller.change} onSubmit={controller.start} onClose={onClose} />
}

function RunReport({ gateway, id, revision, active = true, onView }: { gateway: WorkflowGateway; id?: string; revision: number; active?: boolean; onView: (session: string) => void | Promise<void> }) {
  const controller = useMemo(() => new WorkflowExecution(gateway, () => {}), [gateway])
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)
  const scope = useRef({ id, active }); scope.current = { id, active }
  useEffect(() => { controller.selectReport(id, active); return () => controller.dispose() }, [controller, id, active, revision])
  const viewDesktop = async (session: string) => {
    const current = scope.current
    try { await onView(session) } catch (reason) { if (scope.current === current) controller.reportError(reason) }
  }
  return <RunReportView gateway={gateway} id={id} active={active} report={state.report} onControl={controller.control} onRefresh={() => controller.refreshReport(true)} onView={viewDesktop} />
}

describe('桌面脚本手动管理', () => {
  it('切换流程只标记目标条目，保留当前内容并忽略被替换的请求', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const scripts: Script[] = ['巡检流程', '对账流程', '归档流程'].map((name, index) => ({
      id: String(index), name, description: '', tags: [], revision: 1, created_at: '', updated_at: '',
    }))
    const detail = (script: Script): Awaited<ReturnType<WorkflowGateway['get']>> => ({
      script, version: { script_id: script.id, number: 1, created_at: '', definition: { schema_version: 1, parameters: [], steps: [] } },
    })
    let finishSecond!: () => void
    let finishThird!: () => void
    const second = new Promise<ReturnType<typeof detail>>(resolve => { finishSecond = () => resolve(detail(scripts[1])) })
    const third = new Promise<ReturnType<typeof detail>>(resolve => { finishThird = () => resolve(detail(scripts[2])) })
    vi.mocked(api.list).mockResolvedValue(scripts)
    vi.mocked(api.get).mockResolvedValueOnce(detail(scripts[0])).mockReturnValueOnce(second).mockReturnValueOnce(third)
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={vi.fn()} onViewDesktop={vi.fn()} />, { wrapper })
    try {
      const firstRow = await screen.findByRole('button', { name: '巡检流程' })
      fireEvent.click(firstRow)
      const previousTitle = await screen.findByRole('heading', { name: '巡检流程' })
      fireEvent.click(firstRow)
      expect(api.get).toHaveBeenCalledTimes(1)
      const save = screen.getByRole('button', { name: 'desktopWorkflow.save' })
      const secondRow = screen.getByRole('button', { name: '对账流程' })
      const thirdRow = screen.getByRole('button', { name: '归档流程' })
      fireEvent.click(secondRow)
      expect(secondRow).toHaveAttribute('aria-busy', 'true')
      expect(firstRow).toHaveAttribute('aria-current', 'true')
      expect(thirdRow).toBeEnabled()
      expect(save.classList.contains('ant-btn-loading')).toBe(false)
      fireEvent.click(secondRow)
      expect(api.get).toHaveBeenCalledTimes(2)

      fireEvent.click(thirdRow)
      expect(vi.mocked(api.get).mock.calls[1][1]?.aborted).toBe(true)
      expect(thirdRow).toHaveAttribute('aria-busy', 'true')
      await act(async () => finishSecond())
      expect(previousTitle).toBeInTheDocument()
      expect(thirdRow).toHaveAttribute('aria-busy', 'true')

      await act(async () => finishThird())
      expect(await screen.findByRole('heading', { name: '归档流程' })).toBeInTheDocument()
      expect(thirdRow).toHaveAttribute('aria-current', 'true')
      expect(thirdRow).not.toHaveAttribute('aria-busy')
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })

  it.each([1, 4] as const)('Schema v%i 只提供兼容的窗口分组升级', async schemaVersion => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    api.elements = {
      sources: vi.fn().mockResolvedValue([]), open: vi.fn(), close: vi.fn(), capture: vi.fn(), inspect: vi.fn(),
      resolve: vi.fn(), read: vi.fn(), write: vi.fn(), receipt: vi.fn(),
    }
    const step: Definition['steps'][number] = schemaVersion === 1
      ? { id: 'input', kind: 'keyboard.key', name: '按键', action: { code: 'Enter' } }
      : { id: 'element', kind: 'element.action', name: '后台点击', action: {},
        element: { selector: { role: 'button', name: '确定' }, action: { kind: 'click' } } }
    const script: Script = { id: 'window-upgrade', name: '原有工作流', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.list).mockResolvedValue([script])
    vi.mocked(api.get).mockResolvedValue({ script, version: { script_id: script.id, number: 1, created_at: '',
      definition: { schema_version: schemaVersion, parameters: [], steps: [step] } } })
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={vi.fn()} onViewDesktop={vi.fn()} />, { wrapper })
    try {
      fireEvent.click(await screen.findByRole('button', { name: /原有工作流/ }))
      const chain = await screen.findByRole('region', { name: 'desktopWorkflow.steps' })
      fireEvent.click(within(chain).getByRole('button', { name: 'desktopWorkflow.addStep' }))
      const menu = await screen.findByRole('menu')
      const windowItem = 'desktopWorkflow.kinds.window_scope'
      if (schemaVersion === 1) {
        expect(within(menu).getByRole('menuitem', { name: 'desktopWorkflow.kinds.keyboard_key' })).not.toHaveAttribute('aria-disabled', 'true')
        expect(within(menu).queryByRole('menuitem', { name: windowItem })).not.toBeInTheDocument()
        return
      }
      fireEvent.click(within(menu).getByRole('menuitem', { name: windowItem }))
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.moreActions' }))
      fireEvent.click(await screen.findByText('desktopWorkflow.validate'))
      await waitFor(() => expect(api.validate).toHaveBeenCalledWith(expect.objectContaining({
        schema_version: 5,
        steps: [expect.objectContaining({ kind: 'window.scope', steps: [step] }),
          expect.objectContaining({ kind: 'window.scope', steps: [] })],
      })))
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })

  it('普通窗口步骤默认显示目标截图，选中控件步骤才自动分析', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const target: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core', host: { id: 'window', kind: 'window', generation: 1, title: '目标文档' } }
    const script: Script = { id: 'window-preview', name: '窗口预览流程', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    const definition: Definition = { schema_version: 6, parameters: [], steps: [{
      id: 'group', kind: 'window.scope', name: '目标窗口组', action: {}, window_rule: { application_id: 'editor', title_match: 'any' },
      steps: [
        { id: 'activate', kind: 'window.activate', name: '聚焦目标', action: {} },
        { id: 'wait', kind: 'delay', name: '等待目标', action: {}, delay_ms: 100 },
        { id: 'read', kind: 'element.read', name: '读取目标控件', action: {}, element: { selector: { role: 'button', name: '保存' } } },
      ],
    }] }
    vi.mocked(api.list).mockResolvedValue([script])
    vi.mocked(api.get).mockResolvedValue({ script, version: { script_id: script.id, number: 1, created_at: '', definition } })
    vi.mocked(api.openPreview).mockResolvedValue({ id: 'screenshot-preview', state: 'ready' })
    vi.mocked(api.closePreview).mockResolvedValue(undefined)
    vi.mocked(api.capture).mockResolvedValue({
      blob: new Blob(['截图'], { type: 'image/png' }),
      metadata: { width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 1, display_epoch: 1,
        frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '' },
    })
    const open = vi.fn(async () => ({ id: 'element-preview', state: 'ready' }))
    const inspect = vi.fn(async () => ({ nodes: [], truncated: false }))
    api.elements = {
      sources: vi.fn().mockResolvedValue([{ target, name: '目标文档', read_only: false }]),
      resolveWindows: vi.fn().mockResolvedValue([{ scope_id: 'group', state: 'matched', selected: { target } }]),
      open, inspect, close: vi.fn().mockResolvedValue(undefined), capture: vi.fn().mockRejectedValue(new Error('无图像')),
      resolve: vi.fn(), read: vi.fn(), write: vi.fn(), receipt: vi.fn(),
    }
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={vi.fn()} onViewDesktop={vi.fn()} />, { wrapper })
    try {
      fireEvent.click(await screen.findByRole('button', { name: /窗口预览流程/ }))
      fireEvent.click(await screen.findByRole('button', { name: /^目标窗口组/ }))
      const frame = await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
      for (const name of [/^聚焦目标/, /^等待目标/]) {
        fireEvent.click(screen.getByRole('button', { name }))
        expect(screen.getByRole('img', { name: 'desktopWorkflow.readonlyScreen' })).toHaveAttribute('src', frame.getAttribute('src'))
      }
      expect(api.openPreview).toHaveBeenCalledExactlyOnceWith('', 0, target)
      expect(api.capture).toHaveBeenCalledExactlyOnceWith('screenshot-preview', expect.any(AbortSignal))
      expect(screen.getByRole('button', { name: 'desktopWorkflow.windows.analyzeControls' })).toBeEnabled()
      expect(open).not.toHaveBeenCalled()
      expect(inspect).not.toHaveBeenCalled()

      fireEvent.click(screen.getByRole('button', { name: /^读取目标控件/ }))
      await waitFor(() => expect(inspect).toHaveBeenCalledOnce())
      expect(open).toHaveBeenCalledExactlyOnceWith(target)
      expect(api.closePreview).toHaveBeenCalledExactlyOnceWith('screenshot-preview')
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })

  it('控件设值只接受字符串参数绑定', async () => {
    const onChange = vi.fn()
    render(<StepProperties step={{ id: 'write-text', name: '', kind: 'element.action', action: {},
      element: { selector: { role: 'textfield', name: '编辑器' }, action: { kind: 'set_value', value: '默认值' } } }}
      parameters={[{ id: 'text', name: '字符串参数', type: 'string' }, { id: 'count', name: '数字参数', type: 'number' }]}
      onChange={onChange} />, { wrapper })
    fireEvent.click(screen.getByRole('button', { name: /desktopWorkflow.bindings/ }))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'desktopWorkflow.fields.element_value' }))
    fireEvent.click(await screen.findByText('字符串参数'))
    expect(screen.queryByText('数字参数')).not.toBeInTheDocument()
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      bindings: { element_value: 'text' },
      element: { selector: { role: 'textfield', name: '编辑器' }, action: { kind: 'set_value', value: undefined } },
    }))
  })

  it('后台选择选项可绑定字符串，绑定后清除旧字面量', async () => {
    const onChange = vi.fn()
    render(<StepProperties step={{ id: 'choose', name: '', kind: 'element.action', action: {}, element: {
      selector: { role: 'combobox', name: '语言' }, action: { kind: 'select', option: '默认语言' },
    } }} parameters={[{ id: 'chosen', name: '语言参数', type: 'string' }, { id: 'number', name: '数字参数', type: 'number' }]}
      onChange={onChange} />, { wrapper })
    expect(screen.getByRole('textbox', { name: 'desktopWorkflow.elements.option' })).toHaveValue('默认语言')
    fireEvent.click(screen.getByRole('button', { name: /desktopWorkflow.bindings/ }))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'desktopWorkflow.fields.element_option' }))
    fireEvent.click(await screen.findByText('语言参数'))
    expect(screen.queryByText('数字参数')).not.toBeInTheDocument()
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ bindings: { element_option: 'chosen' }, element: {
      selector: { role: 'combobox', name: '语言' }, action: { kind: 'select', option: undefined },
    } }))
  })

  it('从工作区进入分析记录，无桌面连接也能通过控制器加载列表和详情', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const record: AnalysisRecord = { id: 'analysis-history', state: 'succeeded', stage: 'complete',
      creator: { origin: 'local' }, source: { kind: 'preview', id: 'closed-preview', name: '已断开的测试桌面' },
      parameters: screenAnalysisDefaults, parameter_source: 'settings', settings_revision: 1,
      created_at: '2026-10-23T00:00:00Z', expires_at: '2026-10-30T00:00:00Z',
      reused: false, reuse_allowed: true, duration_ms: 10, inference_ms: 5, schema_version: 2,
      summary: { element_count: 0, region_count: 0, text_count: 0, ocr_span_count: 0, truncated: false, truncation_reasons: [] } }
    vi.mocked(api.listAnalyses).mockResolvedValue({ items: [record], total: 1, limited_by_inference: false })
    vi.mocked(api.getAnalysis).mockResolvedValue(record)
    vi.mocked(api.analysisElements).mockResolvedValue({ items: [], total: 0, limited_by_inference: false })
    vi.mocked(api.analysisGeometry).mockResolvedValue([])
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={() => undefined} onViewDesktop={() => undefined} />, { wrapper })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.analysisWorkspace.title' }))
      fireEvent.click(screen.getByRole('tab', { name: 'desktopWorkflow.analysisWorkspace.expandHistory' }))
      fireEvent.click(await screen.findByRole('button', { name: /已断开的测试桌面/ }))
      expect(screen.queryByText('desktopWorkflow.analysisWorkspace.readonly')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'desktopWorkflow.analysis.usePoint' })).not.toBeInTheDocument()
      await waitFor(() => expect(api.analysisElements).toHaveBeenCalledWith(record.id, { cursor: undefined, limit: 20 }, expect.any(AbortSignal)))
      expect(api.getAnalysis).toHaveBeenCalledWith(record.id, expect.any(AbortSignal))
      expect(screen.queryByText('analysisCenter.readFailed')).not.toBeInTheDocument()
      expect(api.openPreview).not.toHaveBeenCalled()
    } finally { view.unmount(); vi.unstubAllGlobals() }
    expect(api.cancelAnalysis).not.toHaveBeenCalled()
    expect(api.deleteAnalysis).not.toHaveBeenCalled()
  })

  it('校验反馈使用消息提示，重复校验可再次显示，诊断可以定位步骤且不占据编排区域', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const script: Script = { id: 'validation', name: '校验流程', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.list).mockResolvedValue([script])
    vi.mocked(api.get).mockResolvedValue({ script, version: { script_id: script.id, number: 1, created_at: '', definition: { schema_version: 1, parameters: [], steps: [{ id: 'delay', name: '等待服务', kind: 'delay', action: {}, delay_ms: 1000 }] } } })
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={() => undefined} onViewDesktop={() => undefined} />, { wrapper })
    const validate = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.moreActions' }))
      fireEvent.click(await screen.findByText('desktopWorkflow.validate'))
    }
    try {
      fireEvent.click(await screen.findByRole('button', { name: /校验流程/ }))
      await screen.findByRole('button', { name: 'desktopWorkflow.editName' })
      await validate()
      expect(await screen.findByText('desktopWorkflow.validationPassed')).toBeVisible()
      expect(within(screen.getByRole('main')).queryByText('desktopWorkflow.validationPassed')).not.toBeInTheDocument()
      vi.mocked(api.validate).mockResolvedValue([{ step_id: 'delay', field: 'delay_ms', code: 'invalid_delay' }])
      for (let i = 0; i < 2; i++) {
        await validate()
        const diagnostic = await screen.findByRole('button', { name: /等待服务.*desktopWorkflow.diagnostics.invalid_delay/ })
        fireEvent.click(diagnostic)
        expect(screen.getByRole('textbox', { name: 'desktopWorkflow.stepName' })).toHaveValue('等待服务')
        expect(within(screen.getByRole('main')).queryByText('desktopWorkflow.validationFailed')).not.toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.closeValidation' }))
        await waitFor(() => expect(screen.queryByText('desktopWorkflow.validationFailed')).not.toBeInTheDocument())
      }
      expect(api.validate).toHaveBeenCalledTimes(3)
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })

  it('保存失败通过消息提示且保留草稿，重试后可正常保存', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    vi.mocked(api.save).mockRejectedValueOnce(new Error('保存失败，请重试')).mockResolvedValue({ id: 'saved', revision: 1 } as Script)
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={() => undefined} onViewDesktop={() => undefined} />, { wrapper })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.create' }))
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.save' }))
      expect(await screen.findByText('保存失败，请重试')).toBeVisible()
      expect(within(screen.getByRole('main')).queryByText('保存失败，请重试')).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'desktopWorkflow.editName' })).toHaveTextContent('desktopWorkflow.newScript')
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.save' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).toBeEnabled())
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })

  it('折叠流程库后保留草稿和搜索，展开不会重新加载或发起执行', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={() => undefined} onViewDesktop={() => undefined} />, { wrapper })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.create' }))
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.editName' }))
      fireEvent.change(screen.getByRole('textbox', { name: 'desktopWorkflow.scriptName' }), { target: { value: '折叠后保留草稿' } })
      fireEvent.change(screen.getByRole('textbox', { name: 'desktopWorkflow.search' }), { target: { value: '保留筛选' } })
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.collapseLibrary' }))
      expect(screen.queryByRole('textbox', { name: 'desktopWorkflow.search' })).not.toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'desktopWorkflow.scriptName' })).toHaveValue('折叠后保留草稿')
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.expandLibrary' }))
      expect(screen.getByRole('textbox', { name: 'desktopWorkflow.search' })).toHaveValue('保留筛选')
      expect(api.get).not.toHaveBeenCalled()
      expect(api.start).not.toHaveBeenCalled()
      expect(api.save).not.toHaveBeenCalled()
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })

  it('收起步骤属性后保留编辑结果，重新打开仍显示同一步骤', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const script: Script = { id: 'layout', name: '属性面板流程', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.list).mockResolvedValue([script])
    vi.mocked(api.get).mockResolvedValue({ script, version: { script_id: script.id, number: 1, created_at: '', definition: { schema_version: 1, parameters: [], steps: [{ id: 'delay', name: '延时步骤', kind: 'delay', action: {}, delay_ms: 1000 }] } } })
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={() => undefined} onViewDesktop={() => undefined} />, { wrapper })
    try {
      fireEvent.click(await screen.findByRole('button', { name: /属性面板流程/ }))
      fireEvent.click(await screen.findByRole('button', { name: /延时步骤/ }))
      fireEvent.change(screen.getByRole('textbox', { name: 'desktopWorkflow.stepName' }), { target: { value: '新步骤名称' } })
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.collapseProperties' }))
      expect(screen.queryByRole('textbox', { name: 'desktopWorkflow.stepName' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.expandProperties' }))
      expect(screen.getByRole('textbox', { name: 'desktopWorkflow.stepName' })).toHaveValue('新步骤名称')
      expect(api.get).toHaveBeenCalledTimes(1)
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })

  it('执行记录归属流程内部，查看报告后返回仍保留未保存草稿', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const dirty = vi.fn()
    const run: Run = { id: 'recent', script_id: 'script', version: 2, name: '最近任务', state: 'completed', phase: 'completed', executed: 2, assertions: 0, revision: 1, started_at: '2026-10-16T00:00:00Z' }
    vi.mocked(api.listRuns).mockResolvedValue([run])
    vi.mocked(api.run).mockResolvedValue({ run, steps: [] })
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} />, { wrapper })
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.create' }))
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.editName' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'desktopWorkflow.scriptName' }), { target: { value: '保留中的草稿' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'desktopWorkflow.search' }), { target: { value: '流程库筛选' } })
    fireEvent.click(screen.getByRole('radio', { name: 'desktopWorkflow.executionHistory' }))
    expect(screen.getByRole('radio', { name: 'desktopWorkflow.executionHistory' })).toBeChecked()
    expect(screen.getByRole('textbox', { name: 'desktopWorkflow.search' })).toHaveValue('')
    fireEvent.click(await screen.findByRole('button', { name: /最近任务/ }))
    expect(await screen.findByText('desktopWorkflow.executionCompleted')).toBeVisible()
    fireEvent.click(screen.getByRole('radio', { name: 'desktopWorkflow.analysisWorkspace.workbench' }))
    expect(screen.getByRole('radio', { name: 'desktopWorkflow.analysisWorkspace.workbench' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.editName' })).toHaveTextContent('保留中的草稿')
    expect(screen.getByRole('textbox', { name: 'desktopWorkflow.search' })).toHaveValue('流程库筛选')
    expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).toBeDisabled()
    expect(dirty).toHaveBeenLastCalledWith(true)
    expect(api.save).not.toHaveBeenCalled()
    expect(api.start).not.toHaveBeenCalled()
    view.rerender(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} guided guideView={{ key: 1, workflowView: 'runs' }} />)
    expect(screen.getByRole('radio', { name: 'desktopWorkflow.executionHistory' })).toBeChecked()
    expect(await screen.findByText('desktopWorkflow.executionCompleted')).toBeVisible()
    view.rerender(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} guided guideView={{ key: 2, workflowView: 'scripts' }} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.editName' })).toHaveTextContent('保留中的草稿')
    expect(screen.getByRole('textbox', { name: 'desktopWorkflow.search' })).toHaveValue('流程库筛选')
    view.rerender(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} guided={false} guideView={{ key: 3, workflowView: 'runs' }} />)
    expect(screen.getByRole('radio', { name: 'desktopWorkflow.analysisWorkspace.workbench' })).toBeChecked()
    view.rerender(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} guided guideView={{ key: 3, workflowView: 'runs' }} />)
    expect(screen.getByRole('radio', { name: 'desktopWorkflow.analysisWorkspace.workbench' })).toBeChecked()
    view.rerender(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} guided guideView={{ key: 4, workflowView: 'runs' }} />)
    expect(screen.getByRole('radio', { name: 'desktopWorkflow.executionHistory' })).toBeChecked()
    fireEvent.click(screen.getByRole('radio', { name: 'desktopWorkflow.analysisWorkspace.workbench' }))
    view.rerender(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} guided={false} guideView={{ key: 4, workflowView: 'runs' }} />)
    view.rerender(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} guided guideView={{ key: 4, workflowView: 'runs' }} />)
    expect(screen.getByRole('radio', { name: 'desktopWorkflow.analysisWorkspace.workbench' })).toBeChecked()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.editName' })).toHaveTextContent('保留中的草稿')
    expect(api.save).not.toHaveBeenCalled()
    expect(api.start).not.toHaveBeenCalled()
    view.unmount(); vi.unstubAllGlobals()
  })
  it('截图与运行共用选中会话，手动选择不被后台更新覆盖', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const script: Script = { id: 'reuse', name: '复用脚本', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.list).mockResolvedValue([script])
    vi.mocked(api.get).mockResolvedValue({ script, version: { script_id: script.id, number: 1, created_at: '', definition: { schema_version: 1, parameters: [], steps: [] } } })
    vi.mocked(api.openPreview).mockResolvedValue({ id: 'preview' } as Awaited<ReturnType<WorkflowGateway['openPreview']>>)
    vi.mocked(api.capture).mockRejectedValue(new Error('fixture'))
    vi.mocked(api.closePreview).mockResolvedValue(undefined)
    vi.mocked(api.start).mockResolvedValue({ id: 'run' } as Run)
    vi.mocked(api.run).mockResolvedValue({ run: { id: 'run', name: script.name, script_id: script.id, version: 1, state: 'running', phase: 'running', executed: 0, assertions: 0, revision: 1, started_at: new Date().toISOString() }, steps: [] })
    const sessions = [desktopSession('one', 'win'), desktopSession('two', 'linux')]
    const props = { gateway: api, sessions, profiles: [], activeSessionId: 'one', onDirtyChange: vi.fn(), onViewDesktop: vi.fn() }
    const view = render(<WorkflowWorkspace {...props} />, { wrapper })
    fireEvent.click(await screen.findByRole('button', { name: /复用脚本/ }))
    await waitFor(() => expect(api.openPreview).toHaveBeenCalledWith('one', 1))
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'desktopWorkflow.selectSession' }))
    fireEvent.click(await screen.findByText('linux · VNC · two'))
    await waitFor(() => expect(api.openPreview).toHaveBeenCalledWith('two', 1))
    view.rerender(<WorkflowWorkspace {...props} activeSessionId="one" sessions={[{ ...sessions[0]!, updated_at: 'later' }, sessions[1]!]} />)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.run' }))
    const dialog = await screen.findByRole('dialog')
    await waitFor(() => expect(within(dialog).getByText('linux · VNC · two')).toBeVisible())
    fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.run' }))
    await waitFor(() => expect(api.start).toHaveBeenCalledWith(expect.objectContaining({ session_id: 'two', connection_generation: 1, keep_connection: true })))
    view.unmount(); vi.unstubAllGlobals()
  })
  it('代次变化不静默切换，未确认请求重试保留原始目标与参数', async () => {
    const api = gateway()
    const sessions = [desktopSession('one', 'win')]
    const script: Script = { id: 'reuse', name: '复用脚本', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.start).mockRejectedValueOnce(new TypeError('network')).mockResolvedValue({ id: 'run' } as Run)
    function TestDialog({ current }: { current: RemoteDesktopSession[] }) {
      const [target, setTarget] = useState(() => sessionTarget(sessions, 'one'))
      return <RunDialog gateway={api} target={target} onTargetChange={setTarget} script={script} definition={{ schema_version: 1, parameters: [], steps: [] }} sessions={current} profiles={[]} debug onStarted={() => undefined} onClose={() => undefined} />
    }
    const view = render(<TestDialog current={sessions} />, { wrapper })
    view.rerender(<TestDialog current={[{ ...sessions[0]!, connection_generation: 2 }]} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).toBeDisabled()
    await waitFor(() => expect(screen.getByText('desktopWorkflow.targetUnavailable')).toBeVisible())
    view.rerender(<TestDialog current={sessions} />)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.run' }))
    await screen.findByText('desktopWorkflow.requestUnconfirmed')
    view.rerender(<TestDialog current={[{ ...sessions[0]!, connection_generation: 2 }]} />)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.run' }))
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(2))
    expect(vi.mocked(api.start).mock.calls[1]).toEqual(vi.mocked(api.start).mock.calls[0])
    expect(vi.mocked(api.start).mock.calls[1]?.[0]).toMatchObject({ session_id: 'one', connection_generation: 1, keep_connection: true, debug: true })
  })
  it('运行目标失效后允许明确重选同一会话的新代次', async () => {
    const api = gateway()
    const session = desktopSession('one', 'win')
    const script: Script = { id: 'reuse', name: '复用脚本', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.start).mockResolvedValue({ id: 'run' } as Run)
    function TestDialog({ current }: { current: RemoteDesktopSession }) {
      const [target, setTarget] = useState(() => sessionTarget([session], session.id))
      return <RunDialog gateway={api} target={target} onTargetChange={setTarget} script={script} definition={{ schema_version: 1, parameters: [], steps: [] }} sessions={[current]} profiles={[]} debug={false} onStarted={() => undefined} onClose={() => undefined} />
    }
    const view = render(<TestDialog current={session} />, { wrapper })
    view.rerender(<TestDialog current={{ ...session, connection_generation: 2 }} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).toBeDisabled()
    fireEvent.mouseDown(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByText('win · VNC · one', { selector: '.ant-select-item-option-content' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).not.toBeDisabled())
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.run' }))
    await waitFor(() => expect(api.start).toHaveBeenCalledWith(expect.objectContaining({ session_id: 'one', connection_generation: 2 })))
  })
  it('截图目标失效后必须重选新代次，清空选择会释放观察', async () => {
    const api = gateway()
    const session = desktopSession('one', 'win')
    vi.mocked(api.openPreview).mockImplementation(async (_id, generation) => ({ id: `preview-${generation}`, state: 'ready' }))
    vi.mocked(api.capture).mockRejectedValue(new Error('fixture'))
    vi.mocked(api.closePreview).mockResolvedValue(undefined)
    function TestEditor({ current }: { current: RemoteDesktopSession }) {
      const [target, setTarget] = useState(() => sessionTarget([session], session.id))
      return <ScreenshotEditor gateway={api} sessions={[current]} target={target} onTargetChange={setTarget} onChange={() => undefined} />
    }
    const view = render(<TestEditor current={session} />, { wrapper })
    await waitFor(() => expect(api.openPreview).toHaveBeenCalledWith('one', 1))
    view.rerender(<TestEditor current={{ ...session, connection_generation: 2 }} />)
    await waitFor(() => expect(api.closePreview).toHaveBeenCalledWith('preview-1'))
    expect(api.openPreview).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'desktopWorkflow.selectSession' }))
    fireEvent.click(await screen.findByText('win · VNC · one', { selector: '.ant-select-item-option-content' }))
    await waitFor(() => expect(api.openPreview).toHaveBeenCalledWith('one', 2))
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    await waitFor(() => expect(api.closePreview).toHaveBeenCalledWith('preview-2'))
    expect(api.openPreview).toHaveBeenCalledTimes(2)
  })
  it('Profile 被移除后禁用新启动，但允许原样重试未确认请求', async () => {
    const api = gateway()
    const session = desktopSession('one', 'win')
    const profile: RemoteDesktopAccessProfile = { id: 'win', host_id: 'host', name: 'win', description: '', is_default: true, sort_order: 0, target_auth: null, created_at: '', updated_at: '', route: 'direct', route_config_version: 1, protocol: 'vnc', protocol_config_version: 1, vnc: session.vnc }
    const script: Script = { id: 'reuse', name: '复用脚本', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.start).mockRejectedValueOnce(new TypeError('network')).mockResolvedValue({ id: 'run' } as Run)
    function TestDialog({ current }: { current: RemoteDesktopAccessProfile[] }) {
      const [target, setTarget] = useState<WorkflowTarget>({ mode: 'profile', id: profile.id })
      return <RunDialog gateway={api} target={target} onTargetChange={setTarget} script={script} definition={{ schema_version: 1, parameters: [], steps: [] }} sessions={[]} profiles={current} debug={false} onStarted={() => undefined} onClose={() => undefined} />
    }
    const view = render(<TestDialog current={[profile]} />, { wrapper })
    view.rerender(<TestDialog current={[]} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).toBeDisabled()
    expect(api.start).not.toHaveBeenCalled()
    view.rerender(<TestDialog current={[profile]} />)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.run' }))
    await screen.findByText('desktopWorkflow.requestUnconfirmed')
    view.rerender(<TestDialog current={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.run' }))
    await waitFor(() => expect(api.start).toHaveBeenCalledTimes(2))
    expect(vi.mocked(api.start).mock.calls[1]).toEqual(vi.mocked(api.start).mock.calls[0])
  })
  it('外部保存新版本时保留本地草稿，加载前仍要求确认', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const script: Script = { id: 'script', name: '原脚本', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.list).mockResolvedValue([script])
    vi.mocked(api.get).mockResolvedValue({ script, version: { script_id: 'script', number: 1, created_at: '', definition: { schema_version: 1, parameters: [], steps: [] } } })
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={() => undefined} onViewDesktop={() => undefined} />, { wrapper })
    fireEvent.click(await screen.findByRole('button', { name: /原脚本/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'desktopWorkflow.editName' }))
    const input = screen.getByRole('textbox', { name: 'desktopWorkflow.scriptName' })
    fireEvent.change(input, { target: { value: '未保存草稿' } })
    vi.mocked(api.list).mockResolvedValue([{ ...script, revision: 2, name: 'MCP 更新' }])
    act(() => SocketFixture.current.onmessage?.())
    expect(await screen.findByText('desktopWorkflow.externalUpdate')).toBeVisible()
    expect(input).toHaveValue('未保存草稿')
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.loadLatest' }))
    await waitFor(() => expect(screen.getByText('desktopWorkflow.unsavedDescription')).toBeVisible())
    expect(api.get).toHaveBeenCalledTimes(1)
    view.unmount(); vi.unstubAllGlobals()
  })
  it('保存期间完成的模板上传保留为未保存修改，不被旧请求覆盖', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway(); const dirty = vi.fn()
    const script: Script = { id: 'script', name: '图像脚本', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.list).mockResolvedValue([script])
    vi.mocked(api.get).mockResolvedValue({ script, version: { script_id: script.id, number: 1, created_at: '', definition: { schema_version: 1, parameters: [], steps: [{ id: 'image', name: '图像校验', kind: 'image.assert', action: {} }] } } })
    let upload!: (value: Awaited<ReturnType<WorkflowGateway['upload']>>) => void
    let save!: (value: Script) => void
    vi.mocked(api.upload).mockImplementation(() => new Promise((resolve) => { upload = resolve }))
    vi.mocked(api.save).mockImplementationOnce(() => new Promise((resolve) => { save = resolve })).mockResolvedValue({ ...script, revision: 3 })
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} />, { wrapper })
    fireEvent.click(await screen.findByRole('button', { name: /图像脚本/ }))
    fireEvent.click(await screen.findByRole('button', { name: /图像校验/ }))
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.editName' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'desktopWorkflow.scriptName' }), { target: { value: '更新名称' } })
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(['fixture'], 'template.png', { type: 'image/png' })] } })
    await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.save' }))
    await waitFor(() => expect(api.save).toHaveBeenCalledOnce())
    await act(async () => { upload({ id: 'template', width: 16, height: 16, size: 100, sha256: '', created_at: '' }) })
    await act(async () => { save({ ...script, revision: 2 }) })
    expect(screen.getByRole('button', { name: 'desktopWorkflow.save' })).not.toBeDisabled()
    expect(dirty).toHaveBeenLastCalledWith(true)
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.save' }))
    await waitFor(() => expect(api.save).toHaveBeenLastCalledWith('script', expect.objectContaining({ expected_revision: 2, definition: expect.objectContaining({ steps: [expect.objectContaining({ image: expect.objectContaining({ asset_id: 'template' }) })] }) })))
    view.unmount(); vi.unstubAllGlobals()
  })
  it('单步响应丢失后重用操作标识，避免执行下一步', async () => {
    const api = gateway()
    const run: Run = { id: 'run', script_id: 'script', version: 1, name: '夹具', state: 'paused', phase: 'paused', executed: 1, assertions: 0, revision: 1, started_at: new Date().toISOString() }
    vi.mocked(api.run).mockResolvedValue({ run, steps: [] })
    vi.mocked(api.control).mockRejectedValueOnce(new TypeError('network')).mockResolvedValue(run)
    render(<RunReport gateway={api} id="run" revision={1} onView={() => undefined} />, { wrapper })
    const button = await screen.findByRole('button', { name: 'desktopWorkflow.singleStep' })
    fireEvent.click(button)
    await waitFor(() => expect(button).not.toBeDisabled())
    fireEvent.click(button)
    await waitFor(() => expect(api.control).toHaveBeenCalledTimes(2))
    const calls = vi.mocked(api.control).mock.calls
    expect(calls[0]?.[1]).toEqual(calls[1]?.[1])
  })
  it('未确认单步操作在返回编辑器后仍沿用原标识重试', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway()
    const run: Run = { id: 'pending-step', script_id: 'script', version: 1, name: '待确认任务', state: 'paused', phase: 'paused', executed: 1, assertions: 0, revision: 1, started_at: new Date().toISOString() }
    vi.mocked(api.listRuns).mockResolvedValue([run])
    vi.mocked(api.run).mockResolvedValue({ run, steps: [] })
    vi.mocked(api.control).mockRejectedValueOnce(new TypeError('network')).mockResolvedValue(run)
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={() => undefined} onViewDesktop={() => undefined} />, { wrapper })
    try {
      fireEvent.click(await screen.findByRole('button', { name: /待确认任务/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'desktopWorkflow.singleStep' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'desktopWorkflow.singleStep' })).not.toBeDisabled())
      fireEvent.click(screen.getByRole('radio', { name: 'desktopWorkflow.analysisWorkspace.workbench' }))
      expect(screen.queryByRole('button', { name: 'desktopWorkflow.singleStep' })).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: /待确认任务/ }))
      fireEvent.click(await screen.findByRole('button', { name: 'desktopWorkflow.singleStep' }))
      await waitFor(() => expect(api.control).toHaveBeenCalledTimes(2))
      expect(vi.mocked(api.control).mock.calls[1]).toEqual(vi.mocked(api.control).mock.calls[0])
    } finally { view.unmount(); vi.unstubAllGlobals() }
  })
  it.each(['control', 'view'] as const)('切换报告后忽略上一任务 %s 请求的迟到错误', async (action) => {
    const api = gateway()
    const run: Run = { id: 'first', script_id: 'script', session_id: 'desktop', version: 1, name: '原任务', state: 'paused', phase: 'paused', executed: 1, assertions: 0, revision: 1, started_at: new Date().toISOString() }
    vi.mocked(api.run).mockImplementation(async (id) => ({ run: { ...run, id, name: id === 'first' ? '原任务' : '当前任务' }, steps: [] }))
    let reject!: (reason: Error) => void
    vi.mocked(api.control).mockImplementation(() => new Promise((_, fail) => { reject = fail }))
    const onView = vi.fn(() => new Promise<void>((_, fail) => { reject = fail }))
    const view = render(<RunReport gateway={api} id="first" revision={1} onView={onView} />, { wrapper })
    fireEvent.click(await screen.findByRole('button', { name: action === 'control' ? 'desktopWorkflow.singleStep' : 'desktopWorkflow.viewDesktop' }))
    view.rerender(<RunReport gateway={api} id="second" revision={1} onView={onView} />)
    await screen.findByText('当前任务')
    await act(async () => { reject(new TypeError('network')) })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
  it('未选择会话时的模板导入在卸载后不能修改下一份脚本', async () => {
    const api = gateway(); const change = vi.fn()
    let resolve!: (value: Awaited<ReturnType<WorkflowGateway['upload']>>) => void
    vi.mocked(api.upload).mockImplementation(() => new Promise((done) => { resolve = done }))
    const view = render(<ScreenshotEditor gateway={api} sessions={[]} target={{ mode: 'session' }} onTargetChange={() => undefined} step={{ id: 'image', name: '', kind: 'image.assert', action: {} }} onChange={change} />, { wrapper })
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(['fixture'], 'template.png', { type: 'image/png' })] } })
    await waitFor(() => expect(api.upload).toHaveBeenCalledOnce())
    view.unmount()
    await act(async () => { resolve({ id: 'asset', width: 16, height: 16, size: 100, sha256: '', created_at: '' }) })
    expect(change).not.toHaveBeenCalled()
  })
  it('草稿编辑不会申请控制，保存后才允许启动，关闭页面不取消运行', async () => {
    vi.stubGlobal('WebSocket', SocketFixture)
    const api = gateway(); const dirty = vi.fn()
    const script: Script = { id: 'saved', name: 'desktopWorkflow.newScript', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
    vi.mocked(api.save).mockResolvedValue(script)
    const view = render(<WorkflowWorkspace gateway={api} sessions={[]} profiles={[]} onDirtyChange={dirty} onViewDesktop={() => undefined} />, { wrapper })
    await waitFor(() => expect(api.list).toHaveBeenCalled())
    fireEvent.click(screen.getAllByRole('button', { name: 'desktopWorkflow.create' })[0]!)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.editName' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'desktopWorkflow.scriptName' }), { target: { value: '回归' } })
    await waitFor(() => expect(dirty).toHaveBeenLastCalledWith(true))
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.save' }))
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(undefined, expect.objectContaining({ name: '回归', expected_revision: 0 })))
    await waitFor(() => expect(screen.getByRole('button', { name: 'desktopWorkflow.run' })).not.toBeDisabled())
    expect(api.start).not.toHaveBeenCalled(); expect(api.control).not.toHaveBeenCalled()
    view.unmount(); expect(api.control).not.toHaveBeenCalled(); vi.unstubAllGlobals()
  })
  it('敏感参数切换后清除默认值，不能把旧默认文本保存回定义', async () => {
    const save = vi.fn()
    render(<ParameterDialog value={[{ id: 'secret', name: '密码', type: 'string', default: 'old' }]} onSave={save} onClose={() => undefined} />, { wrapper })
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: /OK/ }))
    await waitFor(() => expect(save).toHaveBeenCalledWith([expect.objectContaining({ sensitive: true, default: undefined })]))
  })
  it('报告区分执行完成和断言通过，只发出明确的取消操作', async () => {
    const api = gateway()
    const run: Run = { id: 'run', script_id: 'script', version: 1, name: '夹具', state: 'paused', phase: 'paused', executed: 1, assertions: 0, revision: 1, started_at: new Date().toISOString() }
    vi.mocked(api.run).mockResolvedValue({ run, steps: [] }); vi.mocked(api.control).mockResolvedValue({ ...run, state: 'cancelled' })
    const view = render(<RunReport gateway={api} id="run" revision={1} onView={() => undefined} />, { wrapper })
    fireEvent.click(await screen.findByRole('button', { name: 'desktopWorkflow.cancel' }))
    await waitFor(() => expect(api.control).toHaveBeenCalledWith('run', expect.any(String), 'cancel'))
    vi.mocked(api.run).mockResolvedValue({ run: { ...run, state: 'completed', phase: 'finished' }, steps: [] })
    await act(async () => { view.rerender(<RunReport gateway={api} id="run" revision={2} onView={() => undefined} />) })
    expect(await screen.findByText('desktopWorkflow.executionCompleted')).toBeVisible()
    expect(screen.queryByText('desktopWorkflow.assertionsPassed')).not.toBeInTheDocument()
  })
})

it('切换执行记录回到报告顶部，当前记录的进度更新保留滚动位置', () => {
  const run: Run = { id: 'first', script_id: 'script', version: 1, name: '夹具', state: 'completed', phase: 'finished', executed: 1, assertions: 0, revision: 1, started_at: '' }
  const props = { gateway: gateway(), onControl: vi.fn(), onRefresh: vi.fn(), onView: vi.fn() }
  const report = { value: { run, steps: [] }, busy: false, loading: false }
  const view = render(<RunReportView {...props} id={run.id} report={report} />, { wrapper })
  const region = screen.getByRole('region', { name: 'desktopWorkflow.report' })
  region.scrollTop = 240
  view.rerender(<RunReportView {...props} id={run.id} report={{ ...report, value: { run: { ...run, revision: 2 }, steps: [] } }} />)
  expect(region.scrollTop).toBe(240)
  view.rerender(<RunReportView {...props} id="second" report={{ ...report, value: { run: { ...run, id: 'second' }, steps: [] } }} />)
  expect(region.scrollTop).toBe(0)
})

function desktopSession(id: string, name: string): RemoteDesktopSession {
  return { id, profile_id: name, profile_name: name, host_id: 'host', host_name: 'fixture', route: 'direct', route_config_version: 1, protocol: 'vnc', protocol_config_version: 1, vnc: { target_host: '127.0.0.1', port: 5900, shared: true, default_view_only: true, default_display_mode: 'fit' }, status: 'ready', phase: 'ready', connection_generation: 1, viewer_attached: false, created_at: '', updated_at: '' }
}
