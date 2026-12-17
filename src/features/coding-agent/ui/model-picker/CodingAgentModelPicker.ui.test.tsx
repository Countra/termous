import { useState } from 'react'
import { ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentModel } from '#common/coding-agent'
import { CodingAgentModelPicker } from './CodingAgentModelPicker'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key }) }))

const models: CodingAgentModel[] = [
  { id: 'native', name: 'Native', efforts: ['low', 'high', 'max'], default_effort: 'high', default: true },
  { id: 'second', name: 'Second', efforts: ['low', 'medium'], default_effort: 'medium', default: false },
]
function fixture(apply = vi.fn().mockResolvedValue(undefined), value = { model: 'native', effort: 'max' }, catalog = models, previousEffort?: string) {
  const wheel = vi.fn()
  function View() {
    const [open, setOpen] = useState(false)
    return <ConfigProvider theme={{ token: { motion: false } }}><div onWheel={wheel}><CodingAgentModelPicker models={catalog} value={value} previousEffort={previousEffort} disabled={false} open={open} onOpenChange={setOpen} apply={apply} /></div></ConfigProvider>
  }
  render(<View />)
  return { apply, wheel }
}

test('原生新档位保留名称，持续执行不占滑块位置，主动开启才提交', async () => {
  const user = userEvent.setup()
  const f = fixture(undefined, { model: 'native', effort: 'future' }, [{ ...models[0], supports_persistent: true, efforts: ['low', 'future', 'persistent'] }])
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  expect(screen.getByRole('slider')).toHaveAttribute('max', '1')
  expect(screen.getByRole('slider')).toHaveAttribute('aria-valuetext', 'future')
  const toggle = screen.getByRole('button', { name: 'Persistent', pressed: false })
  expect(toggle).toHaveAttribute('aria-description', 'codingAgent.persistentHint')
  expect(f.apply).not.toHaveBeenCalled()
  await user.click(toggle)
  expect(f.apply).toHaveBeenCalledExactlyOnceWith({ effort: 'persistent' })
})

test.each([['max', 'max'], ['removed', 'high']])('关闭持续执行时优先恢复有效原值 %s', async (previous, effort) => {
  const user = userEvent.setup()
  const f = fixture(undefined, { model: 'native', effort: 'persistent' }, [{ ...models[0], supports_persistent: true }], previous)
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  const slider = screen.getByRole('slider')
  expect(slider).toBeDisabled()
  expect(slider).toHaveAttribute('aria-valuetext', 'Persistent')
  expect(slider).toHaveValue(String(models[0].efforts.indexOf(effort)))
  const toggle = screen.getByRole('button', { name: 'Persistent', pressed: true })
  expect(toggle).toHaveAttribute('aria-description', 'codingAgent.exitPersistent')
  await user.click(toggle)
  expect(f.apply).toHaveBeenCalledExactlyOnceWith({ effort })
})

test('退出持续执行失败时标题和恢复位置保持一致，不提前显示普通档位', async () => {
  let reject!: (reason: Error) => void
  const apply = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail }))
  const user = userEvent.setup()
  fixture(apply, { model: 'native', effort: 'persistent' }, [{ ...models[0], supports_persistent: true }], 'low')
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  const slider = screen.getByRole('slider')
  const toggle = screen.getByRole('button', { name: 'Persistent', pressed: true })
  await user.click(screen.getByRole('button', { name: 'codingAgent.resetEffort' }))
  expect(apply).toHaveBeenCalledExactlyOnceWith({ effort: 'high' })
  expect(toggle).toBeDisabled()
  expect(slider).toHaveAttribute('aria-valuetext', 'Persistent')
  expect(slider).toHaveValue('0')
  reject(new Error('native error'))
  await waitFor(() => expect(toggle).toBeEnabled())
  expect(toggle).toHaveAttribute('aria-pressed', 'true')
  expect(slider).toHaveAttribute('aria-valuetext', 'Persistent')
})

test('没有原档位和有效默认值时仍可手动选择普通强度', async () => {
  const user = userEvent.setup()
  const f = fixture(undefined, { model: 'native', effort: 'persistent' }, [{ ...models[0], default_effort: '', supports_persistent: true }])
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  expect(screen.getByRole('button', { name: 'Persistent', pressed: true })).toBeDisabled()
  const slider = screen.getByRole('slider')
  expect(slider).toBeEnabled()
  fireEvent.change(slider, { target: { value: '1' } })
  await waitFor(() => expect(f.apply).toHaveBeenCalledExactlyOnceWith({ effort: 'high' }))
})

