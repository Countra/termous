import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App, ConfigProvider } from 'antd'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HostDesktopTarget } from '#common/contracts'
import type { PreviewStepResult, Step, WorkflowGateway } from '#entities/desktop-workflow'
import { TermousApiError } from '#shared/api'
import { WorkflowController } from '../../model/workspace/WorkflowController'
import type { WorkflowMediaGateway } from '../../model/workspace/types'
import { ScreenshotEditor } from './ScreenshotEditor'
import { ShortcutTestApp } from '../../../../test/ShortcutTestApp'
import { createShortcutChord, type ShortcutSettings } from '#entities/shortcuts'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en-US' }, t: (key: string, options?: { duration?: string }) => options?.duration ?? key }) }))
const wrapper = ({ children }: { children: React.ReactNode }) => <ConfigProvider theme={{ token: { motion: false } }}><App>{children}</App></ConfigProvider>
const step: Step = { id: 'image', kind: 'image.assert', name: '', action: {}, image: { asset_id: 'original', offset: { x: 4, y: 6 }, threshold: .95, anchor: { x: 2, y: 3 } } }
const gateway = (): WorkflowMediaGateway => ({ ocrDefaults: vi.fn().mockResolvedValue({text_confidence:.5,ocr_max_side:1600}), previewOCR: vi.fn(), ocrReport: vi.fn(), openPreview: vi.fn().mockResolvedValue({ id: 'preview', state: 'ready' }), closePreview: vi.fn().mockResolvedValue(undefined), capture: vi.fn(), match: vi.fn(), validateAnalysisAction: vi.fn(), analysisFull: vi.fn(), renderAnalysisImage: vi.fn(), submitAnalysis: vi.fn(), getAnalysis: vi.fn(), listAnalyses: vi.fn(), cancelAnalysis: vi.fn(), clearAnalyses: vi.fn(), analysisElements: vi.fn(), analysisElement: vi.fn(), analysisSpans: vi.fn(), analysisSpan: vi.fn(), analysisGeometry: vi.fn(), analysisDiagnostics: vi.fn(), exportAnalysis: vi.fn(), analysisStorage: vi.fn(), analysisImage: vi.fn(), deleteAnalysis: vi.fn().mockResolvedValue(undefined), upload: vi.fn(), asset: vi.fn().mockResolvedValue(new Blob(['image'], { type: 'image/png' })) })
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it.each([[180_000, '3 minutes'], [30_000, '30 seconds'], [14_523, '15 seconds']] as const)('协议桌面按需确认，按回执显示 %i 毫秒的空闲期限并可提前归还', async (ms, duration) => {
  const api = gateway()
  vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['画面']), metadata: {
    width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 1, display_epoch: 1,
    frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '',
  } })
  const execute = api.executePreviewStep = vi.fn()
    .mockResolvedValueOnce({ state: 'awaiting_confirmation', confirmation: 'review', impact: 'viewer' })
    .mockResolvedValueOnce({ state: 'accepted', hold_ms: ms })
    .mockResolvedValueOnce({ state: 'released' })
  const selected: Step = { id: 'key', kind: 'keyboard.key', name: '', action: { code: 'Enter' } }
  render(<ScreenshotEditor gateway={api} target={{ mode: 'session', id: 'session', connectionGeneration: 1 }}
    onTargetChange={vi.fn()} onChange={vi.fn()} sessions={[{ id: 'session', profile_name: '协议桌面', protocol: 'rdp', connection_generation: 1, status: 'streaming' }]} fixedWindow step={selected} stepExecution={{ schemaVersion: 1, parameters: [] }} />, { wrapper })
  const button = () => screen.getByRole('button', { name: 'desktopWorkflow.previewStep.execute' })
  await waitFor(() => expect(button()).toBeEnabled())
  fireEvent.click(button())
  const dialog = await screen.findByRole('dialog')
  await waitFor(() => expect(within(dialog).getByText('desktopWorkflow.previewStep.viewer')).toBeVisible())
  expect(execute).toHaveBeenCalledTimes(1)
  const original = execute.mock.calls[0][1]
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.previewStep.takeover' }))
  const release = await screen.findByRole('button', { name: 'desktopWorkflow.previewStep.release' })
  expect(execute).toHaveBeenNthCalledWith(2, 'preview', { ...original, confirmation: 'review' }, expect.any(AbortSignal))
  await waitFor(() => expect(release).toBeEnabled())
  expect(release).toHaveTextContent(/^$/)
  expect(api.capture).toHaveBeenCalledTimes(2)
  fireEvent.mouseEnter(release)
  expect(await screen.findByRole('tooltip')).toHaveTextContent(duration)
  expect(screen.getByRole('tooltip')).toHaveTextContent('desktopWorkflow.previewStep.release')
  fireEvent.click(release)
  await waitFor(() => expect(release).not.toBeInTheDocument())
  expect(execute.mock.calls[2][1]).toEqual({ client_request_id: expect.any(String), release: original.client_request_id })
})

