import { fireEvent, render, screen, within } from '@testing-library/react'
import { ConfigProvider } from 'antd'
import { expect, it, vi } from 'vitest'
import { StepTree } from './StepTree'
import { moveToWindow } from '../../model/windows'
import { maxWorkflowStepDepth } from '../../model/steps'
import type { Step } from '#entities/desktop-workflow'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const actions = () => ({ onAdd: vi.fn(), onMove: vi.fn(), onCopy: vi.fn(), onRemove: vi.fn(), onToggle: vi.fn(), onSelect: vi.fn() })
const first: Step = { id: 'first', name: '第一个动作', kind: 'capture', action: {} }
const second: Step = { id: 'second', name: '第二个动作', kind: 'delay', action: {}, delay_ms: 1000 }
const wrapper = ({ children }: { children: React.ReactNode }) => <ConfigProvider theme={{ token: { motion: false } }}>{children}</ConfigProvider>

it('步骤菜单限制首尾移动，并将停用操作发送给当前步骤', async () => {
  const handlers = actions()
  render(<StepTree steps={[first, second]} {...handlers} />, { wrapper })
  fireEvent.click(screen.getAllByRole('button', { name: 'desktopWorkflow.stepActions' })[0]!)
  const menu = await screen.findByRole('menu')
  expect(within(menu).getByRole('menuitem', { name: 'desktopWorkflow.moveUp' })).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(within(menu).getByRole('menuitem', { name: 'desktopWorkflow.moveDown' }))
  expect(handlers.onMove).toHaveBeenCalledWith('first', 1)
  fireEvent.click(screen.getAllByRole('button', { name: 'desktopWorkflow.stepActions' })[1]!)
  const next = await screen.findByRole('menu')
  expect(within(next).getByRole('menuitem', { name: 'desktopWorkflow.moveDown' })).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(within(next).getByRole('menuitem', { name: 'desktopWorkflow.disableStep' }))
  expect(handlers.onToggle).toHaveBeenCalledWith('second', true)
})

it('折叠条件分支仅隐藏子步骤，重新展开后向正确分支添加步骤', async () => {
  const handlers = actions()
  render(<StepTree steps={[{ id: 'condition', name: '条件', kind: 'if', action: {}, steps: [first], else: [second] }]} {...handlers} />, { wrapper })
  const toggle = screen.getByRole('button', { name: /desktopWorkflow.condition/ })
  fireEvent.click(toggle)
  expect(screen.queryByRole('button', { name: /第一个动作/ })).not.toBeInTheDocument()
  expect(handlers.onRemove).not.toHaveBeenCalled()
  fireEvent.click(toggle)
  expect(screen.getByRole('button', { name: /第一个动作/ })).toBeVisible()
  const branch = screen.getByText('desktopWorkflow.otherwise').parentElement!
  fireEvent.click(within(branch).getByRole('button', { name: 'desktopWorkflow.addStep' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'desktopWorkflow.kinds.capture' }))
  expect(handlers.onAdd).toHaveBeenCalledWith('capture', 'condition', 'else')
})

it('窗口分组的添加菜单避开裁剪容器，并在调整窗口后更新可滚动高度', async () => {
  const handlers = actions()
  const windowGroup: Step = { id: 'window', kind: 'window.scope', name: '目标窗口', action: {} }
  const height = vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(450)
  try {
    render(<div data-testid="clipped-chain" style={{ overflow: 'hidden' }}>
      <ConfigProvider getPopupContainer={anchor => anchor?.closest<HTMLElement>('[data-testid="clipped-chain"]') ?? document.body} theme={{ token: { motion: false } }}>
        <StepTree steps={[windowGroup]} {...handlers} allows={(kind, parent) => parent ? kind !== 'window.scope' : true} />
      </ConfigProvider>
    </div>)
    const branch = screen.getByText('desktopWorkflow.windows.addChild').parentElement!
    const trigger = within(branch).getByRole('button', { name: 'desktopWorkflow.addStep' })
    const bounds = vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 310, 24, 24))
    fireEvent.click(trigger)
    const menu = await screen.findByRole('menu', { name: 'desktopWorkflow.addStep' })
    expect(screen.getByTestId('clipped-chain')).not.toContainElement(menu)
    expect(within(menu).getByRole('menuitem', { name: 'desktopWorkflow.kinds.element_read' })).toBeInTheDocument()
    expect(within(menu).getByRole('menuitem', { name: 'desktopWorkflow.kinds.element_action' })).toBeInTheDocument()
    expect(within(menu).queryByRole('menuitem', { name: 'desktopWorkflow.kinds.element_set_value' })).not.toBeInTheDocument()
    expect(menu).toHaveStyle({ maxHeight: '294px' })
    expect(trigger).toHaveAttribute('aria-expanded', 'true')

    height.mockReturnValue(780)
    fireEvent.resize(window)
    expect(menu).toHaveStyle({ maxHeight: '420px' })
    expect(within(menu).queryByRole('menuitem', { name: 'desktopWorkflow.kinds.window_scope' })).not.toBeInTheDocument()
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'desktopWorkflow.kinds.window_minimize' }))
    expect(handlers.onAdd).toHaveBeenCalledWith('window.minimize', 'window', 'steps')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(trigger)
    await screen.findByRole('menu', { name: 'desktopWorkflow.addStep' })
    bounds.mockReturnValue(new DOMRect(20, 800, 24, 24))
    fireEvent.resize(window)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
  } finally {
    height.mockRestore()
  }
})

