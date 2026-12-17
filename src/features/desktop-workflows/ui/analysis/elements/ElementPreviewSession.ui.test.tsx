import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { HostDesktopTarget } from '#common/contracts'
import type { ElementSnapshot, Preview, WorkflowElementGateway } from '#entities/desktop-workflow'
import { ElementPreviewSession } from './ElementPreviewSession'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const target: HostDesktopTarget = {
  kind: 'host_desktop', instance_id: 'core', host: { id: 'source', kind: 'window', generation: 1, title: '窗口' },
}
const label = (key: string) => `desktopWorkflow.elements.${key}`
const screenshot = (screenshotID: string): ElementSnapshot => ({
  screenshotID, blob: new Blob(['截图'], { type: 'image/png' }),
  metadata: { width: 800, height: 400, desktop_width: 800, desktop_height: 400, connection_generation: 1,
    display_epoch: 1, frame_sequence: 1, region: { x: 0, y: 0, width: 800, height: 400 }, captured_at: '' },
})
const mouse = (x: number, y: number) => ({ clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0 })

function gatewayFixture(): WorkflowElementGateway {
  return {
    open: vi.fn(async () => ({ id: 'preview', state: 'ready' })),
    close: vi.fn(async () => {}),
    inspect: vi.fn(async () => ({ nodes: [{ parent: -1, name: '测试输入框', role: 'textfield' }], truncated: false })),
    read: vi.fn(async () => ({ value: '' })),
    resolve: vi.fn(async () => {}),
    write: vi.fn<WorkflowElementGateway['write']>(async (_id, input) => ({ client_request_id: input.client_request_id, delivery: 'confirmed' })),
    receipt: vi.fn(), capture: vi.fn(async () => { throw new Error('窗口已最小化') }), sources: vi.fn(),
  }
}