it.each([false, true])('执行草稿步骤成功 400 毫秒后仅刷新仍打开的预览，提前关闭=%s', async closed => {
  const api = gateway()
  const host: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core', host: { id: 'window', kind: 'window', generation: 1, title: '窗口' } }
  vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['截图'], { type: 'image/png' }), metadata: {
    width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 1, display_epoch: 1,
    frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '',
  } })
  let finish!: (result: PreviewStepResult) => void
  const execute = api.executePreviewStep = vi.fn(() => new Promise<PreviewStepResult>(resolve => { finish = resolve }))
  const selected: Step = { id: 'text', kind: 'keyboard.text', name: '', action: { text: '未保存的文字' }, bindings: { text: 'message' } }
  const parameter = { id: 'message', name: '临时文本', type: 'string' as const, sensitive: true }
  const onMediaTask = vi.fn()
  const view = render(<ScreenshotEditor gateway={api} target={{ mode: 'host', host }} onTargetChange={vi.fn()} onChange={vi.fn()} onMediaTask={onMediaTask}
    sessions={[]} fixedWindow step={selected} stepExecution={{ schemaVersion: 7, parameters: [parameter, { ...parameter, id: 'unused', name: '未使用' }] }} />, { wrapper })
  const button = await waitFor(() => {
    const current = screen.getByRole('button', { name: 'desktopWorkflow.previewStep.execute' })
    expect(current).toBeEnabled()
    return current
  })
  fireEvent.click(button)
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).queryByText('未使用')).not.toBeInTheDocument()
  expect(execute).not.toHaveBeenCalled()
  fireEvent.change(within(dialog).getByLabelText('临时文本'), { target: { value: '本次运行' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.previewStep.execute' }))
  fireEvent.click(button)
  expect(button).toBeDisabled()
  expect(execute).toHaveBeenCalledExactlyOnceWith('preview', expect.objectContaining({ step: selected, schema_version: 7,
    parameters: [parameter], values: { message: '本次运行' } }), expect.any(AbortSignal))
  expect(onMediaTask).not.toHaveBeenCalled()
  expect(api.capture).toHaveBeenCalledTimes(1)
  vi.useFakeTimers()
  try {
    await act(async () => finish({ state: 'accepted' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(399) })
    expect(api.capture).toHaveBeenCalledTimes(1)
    if (closed) view.unmount()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(api.capture).toHaveBeenCalledTimes(closed ? 1 : 2)
    expect(execute).toHaveBeenCalledOnce()
  } finally { vi.useRealTimers() }
  expect(api.openPreview).toHaveBeenCalledTimes(1)
  view.unmount()
})

it.each(['预览到期', '协议回执丢失', '协议结果未知'])('%s后收回旧预览并重新取图，等待用户再次触发步骤', async reason => {
  const api = gateway()
  const host: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core', host: { id: 'window', kind: 'window', generation: 1, title: '窗口' } }
  vi.mocked(api.openPreview).mockResolvedValueOnce({ id: 'expired', state: 'ready' })
  vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['截图'], { type: 'image/png' }), metadata: {
    width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 1, display_epoch: 1,
    frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '',
  } })
  const execute = api.executePreviewStep = vi.fn().mockResolvedValue({ state: 'accepted' })
  if (reason === '预览到期') execute.mockRejectedValueOnce(new TermousApiError('预览到期', 'desktop_workflow_not_found', 404))
  else if (reason === '协议回执丢失') execute.mockRejectedValueOnce(new Error('response lost'))
  else execute.mockResolvedValueOnce({ state: 'uncertain' })
  const selected: Step = { id: 'key', kind: 'keyboard.key', name: '', action: { code: 'Enter' } }
  render(<ScreenshotEditor gateway={api} target={reason === '预览到期' ? { mode: 'host', host } : { mode: 'session', id: 'session', connectionGeneration: 1 }}
    onTargetChange={vi.fn()} onChange={vi.fn()} sessions={[{ id: 'session', profile_name: '协议桌面', protocol: 'rdp', connection_generation: 1, status: 'streaming' }]}
    fixedWindow step={selected} stepExecution={{ schemaVersion: 7, parameters: [] }} />, { wrapper })
  const button = () => screen.getByRole('button', { name: 'desktopWorkflow.previewStep.execute' })
  await waitFor(() => expect(button()).toBeEnabled())
  fireEvent.click(button())
  await waitFor(() => expect(api.capture).toHaveBeenLastCalledWith('preview', expect.any(AbortSignal)))
  expect(api.closePreview).toHaveBeenCalledExactlyOnceWith('expired')
  await waitFor(() => expect(button()).toBeEnabled())
  expect(execute).toHaveBeenCalledExactlyOnceWith('expired', expect.anything(), expect.any(AbortSignal))
  fireEvent.click(button())
  await waitFor(() => expect(execute).toHaveBeenLastCalledWith('preview', expect.anything(), expect.any(AbortSignal)))
})

