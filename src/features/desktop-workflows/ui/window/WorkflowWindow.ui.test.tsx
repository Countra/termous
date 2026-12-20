import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import { StrictMode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import type { DetachedConnection, DetachedPacket, DetachedOwnerBridge } from '#common/contracts'
import type { WorkflowGateway } from '#entities/desktop-workflow'
import type { AIRuntimeGateway } from '#entities/ai-runtime'
import { DetachedClient } from '#shared/detached-window'
import { WorkflowWorkspace, type WorkflowWorkspaceProps } from '../WorkflowWorkspace'
import { DetachedWorkflowSurface } from './DetachedWorkflowSurface'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
class SocketFixture { close() {} }
const wrapper = ({ children }: { children: React.ReactNode }) => <StrictMode><ConfigProvider theme={{ token: { motion: false } }}><App>{children}</App></ConfigProvider></StrictMode>
afterEach(() => { delete (window as Window & { termous?: unknown }).termous; vi.unstubAllGlobals() })

function setup(navigate = vi.fn().mockResolvedValue(true), aiRuntimeGateway?: AIRuntimeGateway, active = true,
  desktop?: Pick<WorkflowWorkspaceProps, 'sessions' | 'activeSessionId'> & { api: Partial<WorkflowGateway> }) {
  vi.stubGlobal('WebSocket', SocketFixture)
  const listeners = new Set<(packet: DetachedPacket) => void>()
  const connection: DetachedConnection = { module: 'desktop-workflow', instance: 'workspace', generation: 'test' }
  const client = new DetachedClient({ ...connection, appearance: { theme: 'dark', language: 'zh-CN' } }, {
    bootstrap: vi.fn(), subscribe: () => () => {}, send: packet => { for (const listener of listeners) listener(packet) },
  })
  const bridge: DetachedOwnerBridge = {
    open: vi.fn().mockResolvedValue(connection), focus: vi.fn().mockResolvedValue(true), reveal: vi.fn().mockResolvedValue(undefined),
    close: vi.fn(async () => { for (const listener of listeners) listener({ connection, kind: 'closed' }) }),
    subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
    send: packet => { if (packet.kind !== 'initialize') client.accept(packet) },
  }
  Object.defineProperty(window, 'termous', { configurable: true, value: { detachedWindows: bridge } })
  const gateway = { ocrDefaults: vi.fn().mockResolvedValue({text_confidence:.5,ocr_max_side:1600}), list: vi.fn().mockResolvedValue([]), listRuns: vi.fn().mockResolvedValue([]), eventsURL: () => 'ws://fixture/events' } as unknown as WorkflowGateway
  Object.assign(gateway, desktop?.api)
  const host = render(<WorkflowWorkspace gateway={gateway} aiRuntimeGateway={aiRuntimeGateway} active={active} sessions={desktop?.sessions ?? []} activeSessionId={desktop?.activeSessionId} profiles={[]} onDirtyChange={() => {}} onViewDesktop={() => {}} onReturnToPage={navigate} />, { wrapper })
  return { host, bridge, client, connection, listeners, navigate }
}

it('单步执行后双向切换窗口复用同一预览，继续执行并归还最新控制权', async () => {
  const script = { id: 'trial', name: '试跑流程', description: '', tags: [], revision: 1, created_at: '', updated_at: '' }
  const step = { id: 'key', name: '键盘步骤', kind: 'keyboard.key', action: { code: 'Enter' } }
  const execute = vi.fn().mockResolvedValueOnce({ state: 'accepted', hold_ms: 180_000 })
    .mockResolvedValueOnce({ state: 'accepted', hold_ms: 180_000 }).mockResolvedValueOnce({ state: 'released' })
  const open = vi.fn().mockResolvedValue({ id: 'original', state: 'ready' })
  const close = vi.fn().mockResolvedValue(undefined)
  const f = setup(undefined, undefined, true, {
    activeSessionId: 'desktop',
    sessions: [{ id: 'desktop', profile_id: 'profile', profile_name: '测试桌面', host_id: 'host', host_name: 'fixture',
      route: 'direct', route_config_version: 1, protocol: 'vnc', protocol_config_version: 1,
      vnc: { target_host: '127.0.0.1', port: 5900, shared: true, default_view_only: true, default_display_mode: 'fit' },
      status: 'ready', phase: 'ready', connection_generation: 1, viewer_attached: false, created_at: '', updated_at: '' }],
    api: { list: vi.fn().mockResolvedValue([script]), get: vi.fn().mockResolvedValue({ script,
      version: { definition: { schema_version: 1, parameters: [], steps: [step] } } }),
      executePreviewStep: execute, openPreview: open, closePreview: close,
      capture: vi.fn().mockResolvedValue({ blob: new Blob(['画面'], { type: 'image/png' }), metadata: { width: 800, height: 600 } }) },
  })
  const host = within(f.host.container)
  const button = async (view: typeof host, name: string) => waitFor(() => {
    const current = view.getByRole('button', { name })
    expect(current).toBeEnabled()
    return current
  })
  let unmountChild: (() => void) | undefined
  try {
    fireEvent.click(await host.findByRole('button', { name: /试跑流程/ }))
    fireEvent.click(await host.findByRole('button', { name: /键盘步骤/ }))
    fireEvent.click(await button(host, 'desktopWorkflow.previewStep.execute'))
    await button(host, 'desktopWorkflow.previewStep.release')
    fireEvent.click(await button(host, 'desktopWorkflow.window.open'))
    await waitFor(() => expect(f.bridge.open).toHaveBeenCalledOnce())
    const child = render(<DetachedWorkflowSurface client={f.client} />, { wrapper })
    unmountChild = child.unmount
    const detached = within(child.container)
    await button(detached, 'desktopWorkflow.previewStep.release')
    expect(execute).toHaveBeenCalledOnce()
    fireEvent.click(await button(detached, 'desktopWorkflow.previewStep.execute'))
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(2))
    await button(detached, 'desktopWorkflow.previewStep.release')
    fireEvent.click(await button(detached, 'desktopWorkflow.window.return'))
    await waitFor(() => expect(f.bridge.close).toHaveBeenCalledOnce())
    fireEvent.click(await button(host, 'desktopWorkflow.previewStep.release'))
    await waitFor(() => expect(execute).toHaveBeenCalledTimes(3))
    expect(execute.mock.calls[2][1].release).toBe(execute.mock.calls[1][1].client_request_id)
    expect(execute.mock.calls.map(call => call[0])).toEqual(['original', 'original', 'original'])
    expect(open).toHaveBeenCalledOnce()
    expect(close).not.toHaveBeenCalled()
  } finally { unmountChild?.(); f.host.unmount(); f.client.dispose() }
  expect(close).toHaveBeenCalledExactlyOnceWith('original')
})

