import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { App, ConfigProvider } from 'antd'
import { StrictMode, useRef } from 'react'
import { expect, it, vi } from 'vitest'
import type { HostDesktopTarget } from '#common/contracts'
import type { ElementInspection, Step, WorkflowElementGateway } from '#entities/desktop-workflow'
import { ScopedElementPreview } from './ScopedElementPreview'
import { ShortcutTestApp } from '../../../../../test/ShortcutTestApp'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const target: HostDesktopTarget = { kind: 'host_desktop', instance_id: 'host', host: { id: 'window', kind: 'window', generation: 1, title: '窗口' } }
const step: Step = { id: 'read', name: '', kind: 'element.read', action: {}, element: { selector: { name: '', role: '' } } }
const delay: Step = { id: 'delay', name: '', kind: 'delay', action: {}, delay_ms: 200 }
const tree: ElementInspection = { nodes: [{ parent: -1, name: '测试文本', role: 'textfield', native_id: 'input' }], truncated: false }

function fixture(): WorkflowElementGateway {
  return {
    open: vi.fn(async () => ({ id: 'scope-preview', state: 'ready' })),
    close: vi.fn(async () => {}), capture: vi.fn(async () => { throw new Error('无画面') }),
    inspect: vi.fn(async () => tree), resolve: vi.fn(async () => {}),
    sources: vi.fn(), read: vi.fn(), write: vi.fn(), receipt: vi.fn(),
  }
}

it('刷新快捷键复用控件预览附着，并让位于控件详情弹窗', async () => {
  const gateway = fixture()
  function Fixture() {
    const scope = useRef<HTMLDivElement>(null)
    return <ConfigProvider theme={{ token: { motion: false } }}><ShortcutTestApp><div ref={scope}>
      <ScopedElementPreview target={target} step={step} gateway={gateway} shortcutScope={scope} />
    </div></ShortcutTestApp></ConfigProvider>
  }
  render(<Fixture />)
  await screen.findByText('desktopWorkflow.elements.noFrame')
  const refresh = screen.getByRole('button', { name: 'desktopWorkflow.elements.reanalyze' })
  const shortcut = { code: 'KeyR', key: 'r', ctrlKey: true }
  expect(fireEvent.keyDown(refresh, shortcut)).toBe(false)
  fireEvent.keyUp(refresh, shortcut)
  await waitFor(() => expect(gateway.inspect).toHaveBeenCalledTimes(2))
  expect(gateway.capture).toHaveBeenCalledTimes(2)
  expect(gateway.open).toHaveBeenCalledOnce()

  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.windows.details' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.keyDown(dialog, shortcut)
  fireEvent.keyUp(dialog, shortcut)
  expect(gateway.inspect).toHaveBeenCalledTimes(2)
})

it('控件动作使用核验后的预览，执行后重取截图和控件树', async () => {
  const gateway = fixture()
  const execute = vi.fn().mockResolvedValue({ state: 'accepted' })
  const selected: Step = { id: 'write', kind: 'element.action', name: '', action: {},
    element: { selector: { role: 'textfield', name: '测试文本', native_id: 'input' }, action: { kind: 'set_value', value: '' } } }
  render(<ScopedElementPreview target={target} step={selected} gateway={gateway} executePreviewStep={execute}
    stepExecution={{ schemaVersion: 7, parameters: [] }} />, { wrapper: App })
  const button = await waitFor(() => {
    const current = screen.getByRole('button', { name: 'desktopWorkflow.previewStep.execute' })
    expect(current).toBeEnabled()
    return current
  })
  fireEvent.click(button)
  await waitFor(() => expect(gateway.inspect).toHaveBeenCalledTimes(2))
  expect(execute).toHaveBeenCalledExactlyOnceWith('scope-preview', expect.objectContaining({ step: selected }), expect.any(AbortSignal))
  expect(gateway.capture).toHaveBeenCalledTimes(2)
  expect(gateway.open).toHaveBeenCalledTimes(1)
})