test('只有一个普通档位且缺少默认值时，仍可直接点击该档退出持续执行', async () => {
  const user = userEvent.setup()
  const f = fixture(undefined, { model: 'native', effort: 'persistent' }, [{ ...models[0], efforts: ['low'], default_effort: '', supports_persistent: true }])
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  expect(screen.queryByRole('slider')).toBeNull()
  expect(screen.getByRole('button', { name: 'Persistent', pressed: true })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'codingAgent.resetEffort' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'low' }))
  expect(f.apply).toHaveBeenCalledExactlyOnceWith({ effort: 'low' })
})

test('旧主机即使透传持续执行和未知档位也只允许提交原有档位', async () => {
  const user = userEvent.setup()
  fixture(undefined, undefined, [{ ...models[0], efforts: ['low', 'max', 'persistent', 'future'] }])
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  expect(screen.getByRole('slider')).toHaveAttribute('max', '1')
  expect(screen.queryByRole('button', { name: 'Persistent' })).not.toBeInTheDocument()
})

test('先展示思考强度，在同一弹层切换模型并隔离滚轮', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByRole('slider')).toHaveAttribute('aria-valuetext', 'max')
  expect(screen.queryByRole('button', { name: 'Second' })).not.toBeInTheDocument()
  await user.click(within(dialog).getByText('max', { selector: 'strong' }))
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(within(dialog).queryByRole('slider')).not.toBeInTheDocument()
  const list = within(dialog).getByRole('group')
  fireEvent.wheel(list, { deltaY: 100 })
  expect(f.wheel).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: 'codingAgent.backToEffort' }))
  await waitFor(() => expect(within(dialog).getByRole('slider')).toBeVisible())
  within(dialog).getByRole('button', { name: 'codingAgent.selectModel' }).focus()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(within(dialog).getByRole('group')).toBeVisible())
  expect(f.apply).not.toHaveBeenCalled()
})

test('模型选择提交原生默认强度并返回强度页，重选当前项不提交', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  await user.click(screen.getByRole('button', { name: 'Native' }))
  expect(f.apply).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  await user.click(screen.getByRole('button', { name: 'Second' }))
  await waitFor(() => expect(f.apply).toHaveBeenCalledExactlyOnceWith({ model: 'second', effort: 'medium' }))
  await waitFor(() => expect(screen.getByRole('slider')).toBeVisible())
  expect(screen.getByRole('slider')).toHaveFocus()
})

test('强度提交期间防止重复操作，失败后保留原生确认值和面板', async () => {
  let reject!: (reason: Error) => void
  const apply = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail })), user = userEvent.setup()
  fixture(apply)
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  const slider = screen.getByRole('slider')
  fireEvent.change(slider, { target: { value: '0' } })
  expect(apply).toHaveBeenCalledExactlyOnceWith({ effort: 'low' })
  expect(slider).toBeDisabled()
  expect(slider).toHaveValue('0')
  reject(new Error('native error'))
  await waitFor(() => expect(slider).toBeEnabled())
  expect(slider).toHaveValue('2')
  await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible())
})

test('快速设置不闪现加载，慢请求仅在模型入口延迟显示', async () => {
  let finish!: () => void
  const apply = vi.fn(() => new Promise<void>(resolve => { finish = resolve })), user = userEvent.setup()
  fixture(apply)
  const trigger = screen.getByRole('button', { name: 'codingAgent.model' })
  await user.click(trigger)
  const slider = screen.getByRole('slider')
  vi.useFakeTimers()
  try {
    fireEvent.change(slider, { target: { value: '0' } })
    expect(slider).toBeDisabled()
    act(() => vi.advanceTimersByTime(199))
    expect(trigger).not.toHaveClass('ant-btn-loading')
    act(() => vi.advanceTimersByTime(1))
    expect(trigger).toHaveClass('ant-btn-loading')
    await act(async () => finish())
    expect(trigger).not.toHaveClass('ant-btn-loading')
    fireEvent.change(slider, { target: { value: '1' } })
    await act(async () => finish())
    act(() => vi.advanceTimersByTime(200))
    expect(trigger).not.toHaveClass('ant-btn-loading')
    expect(apply).toHaveBeenCalledTimes(2)
  } finally { vi.useRealTimers() }
})