it('主页面未激活且没有连接和草稿时，独立窗口仍通过宿主自动预热', async () => {
  const runtime: AIRuntimeGateway = {
    serviceStatus: vi.fn().mockResolvedValue({ state: 'idle', device: 'cpu', instance_id: 'fixture' }),
    warmup: vi.fn().mockResolvedValue(undefined), status: vi.fn(), download: vi.fn(), cancel: vi.fn(), check: vi.fn(),
  }
  const f = setup(undefined, runtime, false)
  let unmountChild: (() => void) | undefined
  try {
    await waitFor(() => expect(runtime.serviceStatus).toHaveBeenCalled())
    expect(runtime.warmup).not.toHaveBeenCalled()
    fireEvent.click(within(f.host.container).getByRole('button', { name: 'desktopWorkflow.window.open' }))
    await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(1))
    const child = render(<DetachedWorkflowSurface client={f.client} />, { wrapper })
    unmountChild = child.unmount
    await waitFor(() => expect(runtime.warmup).toHaveBeenCalledTimes(1))
    expect(within(child.container).queryByRole('button', { name: 'desktopWorkflow.analysis.analyze' })).not.toBeInTheDocument()
    const placeholder = within(f.host.container).getByText('desktopWorkflow.window.detached')
    fireEvent.click(within(child.container).getByRole('button', { name: 'desktopWorkflow.window.return' }))
    await waitFor(() => expect(placeholder).not.toBeInTheDocument())
    expect(f.bridge.close).toHaveBeenCalledOnce()
    expect(runtime.warmup).toHaveBeenCalledTimes(1)
  } finally { unmountChild?.(); f.host.unmount(); f.client.dispose() }
})