it('窗口分组和普通步骤按按钮分析，同一窗口内切换步骤可复用结果', async () => {
  const gateway = fixture()
  const group: Step = { id: 'scope', name: '', kind: 'window.scope', action: {}, steps: [delay, step] }
  const page = render(<ScopedElementPreview target={target} step={group} gateway={gateway} />)
  page.rerender(<ScopedElementPreview target={target} step={delay} gateway={gateway} />)
  await act(async () => {})
  expect(gateway.open).not.toHaveBeenCalled()
  expect(gateway.capture).not.toHaveBeenCalled()
  expect(gateway.inspect).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.windows.analyzeControls' }))
  await screen.findByText('desktopWorkflow.elements.noFrame')
  page.rerender(<ScopedElementPreview target={target} step={step} gateway={gateway} />)
  page.rerender(<ScopedElementPreview target={target} step={delay} gateway={gateway} />)
  await act(async () => {})
  expect(gateway.open).toHaveBeenCalledTimes(1)
  expect(gateway.inspect).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'desktopWorkflow.windows.details' })).toBeEnabled()
})

it('从普通步骤选中新增控件步骤时只启动一次分析', async () => {
  const gateway = fixture()
  const view = (selected: Step, refresh?: number) => <StrictMode>
    <ScopedElementPreview target={target} step={selected} gateway={gateway} refresh={refresh} />
  </StrictMode>
  const page = render(view(delay))
  page.rerender(view(step, 1))
  await screen.findByText('desktopWorkflow.elements.noFrame')
  expect(gateway.open).toHaveBeenCalledTimes(1)
  expect(gateway.capture).toHaveBeenCalledTimes(1)
  expect(gateway.inspect).toHaveBeenCalledTimes(1)
})

it('截图工具按需打开控件详情，重复打开复用此前的分析', async () => {
  const gateway = fixture()
  const capture: Step = { id: 'capture', name: '', kind: 'capture', action: {} }
  const page = render(<ScopedElementPreview target={target} step={capture} gateway={gateway}
    renderScreenshot={actions => <section aria-label="截图工具">{actions}</section>} />, {
    wrapper: ({ children }) => <ConfigProvider theme={{ token: { motion: false } }}>{children}</ConfigProvider>,
  })
  const tools = screen.getByRole('region', { name: '截图工具' })
  await act(async () => {})
  expect(gateway.open).not.toHaveBeenCalled()
  fireEvent.click(within(tools).getByRole('button', { name: 'desktopWorkflow.windows.analyzeControls' }))
  const dialog = await screen.findByRole('dialog')
  expect(await within(dialog).findByText('测试文本')).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.exchange.close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  const details = within(tools).getByRole('button', { name: 'desktopWorkflow.windows.viewControls' })
  await waitFor(() => expect(details).toHaveFocus())
  fireEvent.click(details)
  expect(await within(await screen.findByRole('dialog')).findByText('测试文本')).toBeInTheDocument()
  expect(gateway.inspect).toHaveBeenCalledTimes(1)
  page.unmount()
  expect(gateway.close).toHaveBeenCalledExactlyOnceWith('scope-preview')
})