describe('窗口控件预览', () => {
  it('SDK 暂不可用时保留截图并显示失败原因', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.capture).mockResolvedValue(screenshot('current'))
    vi.mocked(gateway.inspect).mockRejectedValue(Object.assign(new Error('SDK 暂不可用'), {
      code: 'desktop_element_sdk_unavailable',
    }))
    render(<ElementPreviewSession gateway={gateway} target={target} />)
    expect(await screen.findByText('desktopWorkflow.errors.desktop_element_sdk_unavailable')).toBeVisible()
    expect(await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })).toBeVisible()
    expect(screen.queryByRole('treeitem')).not.toBeInTheDocument()
  })

  it('左右分栏保留控件结果，窄窗自动堆叠并恢复已调整的宽度', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
    const storageKey = 'termous.ui.desktopWorkflow.elementSidebarWidth.v1'
    const gateway = gatewayFixture()
    const view = render(<ElementPreviewSession gateway={gateway} target={target} />)
    try {
      await screen.findByText(label('noFrame'))
      const handle = screen.getByRole('separator', { name: 'app.resizeSidebar' })
      const initial = Number(handle.getAttribute('aria-valuenow'))
      fireEvent.keyDown(handle, { key: 'ArrowRight' })
      expect(handle).toHaveAttribute('aria-valuenow', String(initial + 24))

      width.mockReturnValue(650)
      fireEvent(window, new Event('resize'))
      expect(screen.queryByRole('separator')).not.toBeInTheDocument()
      expect(screen.getByText('测试输入框')).toBeVisible()

      width.mockReturnValue(1200)
      fireEvent(window, new Event('resize'))
      expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', String(initial + 24))
      expect(gateway.inspect).toHaveBeenCalledOnce()

      view.rerender(<ElementPreviewSession key="new" gateway={gateway} target={{ ...target, host: { ...target.host, id: 'another' } }} />)
      const restored = screen.getByRole('separator')
      expect(restored).toHaveAttribute('aria-valuenow', String(initial + 24))
      fireEvent.doubleClick(restored)
      expect(restored).toHaveAttribute('aria-valuenow', String(initial))
    } finally {
      view.unmount()
      width.mockRestore()
      localStorage.removeItem(storageKey)
    }
  })

  it('在绑定窗口内读值、设值并显示确认回执', async () => {
    const gateway = gatewayFixture()
    const page = render(<ElementPreviewSession gateway={gateway} target={target} />)
    expect(await screen.findByText(label('noFrame'))).toBeVisible()
    expect(gateway.inspect).toHaveBeenCalledWith('preview', undefined, expect.any(AbortSignal))
    fireEvent.click(await screen.findByText('测试输入框'))
    fireEvent.click(screen.getByRole('button', { name: label('readValue') }))
    expect(await screen.findByText(label('emptyValue'))).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: label('testWrite') }))
    fireEvent.change(screen.getByRole('textbox', { name: label('testInput') }), { target: { value: '已修改' } })
    fireEvent.click(screen.getByRole('button', { name: label('submitValue') }))
    expect(await screen.findByText(label('delivery.confirmed'))).toBeVisible()
    expect(screen.getByText('已修改', { selector: 'pre' })).toBeVisible()
    expect(gateway.write).toHaveBeenCalledTimes(1)
    page.unmount()
    expect(gateway.close).toHaveBeenCalledWith('preview')
  })

  it('同名及未命名控件使用所选节点的原生 ID', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.inspect).mockResolvedValue({
      nodes: [
        { parent: -1, name: '同名输入框', role: 'textfield', native_id: 'first-field' },
        { parent: -1, name: '同名输入框', role: 'textfield', native_id: 'second-field' },
        { parent: -1, name: '', role: 'textfield', native_id: 'unnamed-field' },
      ],
      truncated: false,
    })
    render(<ElementPreviewSession gateway={gateway} target={target} />)
    const nodes = await screen.findAllByRole('treeitem', { name: /同名输入框/ })
    fireEvent.click(within(nodes[1]!).getByText('同名输入框'))
    expect(screen.getByText('second-field')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: label('readValue') }))
    const selector = { role: 'textfield', name: '同名输入框', native_id: 'second-field' }
    await waitFor(() => expect(gateway.read).toHaveBeenCalledWith('preview', selector, expect.any(AbortSignal)))
    await screen.findByText(label('emptyValue'))

    fireEvent.click(screen.getByRole('button', { name: label('testWrite') }))
    fireEvent.change(screen.getByRole('textbox', { name: label('testInput') }), { target: { value: '新值' } })
    fireEvent.click(screen.getByRole('button', { name: label('submitValue') }))
    await screen.findByText(label('delivery.confirmed'))
    expect(gateway.write).toHaveBeenCalledWith('preview', expect.objectContaining({ selector, value: '新值' }))

    fireEvent.click(screen.getByText(label('unnamed')))
    fireEvent.click(screen.getByRole('button', { name: label('readValue') }))
    await waitFor(() => expect(gateway.read).toHaveBeenLastCalledWith('preview',
      { role: 'textfield', name: '', native_id: 'unnamed-field' }, expect.any(AbortSignal)))
  })

  it('关闭后才返回的附着被回收', async () => {
    const gateway = gatewayFixture()
    let opened!: (preview: { id: string; state: string }) => void
    gateway.open = vi.fn(() => new Promise<Preview>(resolve => { opened = resolve }))
    const page = render(<ElementPreviewSession gateway={gateway} target={target} />)
    await waitFor(() => expect(gateway.open).toHaveBeenCalled())
    page.unmount()
    opened({ id: 'late', state: 'ready' })
    await waitFor(() => expect(gateway.close).toHaveBeenCalledWith('late'))
    expect(gateway.capture).not.toHaveBeenCalled()
    expect(gateway.inspect).not.toHaveBeenCalled()
  })

  it('超时后的系统控件树可按原生 ID 搜索并查看，且不提供操作入口', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.inspect).mockResolvedValue({
      nodes: [
        { parent: -1, name: '窗口', role: 'window' },
        { parent: 0, name: '', role: 'textfield', native_id: 'address-field' },
      ],
      truncated: true,
      preview_only: true,
    })
    render(<ElementPreviewSession gateway={gateway} target={target} />)
    const search = await screen.findByRole('textbox', { name: label('searchControls') })
    fireEvent.change(search, { target: { value: 'address-field' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(await screen.findByText(label('previewOnly'))).toBeVisible()
    expect(screen.getByText('address-field')).toBeVisible()
    for (const action of ['readValue', 'testWrite']) {
      expect(screen.queryByRole('button', { name: label(action) })).not.toBeInTheDocument()
    }
  })

  it('自动分析同一张截图并选取重叠区域中更小的控件', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.capture).mockResolvedValue(screenshot('截图一'))
    vi.mocked(gateway.inspect).mockResolvedValue({
      truncated: false,
      nodes: [
        { parent: -1, name: '测试窗口', role: 'window' },
        { parent: 0, name: '测试容器', role: 'group' },
        { parent: 1, name: '测试按钮', role: 'button' },
      ],
      highlights: { '0': { x: 0, y: 0, width: 800, height: 400 }, '1': { x: 40, y: 40, width: 400, height: 200 },
        '2': { x: 80, y: 80, width: 160, height: 40 } },
    })
    const view = render(<StrictMode><ElementPreviewSession gateway={gateway} target={target} /></StrictMode>)
    const image = await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    fireEvent.load(image)
    const viewport = screen.getByRole('group', { name: 'desktopWorkflow.previewTools.viewport' })
    vi.spyOn(image.parentElement!, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 40, width: 400, height: 200 } as DOMRect)
    const click = (x: number, y: number) => {
      fireEvent.pointerDown(viewport, mouse(x, y))
      fireEvent.pointerUp(viewport, mouse(x, y))
    }

    expect(gateway.open).toHaveBeenCalledTimes(1)
    expect(gateway.capture).toHaveBeenCalledTimes(1)
    expect(gateway.inspect).toHaveBeenCalledWith('preview', '截图一', expect.any(AbortSignal))
    expect(screen.queryByRole('treeitem', { name: /测试按钮/ })).not.toBeInTheDocument()
    const search = screen.getByRole('textbox', { name: label('searchControls') })
    fireEvent.change(search, { target: { value: '找不到' } })
    expect(screen.getByText(label('noControlMatches'))).toBeVisible()
    click(85, 85)
    expect(await screen.findByRole('treeitem', { name: /测试按钮/ })).toHaveAttribute('aria-selected', 'true')
    expect(search).toHaveValue('')
    expect(view.container.querySelector('[data-control-region="2"]')).toBeInTheDocument()

    fireEvent.pointerDown(viewport, mouse(58, 66))
    fireEvent.pointerMove(viewport, mouse(90, 66))
    fireEvent.pointerUp(viewport, mouse(58, 66))
    expect(view.container.querySelector('[data-control-region="2"]')).toBeInTheDocument()
    fireEvent.click(screen.getByText('测试容器'))
    expect(view.container.querySelector('[data-control-region="1"]')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: label('showBounds') }))
    expect(view.container.querySelector('[data-control-region]')).not.toBeInTheDocument()
    expect(screen.getByRole('treeitem', { name: /测试容器/ })).toHaveAttribute('aria-selected', 'true')

    vi.mocked(gateway.capture).mockResolvedValue(screenshot('截图二'))
    fireEvent.click(screen.getByRole('button', { name: label('reanalyze') }))
    await waitFor(() => expect(gateway.inspect).toHaveBeenLastCalledWith('preview', '截图二', expect.any(AbortSignal)))
    expect(gateway.open).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('treeitem', { name: /测试容器/ })).toHaveAttribute('aria-selected', 'false')
  })

  it('按类型筛选时保留祖先，可用键盘选中结果并恢复原展开状态', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.inspect).mockResolvedValue({
      truncated: false,
      nodes: [
        { parent: -1, name: '测试窗口', role: 'window' },
        { parent: 0, name: '窗体内容', role: 'group' },
        { parent: 1, name: '确认', role: 'button' },
        { parent: 0, name: '输入地址', role: 'textfield' },
      ],
    })
    render(<ElementPreviewSession gateway={gateway} target={target} />)
    const search = await screen.findByRole('textbox', { name: label('searchControls') })
    expect(screen.getByRole('treeitem', { name: /窗体内容/ })).toHaveAttribute('aria-expanded', 'false')
    fireEvent.change(search, { target: { value: ' BUTTON ' } })
    expect(screen.getByRole('treeitem', { name: /窗体内容/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('treeitem', { name: /输入地址/ })).not.toBeInTheDocument()
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(screen.getByRole('treeitem', { name: /确认/ })).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search).toHaveValue('')
    expect(screen.getByRole('treeitem', { name: /窗体内容/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('treeitem', { name: /输入地址/ })).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.expandAll' }))
    expect(await screen.findByRole('treeitem', { name: /确认/ })).toHaveAttribute('aria-selected', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'desktopWorkflow.collapseAll' }))
    expect(screen.getByRole('treeitem', { name: /测试窗口/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('在大控件树中只挂载视区内的行，画面点选能定位第 512 项之后的控件', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.capture).mockResolvedValue(screenshot('大型窗口截图'))
    vi.mocked(gateway.inspect).mockResolvedValue({
      truncated: false,
      nodes: [
        { parent: -1, name: '大型窗口', role: 'window' },
        ...Array.from({ length: 1200 }, (_, index) => ({ parent: 0, name: `单元格 ${index + 1}`, role: 'cell' })),
      ],
      highlights: { '1200': { x: 80, y: 80, width: 160, height: 40 } },
    })
    const page = render(<ElementPreviewSession gateway={gateway} target={target} />)
    const image = await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    fireEvent.load(image)
    const viewport = screen.getByRole('group', { name: 'desktopWorkflow.previewTools.viewport' })
    vi.spyOn(image.parentElement!, 'getBoundingClientRect').mockReturnValue({ left: 20, top: 40, width: 400, height: 200 } as DOMRect)

    expect(screen.getAllByRole('treeitem').length).toBeLessThan(30)
    expect(screen.queryByRole('treeitem', { name: /单元格 1200/ })).not.toBeInTheDocument()
    // jsdom 不计算尺寸，为虚拟列表提供与预览初始高度一致的滚动视区。
    const holder = page.container.querySelector('.ant-tree-list-holder')!
    Object.defineProperty(holder, 'clientHeight', { value: 272 })
    fireEvent.pointerDown(viewport, mouse(85, 85))
    fireEvent.pointerUp(viewport, mouse(85, 85))
    expect(await screen.findByRole('treeitem', { name: /单元格 1200/ })).toHaveAttribute('aria-selected', 'true')
    expect(page.container.querySelector('[data-control-region="1200"]')).toBeInTheDocument()

    const search = screen.getByRole('textbox', { name: label('searchControls') })
    fireEvent.change(search, { target: { value: '单元格 703' } })
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(await screen.findByRole('treeitem', { name: /单元格 703/ })).toHaveAttribute('aria-selected', 'true')
    expect(gateway.inspect).toHaveBeenCalledTimes(1)
  })

  it('换窗时取消旧截图并回收旧预览，迟到截图无法进入控件树', async () => {
    const gateway = gatewayFixture()
    let captureOld!: (photo: ElementSnapshot) => void
    vi.mocked(gateway.open).mockResolvedValueOnce({ id: 'old', state: 'ready' })
    vi.mocked(gateway.capture).mockImplementationOnce(() => new Promise(resolve => { captureOld = resolve }))
    const page = render(<ElementPreviewSession key="old" gateway={gateway} target={target} />)
    await waitFor(() => expect(gateway.capture).toHaveBeenCalledWith('old', expect.any(AbortSignal)))
    const oldSignal = vi.mocked(gateway.capture).mock.calls[0][1]

    vi.mocked(gateway.capture).mockResolvedValue(screenshot('新窗口截图'))
    page.rerender(<ElementPreviewSession key="new" gateway={gateway} target={{ ...target, host: { ...target.host, id: 'other' } }} />)
    expect(oldSignal?.aborted).toBe(true)
    expect(gateway.close).toHaveBeenCalledWith('old')
    await screen.findByRole('img', { name: 'desktopWorkflow.readonlyScreen' })
    await act(async () => { captureOld(screenshot('旧截图')) })
    expect(gateway.inspect).toHaveBeenCalledTimes(1)
    expect(gateway.inspect).toHaveBeenCalledWith('preview', '新窗口截图', expect.any(AbortSignal))
  })

  it('重新分析时恢复过期预览，并提示核对旧窗口附着的待确认操作', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.write).mockImplementationOnce(async (_id, input) => ({ client_request_id: input.client_request_id, pending: true }))
    render(<ElementPreviewSession gateway={gateway} target={target} />)
    fireEvent.click(await screen.findByText('测试输入框'))
    fireEvent.click(screen.getByRole('button', { name: label('testWrite') }))
    fireEvent.change(screen.getByRole('textbox', { name: label('testInput') }), { target: { value: '待核对' } })
    fireEvent.click(screen.getByRole('button', { name: label('submitValue') }))
    expect(await screen.findByText(label('delivery.pending'))).toBeVisible()

    const expired = Object.assign(new Error('预览已到期'), { code: 'desktop_workflow_not_found' })
    vi.mocked(gateway.inspect).mockRejectedValueOnce(expired)
    vi.mocked(gateway.open).mockResolvedValueOnce({ id: 'new-preview', state: 'ready' })
    fireEvent.click(screen.getByRole('button', { name: label('reanalyze') }))
    expect(await screen.findByText(label('delivery.uncertain'))).toBeVisible()
    expect(gateway.close).toHaveBeenCalledWith('preview')
    await waitFor(() => expect(gateway.inspect).toHaveBeenLastCalledWith('new-preview', undefined, expect.any(AbortSignal)))
    expect(screen.queryByRole('button', { name: label('checkReceipt') })).not.toBeInTheDocument()
  })

  it('附着失效后显式重试会重新附着，失败时也结束旧回执的等待状态', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.capture).mockResolvedValue(screenshot('current'))
    vi.mocked(gateway.write).mockImplementationOnce(async (_id, input) => ({ client_request_id: input.client_request_id, pending: true }))
    render(<ElementPreviewSession gateway={gateway} target={target} />)
    fireEvent.click(await screen.findByText('测试输入框'))
    fireEvent.click(screen.getByRole('button', { name: label('testWrite') }))
    fireEvent.change(screen.getByRole('textbox', { name: label('testInput') }), { target: { value: '待核对' } })
    fireEvent.click(screen.getByRole('button', { name: label('submitValue') }))
    await screen.findByText(label('delivery.pending'))

    const reload = screen.getByRole('button', { name: label('reanalyze') })
    vi.mocked(gateway.inspect).mockRejectedValueOnce(Object.assign(new Error('窗口附着失效'), { code: 'desktop_generation_stale' }))
    fireEvent.click(reload)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByRole('img', { name: 'desktopWorkflow.readonlyScreen' })).not.toBeInTheDocument()
    expect(gateway.open).toHaveBeenCalledTimes(1)
    expect(gateway.close).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: label('checkReceipt') })).toBeEnabled()

    vi.mocked(gateway.open).mockRejectedValueOnce(new Error('窗口暂不可用'))
    fireEvent.click(reload)
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('窗口暂不可用'))
    expect(gateway.close).toHaveBeenCalledExactlyOnceWith('preview')
    expect(screen.getByText(label('delivery.uncertain'))).toBeVisible()
    expect(screen.queryByRole('button', { name: label('checkReceipt') })).not.toBeInTheDocument()

    vi.mocked(gateway.open).mockResolvedValueOnce({ id: 'new-preview', state: 'ready' })
    fireEvent.click(reload)
    await waitFor(() => expect(gateway.inspect).toHaveBeenLastCalledWith('new-preview', 'current', expect.any(AbortSignal)))
  })

  it('查询回执遇到临时错误时保留查询，原记录已丢失时以待确认结束', async () => {
    const gateway = gatewayFixture()
    vi.mocked(gateway.write).mockRejectedValueOnce(new Error('连接中断'))
    vi.mocked(gateway.receipt).mockRejectedValueOnce(new Error('查询暂时失败'))
      .mockRejectedValueOnce(Object.assign(new Error('设值记录不存在'), { code: 'desktop_not_found' }))
    render(<ElementPreviewSession gateway={gateway} target={target} />)
    fireEvent.click(await screen.findByText('测试输入框'))
    fireEvent.click(screen.getByRole('button', { name: label('testWrite') }))
    fireEvent.change(screen.getByRole('textbox', { name: label('testInput') }), { target: { value: '待核对' } })
    fireEvent.click(screen.getByRole('button', { name: label('submitValue') }))
    const check = await screen.findByRole('button', { name: label('checkReceipt') })
    await waitFor(() => expect(check).toBeEnabled())
    fireEvent.click(check)
    expect(await screen.findByRole('alert')).toHaveTextContent('查询暂时失败')
    expect(check).toBeEnabled()

    fireEvent.click(check)
    expect(await screen.findByText(label('delivery.uncertain'))).toBeVisible()
    expect(check).not.toBeInTheDocument()
    expect(gateway.write).toHaveBeenCalledTimes(1)
    const requestID = vi.mocked(gateway.write).mock.calls[0][1].client_request_id
    expect(gateway.receipt).toHaveBeenLastCalledWith('preview', requestID, expect.any(AbortSignal))
  })
})