it('绑定运行参数时不把静态默认值当作执行值，文本内容不进入摘要', () => {
  render(<StepTree steps={[{ ...second, bindings: { delay_ms: 'duration' } }, { id: 'text', kind: 'keyboard.text', name: '输入操作', action: { text: '不应显示的输入内容' } }]} {...actions()} />, { wrapper })
  expect(screen.getByText('desktopWorkflow.parameterizedStep')).toBeVisible()
  expect(screen.queryByText('1000 ms')).not.toBeInTheDocument()
  expect(screen.queryByText('不应显示的输入内容')).not.toBeInTheDocument()
})

it('受控分支折叠由宿主持有，视图重新挂载后仍保留折叠状态', () => {
  const props = { steps: [{ id: 'condition', name: '条件', kind: 'if' as const, action: {}, steps: [first] }], ...actions(), onFoldChange: vi.fn() }
  const view = render(<StepTree {...props} foldedSteps={[]} />, { wrapper })
  fireEvent.click(screen.getByRole('button', { name: /desktopWorkflow.condition/ }))
  expect(props.onFoldChange).toHaveBeenCalledWith(['condition'])
  view.unmount()
  render(<StepTree {...props} foldedSteps={['condition']} />, { wrapper })
  expect(screen.getByRole('button', { name: /desktopWorkflow.condition/ })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('button', { name: /第一个动作/ })).not.toBeInTheDocument()
})

it('组内循环隐藏窗口分组选项，含窗口分组的子树不能移入另一组', async () => {
  const group: Step = { id: 'window', kind: 'window.scope', name: '窗口一', action: {} }
  const loop: Step = { id: 'loop', kind: 'repeat', name: '循环', action: {}, steps: [{ ...group, id: 'other', name: '窗口二' }] }
  const child: Step = { id: 'child', kind: 'repeat', name: '组内循环', action: {}, steps: [second] }
  const steps = [loop, { ...group, steps: [child] }]
  render(<StepTree steps={steps} {...actions()} onMoveToWindow={vi.fn()} />, { wrapper })
  const loopLabels = screen.getAllByText('desktopWorkflow.loopBody')
  const header = loopLabels[loopLabels.length - 1]!.parentElement!
  fireEvent.click(within(header).getByRole('button', { name: 'desktopWorkflow.addStep' }))
  const menu = await screen.findByRole('menu')
  expect(within(menu).queryByRole('menuitem', { name: 'desktopWorkflow.kinds.window_scope' })).not.toBeInTheDocument()
  expect(within(menu).getByRole('menuitem', { name: 'desktopWorkflow.kinds.element_read' })).toBeInTheDocument()
  expect(moveToWindow(steps, loop.id, group.id)).toBe(steps)
  expect(moveToWindow(steps, group.id, 'other')).toBe(steps)
  expect(moveToWindow(steps, second.id, 'other')[0].steps?.[0].steps).toEqual([second])
})

it('满层级的窗口组不能接收更多子步骤', async () => {
  const group: Step = { id: 'deep-window', kind: 'window.scope', name: '最深窗口', action: {} }
  let branch = group
  for (let depth = 1; depth < maxWorkflowStepDepth; depth++) {
    branch = { id: `repeat-${depth}`, kind: 'repeat', name: '循环', action: {}, steps: [branch] }
  }
  const steps = [second, branch]
  render(<StepTree steps={steps} {...actions()} onMoveToWindow={vi.fn()} />, { wrapper })
  fireEvent.click(screen.getAllByRole('button', { name: 'desktopWorkflow.stepActions' })[0]!)
  const menu = await screen.findByRole('menu')
  expect(within(menu).queryByRole('menuitem', { name: 'desktopWorkflow.windows.move' })).not.toBeInTheDocument()
  expect(moveToWindow(steps, second.id, group.id)).toBe(steps)
})