it('按设置刷新当前预览，编辑字段和其他面板保留各自的按键', async () => {
  const api = gateway()
  const target: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core', host: { id: 'window', kind: 'window', generation: 1, title: '窗口' } }
  vi.mocked(api.openPreview).mockRejectedValueOnce(new Error('首次连接失败'))
  vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['截图'], { type: 'image/png' }), metadata: {
    width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 0, display_epoch: 1,
    frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '',
  } })
  function Fixture({ settings, active = true }: { settings?: ShortcutSettings; active?: boolean }) {
    const scope = useRef<HTMLDivElement>(null)
    return <ShortcutTestApp settings={settings}>
      <div ref={scope}>
        <input aria-label="步骤名称" />
        <button aria-haspopup="menu" aria-expanded="true">已展开的菜单</button>
        <ScreenshotEditor gateway={api} target={{ mode: 'host', host: target }} onTargetChange={vi.fn()} onChange={vi.fn()}
          sessions={[]} fixedWindow shortcutScope={active ? scope : undefined} />
      </div>
      <button>其他工作区</button>
    </ShortcutTestApp>
  }
  const view = render(<Fixture />)
  const retry = within(await screen.findByRole('alert')).getByRole('button', { name: 'desktopWorkflow.refresh' })
  const ctrlR = { code: 'KeyR', key: 'r', ctrlKey: true }
  expect(fireEvent.keyDown(retry, ctrlR)).toBe(false)
  fireEvent.keyUp(retry, ctrlR)
  await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
  const button = screen.getByRole('button', { name: 'desktopWorkflow.refresh' })
  expect(fireEvent.keyDown(button, ctrlR)).toBe(false)
  fireEvent.keyUp(button, ctrlR)
  await waitFor(() => expect(button).toBeEnabled())
  expect(api.capture).toHaveBeenCalledTimes(2)
  fireEvent.keyDown(screen.getByRole('textbox', { name: '步骤名称' }), ctrlR)
  fireEvent.keyDown(screen.getByRole('button', { name: '已展开的菜单' }), ctrlR)
  fireEvent.keyDown(screen.getByRole('button', { name: '其他工作区' }), ctrlR)
  expect(api.capture).toHaveBeenCalledTimes(2)

  const settings: ShortcutSettings = { schema_version: 1, overrides: {
    'workflow.preview.refresh': { bindings: [createShortcutChord('KeyR', 'r', ['alt'])] },
  } }
  view.rerender(<Fixture settings={settings} />)
  fireEvent.keyDown(button, ctrlR)
  expect(api.capture).toHaveBeenCalledTimes(2)
  const custom = { code: 'KeyR', key: 'r', altKey: true }
  expect(fireEvent.keyDown(button, custom)).toBe(false)
  fireEvent.keyUp(button, custom)
  await waitFor(() => expect(button).toBeEnabled())
  expect(api.capture).toHaveBeenCalledTimes(3)

  view.rerender(<Fixture settings={settings} active={false} />)
  fireEvent.keyDown(button, custom)
  expect(api.capture).toHaveBeenCalledTimes(3)
  expect(api.openPreview).toHaveBeenCalledTimes(2)
})