it('编辑画布和详情共享窗口附着，截图缺失时从树选择控件', async () => {
  const gateway = fixture()
  const apply = vi.fn(async () => {})
  const page = render(<ScopedElementPreview target={target} step={step} gateway={gateway} onApply={apply} />)
  expect(await screen.findByText('desktopWorkflow.elements.noFrame')).toBeVisible()
  expect(screen.queryByRole('tree')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.windows.details' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByText('测试文本'))
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.windows.useControl' }))
  const selector = { role: 'textfield', name: '测试文本', native_id: 'input' }
  await waitFor(() => expect(apply).toHaveBeenCalledWith(selector, false))
  expect(gateway.resolve).toHaveBeenCalledWith('scope-preview', selector, expect.any(AbortSignal))
  expect(gateway.open).toHaveBeenCalledTimes(1)
  expect(gateway.inspect).toHaveBeenCalledTimes(1)
  page.unmount()
  expect(gateway.close).toHaveBeenCalledWith('scope-preview')
})

it('画布双击按命中控件核验并启用，拖动和歧义无法套用定位条件', async () => {
  const gateway = fixture()
  vi.mocked(gateway.inspect).mockResolvedValue({
    ...tree,
    nodes: [{ parent: -1, name: '容器', role: 'group' }, { ...tree.nodes[0], parent: 0 }],
    highlights: { 0: { x: 0, y: 0, width: 90, height: 90 }, 1: { x: 20, y: 20, width: 30, height: 20 } },
  })
  vi.mocked(gateway.capture).mockResolvedValue({
    screenshotID: 'current', blob: new Blob(['截图'], { type: 'image/png' }),
    metadata: { width: 100, height: 100, desktop_width: 100, desktop_height: 100, connection_generation: 1,
      display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 100, height: 100 }, captured_at: '' },
  })
  const apply = vi.fn()
  render(<ScopedElementPreview target={target} step={{ ...step, disabled: true }} gateway={gateway} onApply={apply} />)
  const image = await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
  fireEvent.load(image)
  const viewport = screen.getByRole('group', { name: 'desktopWorkflow.previewTools.viewport' })
  vi.spyOn(image.parentElement!, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 100, height: 100 } as DOMRect)
  const mouse = (x: number) => ({ clientX: x, clientY: 30, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0 })
  const pick = () => {
    fireEvent.pointerDown(viewport, mouse(30))
    fireEvent.pointerUp(viewport, mouse(30))
  }
  pick()
  fireEvent.pointerDown(viewport, mouse(30))
  fireEvent.pointerMove(viewport, mouse(42))
  fireEvent.pointerUp(viewport, mouse(30))
  fireEvent.doubleClick(viewport, mouse(30))
  expect(gateway.resolve).not.toHaveBeenCalled()

  vi.mocked(gateway.resolve).mockRejectedValueOnce(new Error('多个控件匹配'))
  pick()
  pick()
  fireEvent.doubleClick(viewport, mouse(30))
  expect(await screen.findByRole('alert')).toHaveTextContent('多个控件匹配')
  expect(apply).not.toHaveBeenCalled()

  pick()
  pick()
  fireEvent.doubleClick(viewport, mouse(30))
  const selector = { role: 'textfield', name: '测试文本', native_id: 'input' }
  await waitFor(() => expect(apply).toHaveBeenCalledExactlyOnceWith(selector, true))
  expect(gateway.resolve).toHaveBeenLastCalledWith('scope-preview', selector, expect.any(AbortSignal))
})

it('详情弹窗关闭后忽略待核验的选用结果', async () => {
  const gateway = fixture()
  let finish!: () => void
  vi.mocked(gateway.resolve).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  const apply = vi.fn()
  render(<ScopedElementPreview target={target} step={step} gateway={gateway} onApply={apply} />)
  fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.windows.details' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(await within(dialog).findByText('测试文本'))
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.windows.useControl' }))
  expect(gateway.resolve).toHaveBeenCalledTimes(1)
  fireEvent.click(within(dialog).getByRole('button', { name: 'desktopWorkflow.cancel' }))
  await act(async () => finish())
  expect(apply).not.toHaveBeenCalled()
})

it('连续新增步骤合并为一次等待中的刷新', async () => {
  const gateway = fixture()
  let finish!: (value: ElementInspection) => void
  vi.mocked(gateway.inspect).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const page = render(<ScopedElementPreview target={target} step={step} gateway={gateway} />)
  await waitFor(() => expect(gateway.inspect).toHaveBeenCalledTimes(1))
  page.rerender(<ScopedElementPreview target={target} step={{ ...step, id: 'second' }} gateway={gateway} refresh={1} />)
  page.rerender(<ScopedElementPreview target={target} step={{ ...step, id: 'third' }} gateway={gateway} refresh={2} />)
  await act(async () => { finish(tree) })
  await waitFor(() => expect(gateway.inspect).toHaveBeenCalledTimes(2))
  expect(gateway.open).toHaveBeenCalledTimes(1)
})

it('退回普通步骤时清除排队的自动刷新，保留已请求的结果', async () => {
  const gateway = fixture()
  let finish!: (value: ElementInspection) => void
  vi.mocked(gateway.inspect).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const page = render(<ScopedElementPreview target={target} step={step} gateway={gateway} />)
  await waitFor(() => expect(gateway.inspect).toHaveBeenCalledTimes(1))
  page.rerender(<ScopedElementPreview target={target} step={{ ...step, id: 'second' }} gateway={gateway} refresh={1} />)
  await act(async () => {})
  page.rerender(<ScopedElementPreview target={target} step={delay} gateway={gateway} refresh={1} />)
  await act(async () => finish(tree))
  expect(await screen.findByText('desktopWorkflow.elements.noFrame')).toBeVisible()
  expect(gateway.inspect).toHaveBeenCalledTimes(1)
})