it('独立窗口与主窗口交接草稿，取消导航保留小窗，确认返回后收回同一份状态', async () => {
  const f = setup(vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true))
  fireEvent.click(within(f.host.container).getByRole('button', { name: 'desktopWorkflow.create' }))
  fireEvent.click(within(f.host.container).getByRole('button', { name: 'desktopWorkflow.editName' }))
  fireEvent.change(within(f.host.container).getByRole('textbox', { name: 'desktopWorkflow.scriptName' }), { target: { value: '主窗口草稿' } })
  fireEvent.click(within(f.host.container).getByRole('button', { name: 'desktopWorkflow.window.open' }))
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(1))
  const child = render(<DetachedWorkflowSurface client={f.client} />, { wrapper })
  try {
    fireEvent.click(await within(child.container).findByRole('button', { name: 'desktopWorkflow.editName' }))
    const input = within(child.container).getByRole('textbox', { name: 'desktopWorkflow.scriptName' })
    expect(input).toHaveValue('主窗口草稿')
    const placeholder = within(f.host.container).getByText('desktopWorkflow.window.detached')
    expect(placeholder).toBeVisible()
    fireEvent.change(input, { target: { value: '小窗最后输入' } })
    fireEvent.click(within(child.container).getByRole('button', { name: 'desktopWorkflow.window.return' }))
    await waitFor(() => expect(f.navigate).toHaveBeenCalledTimes(1))
    expect(f.bridge.close).not.toHaveBeenCalled()
    expect(input).toHaveValue('小窗最后输入')
    fireEvent.click(within(child.container).getByRole('button', { name: 'desktopWorkflow.window.return' }))
    await waitFor(() => expect(placeholder).not.toBeInTheDocument())
    expect(f.bridge.close).toHaveBeenCalledOnce()
    expect(within(f.host.container).getByRole('button', { name: 'desktopWorkflow.editName' })).toHaveTextContent('小窗最后输入')
    expect(f.bridge.reveal).toHaveBeenCalledTimes(2)
  } finally { child.unmount(); f.host.unmount(); f.client.dispose() }
})

it('原生关闭只收回主窗口当前页面，不触发页面导航，也不丢弃草稿', async () => {
  const f = setup()
  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.create' }))
  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.window.open' }))
  await waitFor(() => expect(f.bridge.open).toHaveBeenCalledTimes(1))
  const child = render(<DetachedWorkflowSurface client={f.client} />, { wrapper })
  try {
    fireEvent.click(await within(child.container).findByRole('button', { name: 'desktopWorkflow.editName' }))
    const input = within(child.container).getByRole('textbox', { name: 'desktopWorkflow.scriptName' })
    fireEvent.change(input, { target: { value: '关闭后保留' } })
    const placeholder = within(f.host.container).getByText('desktopWorkflow.window.detached')
    act(() => { for (const listener of f.listeners) listener({ connection: f.connection, kind: 'return', payload: false }) })
    await waitFor(() => expect(placeholder).not.toBeInTheDocument())
    expect(f.bridge.close).toHaveBeenCalledOnce()
    expect(f.navigate).not.toHaveBeenCalled()
    expect(within(f.host.container).getByRole('button', { name: 'desktopWorkflow.editName' })).toHaveTextContent('关闭后保留')
  } finally { child.unmount(); f.host.unmount(); f.client.dispose() }
})