describe('模板预览与选区应用', () => {
  it('旧固定点打开主窗截图，已保存的场景固定点随新截图回显', async () => {
    const api = gateway()
    const host: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core', host: { id: 'window', kind: 'window', generation: 1, title: '窗口' } }
    const metadata = {
      width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 0, display_epoch: 1,
      frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '',
    }
    const blob = new Blob(['截图'], { type: 'image/png' })
    const anchor = { key: '000000000000000a', width: 80, height: 60, dpi: 96 }
    vi.mocked(api.capture).mockImplementation(async (_id, _signal, scene) => ({
      blob, metadata: { ...metadata, screenshot_id: scene ? 'scene' : 'raw', window_scene: scene },
    }))
    api.windowPoint = vi.fn().mockResolvedValue({ kind: 'point', x: 100, y: 140 })
    const legacy: Step = { id: 'click', kind: 'pointer.click', name: '', action: {}, target: { kind: 'point', x: 0, y: 100, reference_width: 800, reference_height: 600 } }
    const props = { gateway: api, target: { mode: 'host' as const, host }, onTargetChange: vi.fn(), onChange: vi.fn(), sessions: [], fixedWindow: true, sceneWindow: true }
    const view = render(<ScreenshotEditor {...props} step={legacy} />, { wrapper })
    await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    expect(api.capture).toHaveBeenLastCalledWith('preview', expect.any(AbortSignal))
    expect(api.windowPoint).not.toHaveBeenCalled()
    view.rerender(<ScreenshotEditor {...props} step={{ ...legacy, target: { kind: 'point', x: 0, y: 20, window_anchor: anchor } }} />)
    await waitFor(() => expect(api.windowPoint).toHaveBeenCalledWith('preview', 'scene', { x: 0, y: 20, window_anchor: anchor }, expect.any(AbortSignal)))
    expect(api.capture).toHaveBeenLastCalledWith('preview', expect.any(AbortSignal), true)
  })

  it('窗口最小化后清除旧截图，提示还原并支持刷新恢复', async () => {
    const api = gateway()
    const target: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core', host: { id: 'window', kind: 'window', generation: 1, title: '窗口' } }
    const image = { blob: new Blob(['截图'], { type: 'image/png' }), metadata: {
      width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 1, display_epoch: 1,
      frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '',
    } }
    vi.mocked(api.capture).mockResolvedValue(image)
      .mockResolvedValueOnce(image)
      .mockRejectedValueOnce(new TermousApiError('目标窗口已最小化', 'desktop_capture_window_minimized', 409))
    render(<ScreenshotEditor gateway={api} target={{ mode: 'host', host: target }} onTargetChange={vi.fn()} onChange={vi.fn()}
      sessions={[]} fixedWindow />, { wrapper })
    await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.refresh' }))
    const notice = await screen.findByRole('alert')
    expect(notice).toHaveTextContent('desktopWorkflow.errors.desktop_capture_window_minimized')
    expect(screen.queryByRole('img', { name: 'desktopWorkflow.readonlyScreen' })).not.toBeInTheDocument()
    fireEvent.click(within(notice).getByRole('button', { name: 'desktopWorkflow.refresh' }))
    expect(await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('还原确认后刷新同一预览，控制权占用时保留重试入口', async () => {
    const api = gateway()
    const target: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core', host: { id: 'window', kind: 'window', generation: 1, title: '窗口' } }
    vi.mocked(api.openPreview).mockResolvedValue({ id: 'preview', state: 'ready', can_restore_window: true })
    const restore = api.restorePreviewWindow = vi.fn()
      .mockRejectedValueOnce(new TermousApiError('桌面由其他用户控制', 'desktop_control_locked', 409))
      .mockResolvedValue(undefined)
    vi.mocked(api.capture)
      .mockRejectedValueOnce(new TermousApiError('目标窗口已最小化', 'desktop_capture_window_minimized', 409))
      .mockResolvedValue({ blob: new Blob(['恢复后的画面'], { type: 'image/png' }), metadata: {
        width: 800, height: 600, desktop_width: 800, desktop_height: 600, connection_generation: 0, display_epoch: 2,
        frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 600 }, captured_at: '',
      } })
    render(<ScreenshotEditor gateway={api} target={{ mode: 'host', host: target }} onTargetChange={vi.fn()} onChange={vi.fn()}
      sessions={[]} fixedWindow />, { wrapper })
    const name = 'desktopWorkflow.kinds.window_restore'
    fireEvent.click(await screen.findByRole('button', { name }))
    await screen.findByText('desktopWorkflow.errors.desktop_control_locked')
    expect(api.capture).toHaveBeenCalledOnce()
    await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name }))
    expect(await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })).toBeVisible()
    expect(restore.mock.calls.map(([id]) => id)).toEqual(['preview', 'preview'])
    expect(api.capture).toHaveBeenLastCalledWith('preview', expect.any(AbortSignal))
    expect(api.openPreview).toHaveBeenCalledOnce()
  })

  it('引导暂停截图观察，退出后按原目标恢复且不修改配置', async () => {
    const api = gateway()
    const change = vi.fn()
    const props = { gateway: api, target: { mode: 'session' as const, id: 'session', connectionGeneration: 1 }, onTargetChange: vi.fn(), onChange: change,
      sessions: [{ id: 'session', profile_name: '合成桌面', protocol: 'vnc' as const, connection_generation: 1, status: 'streaming' as const }] }
    vi.mocked(api.capture).mockImplementation(() => new Promise(() => {}))
    const view = render(<ScreenshotEditor {...props} enabled={false} />, { wrapper })
    await act(async () => {})
    expect(api.openPreview).not.toHaveBeenCalled()
    expect(api.capture).not.toHaveBeenCalled()
    view.rerender(<ScreenshotEditor {...props} />)
    await waitFor(() => expect(api.capture).toHaveBeenCalledOnce())
    view.rerender(<ScreenshotEditor {...props} enabled={false} />)
    await waitFor(() => expect(api.closePreview).toHaveBeenCalledExactlyOnceWith('preview'))
    expect(change).not.toHaveBeenCalled()
  })

  it('截图读取期间卸载只关闭一次观察，迟到响应不会重新显示画面', async () => {
    const api = gateway()
    let finish!: (value: Awaited<ReturnType<WorkflowMediaGateway['capture']>>) => void
    vi.mocked(api.capture).mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = render(<ScreenshotEditor gateway={api} target={{ mode: 'session', id: 'session', connectionGeneration: 1 }}
      onTargetChange={vi.fn()} onChange={vi.fn()} sessions={[{ id: 'session', profile_name: '合成桌面', protocol: 'vnc', connection_generation: 1, status: 'streaming' }]} />, { wrapper })
    await waitFor(() => expect(api.capture).toHaveBeenCalledOnce())
    view.unmount()
    expect(api.closePreview).toHaveBeenCalledExactlyOnceWith('preview')
    await act(async () => finish({ blob: new Blob(['screen']), metadata: { width: 1000, height: 500, desktop_width: 1000, desktop_height: 500, connection_generation: 1, display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 1000, height: 500 }, captured_at: '' } }))
    expect(api.closePreview).toHaveBeenCalledOnce()
    expect(screen.queryByRole('img', { name: 'desktopWorkflow.readonlyScreen' })).not.toBeInTheDocument()
  })

  it('窗口目录更新标题时保留截图观察，来源换代才重建', async () => {
    const api = gateway()
    vi.mocked(api.capture).mockImplementation(() => new Promise(() => {}))
    const original: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'core',
      host: { id: 'window', kind: 'window', title: '原窗口标题', generation: 1 } }
    const props = { gateway: api, onTargetChange: vi.fn(), onChange: vi.fn(), sessions: [], fixedWindow: true }
    const view = render(<ScreenshotEditor {...props} target={{ mode: 'host', host: original }} />, { wrapper })
    await waitFor(() => expect(api.capture).toHaveBeenCalledOnce())
    const signal = vi.mocked(api.capture).mock.calls[0][1]
    const renamed = { ...original, host: { ...original.host, title: '新窗口标题' } }
    view.rerender(<ScreenshotEditor {...props} target={{ mode: 'host', host: renamed }} />)
    expect(screen.getByText('新窗口标题')).toBeVisible()
    expect(api.openPreview).toHaveBeenCalledExactlyOnceWith('', 0, original)
    expect(api.closePreview).not.toHaveBeenCalled()
    expect(signal?.aborted).toBe(false)

    const replaced = { ...renamed, host: { ...renamed.host, generation: 2 } }
    view.rerender(<ScreenshotEditor {...props} target={{ mode: 'host', host: replaced }} />)
    await waitFor(() => expect(api.capture).toHaveBeenCalledTimes(2))
    expect(api.openPreview).toHaveBeenLastCalledWith('', 0, replaced)
    expect(api.closePreview).toHaveBeenCalledExactlyOnceWith('preview')
    expect(signal?.aborted).toBe(true)
  })

  it('模板按需预览，草稿重绘不重复读取，关闭和资源变化回收图片', async () => {
    let sequence = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:template-${++sequence}`)
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.stubGlobal('IntersectionObserver', undefined)
    const api = gateway()
    const props = { gateway: api, target: { mode: 'session' as const }, onTargetChange: vi.fn(), onChange: vi.fn(), sessions: [], step }
    const view = render(<ScreenshotEditor {...props} />, { wrapper })
    expect(api.asset).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.previewTemplate' }))
    await waitFor(() => expect(screen.getByAltText('desktopWorkflow.template')).toHaveAttribute('src', 'blob:template-1'))
    const image = screen.getByAltText('desktopWorkflow.template')
    Object.defineProperties(image, { naturalWidth: { value: 100 }, naturalHeight: { value: 50 } })
    fireEvent.load(image)
    for (const threshold of [.8, .85, .9]) view.rerender(<ScreenshotEditor {...props} step={{ ...step, image: { ...step.image!, threshold } }} />)
    await act(async () => {})
    expect(api.asset).toHaveBeenCalledOnce()
    expect(screen.getByRole('img', { name: 'desktopWorkflow.template' })).toBe(image)
    expect(revoke).not.toHaveBeenCalled()
    view.rerender(<ScreenshotEditor {...props} step={{ ...step, image: { ...step.image!, asset_id: 'replacement' } }} />)
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:template-1'))
    expect(api.asset).toHaveBeenCalledOnce()
    expect(screen.queryByRole('img', { name: 'desktopWorkflow.template' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.previewTemplate' }))
    await waitFor(() => expect(api.asset).toHaveBeenCalledTimes(2))
    await screen.findByAltText('desktopWorkflow.template')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:template-2'))
  })

  it('微调完成后才裁剪上传，失败保留原模板，成功保存来源且重新打开后恢复选框', async () => {
    let sequence = 0
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:image-${++sequence}`)
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const drawImage = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    let encode!: BlobCallback
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => { encode = callback })
    const api = gateway()
    vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['screen']), metadata: { width: 1000, height: 500, desktop_width: 1000, desktop_height: 500, connection_generation: 1, display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 1000, height: 500 }, captured_at: '' } })
    vi.mocked(api.upload).mockRejectedValueOnce(new Error('上传失败')).mockResolvedValue({ id: 'cropped', width: 201, height: 101, size: 10, sha256: '', created_at: '' })
    const change = vi.fn()
    const host = new WorkflowController(api as WorkflowGateway)
    const props = { gateway: api, target: { mode: 'session' as const, id: 'session', connectionGeneration: 1 }, onTargetChange: vi.fn(), onChange: change, onMediaTask: host.trackMediaTask,
      sessions: [{ id: 'session', profile_name: '合成桌面', protocol: 'vnc' as const, connection_generation: 1, status: 'streaming' as const }], step }
    const view = render(<ScreenshotEditor {...props} />, { wrapper })
    const image = await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    vi.spyOn(image, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 40, width: 500, height: 250 } as DOMRect)
    const canvas = screen.getByRole('group', { name: 'desktopWorkflow.selection.canvas' })
    canvas.setPointerCapture = vi.fn(); canvas.hasPointerCapture = vi.fn().mockReturnValue(true); canvas.releasePointerCapture = vi.fn()
    fireEvent.load(image)
    fireEvent.pointerDown(canvas, { clientX: 70, clientY: 90, button: 0, pointerId: 1, isPrimary: true })
    fireEvent.pointerUp(canvas, { clientX: 170, clientY: 140, button: 0, pointerId: 1, isPrimary: true })
    expect(api.upload).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.selection.useTemplate' }))
    let settled = false
    const handoff = host.settleMedia().then(() => { settled = true })
    await act(async () => {})
    expect(settled).toBe(false)
    expect(api.upload).not.toHaveBeenCalled()
    await act(async () => encode(new Blob(['cropped'], { type: 'image/png' })))
    await handoff
    expect(await screen.findByText('上传失败')).toBeVisible()
    expect(change).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.selection.useTemplate' }))
    await act(async () => encode(new Blob(['cropped'], { type: 'image/png' })))
    await waitFor(() => expect(change).toHaveBeenCalledOnce())
    const [id, update] = change.mock.calls[0] as [string, (value: Step) => Step]
    expect(id).toBe(step.id)
    const updated = update(step)
    expect(updated.image).toEqual({ ...step.image, asset_id: 'cropped', anchor: undefined,
      template_source: { region: { x: 100, y: 100, width: 201, height: 101 }, reference_width: 1000, reference_height: 500 } })
    expect(drawImage).toHaveBeenCalledWith(image, 100, 100, 201, 101, 0, 0, 201, 101)
    expect(api.asset).not.toHaveBeenCalled()
    view.rerender(<ScreenshotEditor {...props} step={{ ...step, id: 'next' }} />)
    expect(screen.queryByRole('button', { name: 'desktopWorkflow.selection.move' })).not.toBeInTheDocument()
    expect(screen.getByText('desktopWorkflow.selection.templateSourceMissing')).toBeVisible()
    view.rerender(<ScreenshotEditor {...props} step={JSON.parse(JSON.stringify(updated)) as Step} />)
    expect(screen.getByText('201 × 101')).toBeVisible()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_template' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('desktopWorkflow.selection.templateSourceMissing')).not.toBeInTheDocument()
    view.unmount()
    expect(api.closePreview).toHaveBeenCalledWith('preview')
    host.dispose()
  })

  it('打开配置直接还原查找区域，可继续微调，配置清除或参考尺寸失效时不显示旧框', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:screen')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const api = gateway()
    vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['screen']), metadata: { width: 1000, height: 500, desktop_width: 1000, desktop_height: 500, connection_generation: 1, display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 1000, height: 500 }, captured_at: '' } })
    const configured = { ...step, image: { ...step.image!, region: { x: 100, y: 100, width: 200, height: 100 }, reference_width: 1000, reference_height: 500 } }
    const change = vi.fn()
    const props = { gateway: api, target: { mode: 'session' as const, id: 'session', connectionGeneration: 1 }, onTargetChange: vi.fn(), onChange: change,
      sessions: [{ id: 'session', profile_name: '合成桌面', protocol: 'vnc' as const, connection_generation: 1, status: 'streaming' as const }], step: configured }
    const view = render(<ScreenshotEditor {...props} />, { wrapper })
    await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_region' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'desktopWorkflow.selection.move' }).parentElement).toHaveStyle({ left: '10%', top: '20%', width: '20%', height: '20%' })
    expect(change).not.toHaveBeenCalled()
    fireEvent.load(screen.getByRole('img', { name: 'desktopWorkflow.readonlyScreen' }))
    fireEvent.keyDown(screen.getByRole('button', { name: 'desktopWorkflow.selection.move' }), { key: 'ArrowRight' })
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.selection.useRegion' }))
    await waitFor(() => expect(change).toHaveBeenCalledOnce())
    const update = change.mock.calls[0]![1] as (value: Step) => Step
    const updated = update(configured)
    expect(updated.image).toEqual({ ...configured.image, region: { x: 101, y: 100, width: 200, height: 100 } })
    expect(api.upload).not.toHaveBeenCalled()
    view.rerender(<ScreenshotEditor {...props} step={updated} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.selection.applied' })).toBeDisabled()
    view.rerender(<ScreenshotEditor {...props} step={{ ...configured, image: { ...configured.image, region: undefined } }} />)
    expect(screen.queryByRole('button', { name: 'desktopWorkflow.selection.move' })).not.toBeInTheDocument()
    view.rerender(<ScreenshotEditor {...props} step={{ ...configured, image: { ...configured.image, reference_width: 2000 } }} />)
    expect(screen.queryByRole('button', { name: 'desktopWorkflow.selection.move' })).not.toBeInTheDocument()
    view.rerender(<ScreenshotEditor {...props} step={{ ...configured, image: { ...configured.image, region: { x: 900, y: 100, width: 200, height: 100 } } }} />)
    expect(screen.queryByRole('button', { name: 'desktopWorkflow.selection.move' })).not.toBeInTheDocument()
  })

  it('模板来源与查找区域独立回显，失效来源隐藏，导入替换模板后清除旧来源', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:screen')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const api = gateway()
    vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['screen']), metadata: { width: 1000, height: 500, desktop_width: 1000, desktop_height: 500, connection_generation: 1, display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 1000, height: 500 }, captured_at: '' } })
    vi.mocked(api.upload).mockResolvedValue({ id: 'imported', width: 20, height: 10, size: 10, sha256: '', created_at: '' })
    const source = { region: { x: 100, y: 100, width: 200, height: 100 }, reference_width: 1000, reference_height: 500 }
    const configured = { ...step, image: { ...step.image!, template_source: source, region: { x: 0, y: 0, width: 900, height: 400 }, reference_width: 1000, reference_height: 500 } }
    const change = vi.fn()
    const props = { gateway: api, target: { mode: 'session' as const, id: 'session', connectionGeneration: 1 }, onTargetChange: vi.fn(), onChange: change,
      sessions: [{ id: 'session', profile_name: '合成桌面', protocol: 'vnc' as const, connection_generation: 1, status: 'streaming' as const }], step: configured }
    const view = render(<ScreenshotEditor {...props} />, { wrapper })
    await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_template' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('200 × 100')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.select_region' }))
    expect(screen.getByText('900 × 400')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.select_template' }))
    expect(screen.getByText('200 × 100')).toBeVisible()
    for (const template_source of [{ ...source, reference_width: 2000 }, { ...source, region: { ...source.region, x: 950 } }]) {
      view.rerender(<ScreenshotEditor {...props} step={{ ...configured, image: { ...configured.image, template_source } }} />)
      expect(screen.queryByRole('button', { name: 'desktopWorkflow.selection.move' })).not.toBeInTheDocument()
    }
    view.rerender(<ScreenshotEditor {...props} />)
    expect(screen.getByText('200 × 100')).toBeVisible()
    expect(change).not.toHaveBeenCalled()
    const file = new File(['import'], 'template.png', { type: 'image/png' })
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } })
    await waitFor(() => expect(change).toHaveBeenCalledOnce())
    const edit = change.mock.calls[0]![1] as (value: Step) => Step
    const updated = edit(configured)
    expect(updated.image).toEqual({ ...configured.image, asset_id: 'imported', anchor: undefined, template_source: undefined })
    view.rerender(<ScreenshotEditor {...props} step={updated} />)
    expect(screen.queryByRole('button', { name: 'desktopWorkflow.selection.move' })).not.toBeInTheDocument()
  })

  it.each(['image.wait', 'if', 'pointer.click'] as const)('%s 按配置还原区域，手动模式只作用于当前步骤', async kind => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:screen')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const api = gateway()
    vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['screen']), metadata: { width: 1000, height: 500, desktop_width: 1000, desktop_height: 500, connection_generation: 1, display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 1000, height: 500 }, captured_at: '' } })
    const image = { ...step.image!, region: { x: 100, y: 100, width: 200, height: 100 }, reference_width: 1000, reference_height: 500 }
    const configured: Step = { ...step, kind, ...(kind === 'pointer.click' ? { image: undefined, target: { kind: 'image', image } } : { image }) }
    const props = { gateway: api, target: { mode: 'session' as const, id: 'session', connectionGeneration: 1 }, onTargetChange: vi.fn(), onChange: vi.fn(),
      sessions: [{ id: 'session', profile_name: '合成桌面', protocol: 'vnc' as const, connection_generation: 1, status: 'streaming' as const }], step: configured }
    const view = render(<ScreenshotEditor {...props} />, { wrapper })
    await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_region' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('200 × 100')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.select_template' }))
    view.rerender(<ScreenshotEditor {...props} step={{ ...configured, name: '修改步骤名称' }} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_template' })).toHaveAttribute('aria-pressed', 'true')
    view.rerender(<ScreenshotEditor {...props} step={{ ...configured, id: 'next' }} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_region' })).toHaveAttribute('aria-pressed', 'true')
    view.rerender(<ScreenshotEditor {...props} />)
    expect(screen.getByText('200 × 100')).toBeVisible()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_region' })).toHaveAttribute('aria-pressed', 'true')
    view.rerender(<ScreenshotEditor {...props} step={{ id: 'point', kind: 'pointer.click', name: '', action: {}, target: { kind: 'point', x: 50, y: 30, reference_width: 1000, reference_height: 500 } }} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_point' })).toHaveAttribute('aria-pressed', 'true')
    expect(props.onChange).not.toHaveBeenCalled()
    expect(api.upload).not.toHaveBeenCalled()
  })

  it('拖拽起终点分别还原各自区域，目标改为坐标定位时切回选点', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:screen')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    const user = userEvent.setup()
    const api = gateway()
    vi.mocked(api.capture).mockResolvedValue({ blob: new Blob(['screen']), metadata: { width: 1000, height: 500, desktop_width: 1000, desktop_height: 500, connection_generation: 1, display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 1000, height: 500 }, captured_at: '' } })
    const image = { ...step.image!, region: { x: 100, y: 100, width: 200, height: 100 }, reference_width: 1000, reference_height: 500 }
    const configured: Step = { id: 'drag', kind: 'pointer.drag', name: '', action: {}, target: { kind: 'image', image },
      end_target: { kind: 'image', image: { ...image, region: { x: 400, y: 200, width: 150, height: 75 } } } }
    const props = { gateway: api, target: { mode: 'session' as const, id: 'session', connectionGeneration: 1 }, onTargetChange: vi.fn(), onChange: vi.fn(),
      sessions: [{ id: 'session', profile_name: '合成桌面', protocol: 'vnc' as const, connection_generation: 1, status: 'streaming' as const }], step: configured }
    const view = render(<ScreenshotEditor {...props} />, { wrapper })
    await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    expect(screen.getByText('200 × 100')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'desktopWorkflow.select_template' }))
    await user.click(screen.getByRole('combobox', { name: 'desktopWorkflow.target' }))
    await user.click(screen.getByText('desktopWorkflow.endTarget', { exact: true }))
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_region' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('150 × 75')).toBeVisible()
    expect(screen.getByRole('button', { name: 'desktopWorkflow.selection.move' }).parentElement).toHaveStyle({ left: '40%', top: '40%', width: '15%', height: '15%' })
    view.rerender(<ScreenshotEditor {...props} step={{ ...configured, end_target: { kind: 'point', x: 40, y: 20, reference_width: 1000, reference_height: 500 } }} />)
    expect(screen.getByRole('button', { name: 'desktopWorkflow.select_point' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'desktopWorkflow.selection.move' })).not.toBeInTheDocument()
    expect(props.onChange).not.toHaveBeenCalled()
    expect(api.upload).not.toHaveBeenCalled()
  })
})