test('Escape 返回触发按钮，重新打开仍先展示强度', async () => {
  const user = userEvent.setup()
  fixture()
  const trigger = screen.getByRole('button', { name: 'codingAgent.model' })
  await user.click(trigger)
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  await user.click(screen.getByRole('button', { name: 'Second' }))
  await user.keyboard('{Escape}')
  await waitFor(() => expect(trigger).toHaveFocus())
  await user.click(trigger)
  await waitFor(() => {
    const slider = screen.getByRole('slider')
    expect(slider).toBeVisible()
    expect(slider).toHaveFocus()
  })
})

test('拖动强度只预览，释放提交一次，取消拖动不提交', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  const slider = screen.getByRole('slider')
  fireEvent.pointerDown(slider, { pointerId: 1 })
  fireEvent.change(slider, { target: { value: '0' } })
  expect(slider).toHaveAttribute('aria-valuetext', 'low')
  fireEvent.change(slider, { target: { value: '1' } })
  expect(f.apply).not.toHaveBeenCalled()
  fireEvent.pointerUp(slider, { pointerId: 1 })
  expect(f.apply).toHaveBeenCalledExactlyOnceWith({ effort: 'high' })
  await waitFor(() => expect(slider).toBeEnabled())
  fireEvent.pointerDown(slider, { pointerId: 2 })
  fireEvent.change(slider, { target: { value: '0' } })
  fireEvent.pointerCancel(slider, { pointerId: 2 })
  expect(slider).toHaveValue('2')
  expect(f.apply).toHaveBeenCalledTimes(1)
})

test('目录外原生模型不猜测强度能力，仍可进入模型列表', async () => {
  const user = userEvent.setup(), f = fixture(undefined, { model: 'unknown', effort: 'custom' }, [])
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  expect(screen.queryByRole('slider')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'codingAgent.resetEffort' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'codingAgent.backToEffort' })).toBeVisible())
  expect(f.apply).not.toHaveBeenCalled()
})

test('键盘在模型列表移动，Enter 选择原生模型', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  expect(screen.getByRole('button', { name: 'Native' })).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('button', { name: 'Second' })).toHaveFocus()
  expect(f.apply).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(f.apply).toHaveBeenCalledExactlyOnceWith({ model: 'second', effort: 'medium' }))
})

test('弹层打开期间移动焦点，入场结束后仍停在用户选择的模型', async () => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
  try {
    const f = fixture()
    fireEvent.click(screen.getByRole('button', { name: 'codingAgent.model' }))
    fireEvent.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
    const current = screen.getByRole('button', { name: 'Native' })
    const next = screen.getByRole('button', { name: 'Second' })
    expect(current).toHaveFocus()
    fireEvent.keyDown(current, { key: 'ArrowDown' })
    expect(next).toHaveFocus()
    await act(async () => { await vi.runAllTimersAsync() })
    expect(next).toHaveFocus()
    expect(f.apply).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})

test('切换模型期间焦点移出弹层，保存成功后保留外部焦点', async () => {
  let finish!: () => void
  const user = userEvent.setup()
  fixture(vi.fn(() => new Promise<void>(resolve => { finish = resolve })))
  render(<input aria-label="message" />)
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  await user.click(screen.getByRole('button', { name: 'Second' }))
  const message = screen.getByRole('textbox')
  message.focus()
  await act(async () => finish())
  await waitFor(() => expect(screen.getByRole('slider')).toBeVisible())
  expect(message).toHaveFocus()
})

test('关闭后重新进入模型列表，前一次保存完成不跳转页面', async () => {
  let finish!: () => void
  const apply = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
  fixture(apply)
  const trigger = screen.getByRole('button', { name: 'codingAgent.model' })
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  fireEvent.click(screen.getByRole('button', { name: 'Second' }))
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(trigger)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  expect(screen.getByRole('button', { name: 'Second' })).toBeDisabled()
  await act(async () => finish())
  expect(screen.getByRole('button', { name: 'Second' })).toBeEnabled()
  expect(apply).toHaveBeenCalledTimes(1)
})

test('键盘切换只调整模型列表的内部滚动', async () => {
  const user = userEvent.setup()
  fixture()
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  const list = screen.getByRole('group'), second = screen.getByRole('button', { name: 'Second' })
  Object.defineProperty(list, 'clientHeight', { value: 40 })
  Object.defineProperties(second, { offsetTop: { value: 100 }, offsetHeight: { value: 34 } })
  await user.keyboard('{End}')
  expect(second).toHaveFocus()
  expect(list.scrollTop).toBe(97)
  expect(document.documentElement.scrollTop).toBe(0)
})
