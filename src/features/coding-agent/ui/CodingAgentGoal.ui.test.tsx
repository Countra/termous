import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { TermousApiError } from '#shared/api'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentEvent, CodingAgentGoalState, CodingAgentCommand, CodingAgentSession } from '#common/coding-agent'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))

const activeGoal: CodingAgentGoalState = { available: true, value: { objective: 'Finish fixture', status: 'active', token_budget: 1000, tokens_used: 12, time_used_seconds: 3, created_at: 1, updated_at: 2 } }
function fixture(initial?: CodingAgentGoalState, available = true, mode: 'default' | 'plan' = 'default') {
  const scope = { source_id: 'source', generation: 'one' }
  let goal = initial, sequence = 1, event: (value: CodingAgentEvent) => void = () => undefined
  const sessions: CodingAgentSession[] = ['Alpha', 'Beta'].map((title) => ({ id: title, title, preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 1, execution_settings: { model: 'native', mode } }))
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { ...scope, state: 'connected', capabilities: { goal: { implemented: true, available }, plan: { implemented: true, available: true } } }, sequence, sessions, interactions: [], closing: false }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    subscribe: vi.fn((next) => { event = next; return () => undefined }),
    sessions: vi.fn().mockResolvedValue({ items: sessions }),
    session: vi.fn(async (_scope, id) => ({ ...sessions.find((s) => s.id === id), ...(id === 'Alpha' ? { goal } : {}) })),
    history: vi.fn().mockResolvedValue({ items: [], mode: 'items', truncated: false }), models: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([]), queue: vi.fn().mockResolvedValue({ items: [] }),
    upload: vi.fn(),
    command: vi.fn(async (action: string, _id: string, body: CodingAgentCommand) => {
      if (action === 'settings') {
        const session = sessions.find((s) => s.id === _id)!
        session.execution_settings = { ...session.execution_settings, ...body.options }
        event({ ...scope, sequence: ++sequence, type: 'settings', session_id: _id, execution_settings: session.execution_settings })
        return { operation: { state: 'completed' } }
      }
      if (!['goal-set', 'goal-clear'].includes(action)) return { operation: { state: 'completed' } }
      goal = action === 'goal-clear' ? { available: true, value: null } : { available: true, value: { ...activeGoal.value!, ...goal?.value, ...body.goal } }
      return { operation: { state: 'completed' }, goal }
    }),
  }
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={{ source_id: 'source', session_id: 'Alpha' }} /></App></ConfigProvider>)
  return {
    api, view,
    update: (value: CodingAgentGoalState) => { goal = value; event({ ...scope, sequence: ++sequence, type: 'goal', session_id: 'Alpha', goal }) },
    turn: (status: string, turnId: string) => {
      sessions[0] = { ...sessions[0], status, turn_id: turnId }
      event({ ...scope, sequence: ++sequence, type: 'turn', session_id: 'Alpha', turn_id: turnId, status })
    },
  }
}

test('选择 Goal 切换输入提示和底部标识，发送目标才调用原生接口', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, '/go')
  fireEvent.keyDown(input, { key: 'Tab' })
  expect(await screen.findByPlaceholderText('codingAgent.goalPlaceholder')).toBe(input)
  expect(screen.getByRole('button', { name: 'codingAgent.goalClear' })).toHaveTextContent('Goal')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(input).toHaveValue('')
  expect(f.api.command).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBeDisabled()
  await user.type(input, 'Finish fixture')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledExactlyOnceWith('goal-set', 'Alpha', expect.objectContaining({ goal: { objective: 'Finish fixture', status: 'active' } })))
  expect(await screen.findByRole('region', { name: 'Goal' })).toHaveTextContent('codingAgent.goalPursuing')
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('')
  expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Goal' })).not.toBeInTheDocument())
})

test('Goal 输入意图跟随会话草稿，清除标识保留正文且不调用原生清除', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, '/goal')
  fireEvent.keyDown(input, { key: 'Enter' })
  await user.type(await screen.findByPlaceholderText('codingAgent.goalPlaceholder'), 'Draft objective')
  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('')
  await user.click(screen.getByRole('button', { name: /^Alpha/ }))
  expect(screen.getByPlaceholderText('codingAgent.goalPlaceholder')).toHaveValue('Draft objective')
  const clear = screen.getByRole('button', { name: 'codingAgent.goalClear' })
  clear.focus()
  await user.keyboard('{Enter}')
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('Draft objective')
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveFocus()
  expect(f.api.command).not.toHaveBeenCalled()
})

test('新目标失败保留输入模式和附件，成功只提交文字且不消费附件', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.type(await screen.findByPlaceholderText('codingAgent.placeholder'), '/goal')
  await user.click(screen.getByRole('option', { name: /\/goal/ }))
  const input = await screen.findByPlaceholderText('codingAgent.goalPlaceholder')
  f.api.upload.mockResolvedValueOnce({ id: 'image', name: 'fixture.png', source_id: 'source', mime: 'image/png', size: 1, state: 'retained' })
  await user.upload(f.view.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(['x'], 'fixture.png', { type: 'image/png' }))
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBeDisabled()
  expect(screen.getByText('codingAgent.goalTextOnlyHint')).toBeVisible()
  await user.type(input, 'New objective')
  f.api.command.mockRejectedValueOnce(new TermousApiError('fixture failure', 'CODING_AGENT_CONFLICT', 409))
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  expect(await screen.findByText('fixture failure')).toBeVisible()
  expect(screen.getByPlaceholderText('codingAgent.goalPlaceholder')).toHaveValue('New objective')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue(''))
  expect(screen.getByText('fixture.png')).toBeVisible()
  expect(f.api.command).toHaveBeenLastCalledWith('goal-set', 'Alpha', expect.objectContaining({ goal: { objective: 'New objective', status: 'active' } }))
  expect(f.api.command.mock.lastCall?.[2]).not.toHaveProperty('input')
})

test('Plan 与 Goal 输入切换等待原生设置成功，失败不伪装切换', async () => {
  const user = userEvent.setup(), f = fixture(undefined, true, 'plan')
  const input = await screen.findByPlaceholderText('codingAgent.planPlaceholder')
  f.api.command.mockRejectedValueOnce(new TermousApiError('fixture failure', 'CODING_AGENT_CONFLICT', 409))
  await user.type(input, '/goal')
  await user.click(screen.getByRole('option', { name: /\/goal/ }))
  expect(await screen.findByText('fixture failure')).toBeVisible()
  expect(screen.getByPlaceholderText('codingAgent.planPlaceholder')).toHaveValue('/goal')
  await user.click(screen.getByRole('option', { name: /\/goal/ }))
  expect(await screen.findByPlaceholderText('codingAgent.goalPlaceholder')).toHaveValue('')
  expect(f.api.command).toHaveBeenLastCalledWith('settings', 'Alpha', expect.objectContaining({ options: { mode: 'default', model: 'native' } }))
  await user.type(input, '/plan')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByPlaceholderText('codingAgent.planPlaceholder')).toHaveValue('')
  expect(screen.getByRole('button', { name: 'codingAgent.planExit' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'codingAgent.goalClear' })).not.toBeInTheDocument()
  expect(f.api.command).toHaveBeenLastCalledWith('settings', 'Alpha', expect.objectContaining({ options: { mode: 'plan', model: 'native' } }))
})

test('原生目标支持暂停、继续和清除，原生通知与回执共同驱动状态', async () => {
  const user = userEvent.setup(), f = fixture(activeGoal)
  let panel = await screen.findByRole('region', { name: 'Goal' })
  await user.click(within(panel).getByRole('button', { name: 'codingAgent.goalPause' }))
  await waitFor(() => expect(panel).toHaveTextContent('codingAgent.goalStatus_paused'))
  expect(f.api.command).toHaveBeenLastCalledWith('goal-set', 'Alpha', expect.objectContaining({ goal: { status: 'paused' } }))
  await user.click(within(panel).getByRole('button', { name: 'codingAgent.goalResume' }))
  await waitFor(() => expect(panel).toHaveTextContent('codingAgent.goalPursuing'))
  act(() => f.update({ ...activeGoal, value: { ...activeGoal.value!, status: 'complete' } }))
  panel = screen.getByRole('region', { name: 'Goal' })
  expect(panel).toHaveTextContent('codingAgent.goalStatus_complete')
  expect(within(panel).queryByRole('button', { name: 'codingAgent.goalResume' })).not.toBeInTheDocument()
  await user.click(within(panel).getByRole('button', { name: 'codingAgent.goalDelete' }))
  const confirm = await screen.findByRole('dialog', { name: 'codingAgent.goalDelete' })
  expect(f.api.command).toHaveBeenCalledTimes(2)
  await user.click(within(confirm).getByRole('button', { name: 'codingAgent.goalDelete' }))
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Goal' })).not.toBeInTheDocument())
  expect(f.api.command).toHaveBeenLastCalledWith('goal-clear', 'Alpha', expect.not.objectContaining({ input: expect.anything() }))
})

test('删除确认期间目标被原生替换时，不删除新目标', async () => {
  const user = userEvent.setup(), f = fixture(activeGoal)
  await user.click(await screen.findByRole('button', { name: 'codingAgent.goalDelete' }))
  const dialog = await screen.findByRole('dialog', { name: 'codingAgent.goalDelete' })
  act(() => f.update({ ...activeGoal, value: { ...activeGoal.value!, objective: 'Replacement objective', created_at: 5 } }))
  await waitFor(() => expect(within(dialog).getByText('codingAgent.goalDeleteStale')).toBeVisible())
  expect(within(dialog).getByRole('button', { name: 'codingAgent.goalDelete' })).toBeDisabled()
  await user.click(within(dialog).getByRole('button', { name: 'codingAgent.cancel' }))
  expect(f.api.command).not.toHaveBeenCalled()
  expect(screen.getByRole('region', { name: 'Goal' })).toHaveTextContent('Replacement objective')
})

test('/goal 带目标直接启用，不额外提交消息或轮次', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, '/goal Finish fixture')
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(f.api.command).not.toHaveBeenCalled()
  expect(input).toHaveValue('/goal Finish fixture')
  await user.keyboard('{Enter}')
  await waitFor(() => expect(f.api.command).toHaveBeenCalledExactlyOnceWith('goal-set', 'Alpha', expect.objectContaining({ goal: { objective: 'Finish fixture', status: 'active' } })))
  expect(await screen.findByRole('region', { name: 'Goal' })).toBeVisible()
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(input).toHaveValue('')
})

test('目标写入失败保留编辑，原生清除使旧编辑失效而不复活目标', async () => {
  const user = userEvent.setup(), f = fixture(activeGoal)
  const panel = await screen.findByRole('region', { name: 'Goal' })
  const details = within(panel).getByRole('button', { name: 'codingAgent.goalDetails' })
  expect(details).toHaveAttribute('aria-expanded', 'false')
  expect(within(panel).queryByRole('button', { name: 'codingAgent.goalEdit' })).not.toBeInTheDocument()
  details.focus()
  await user.keyboard('{Enter}')
  expect(details).toHaveAttribute('aria-expanded', 'true')
  expect(within(panel).getByText(/codingAgent.goalUsage/)).toBeVisible()
  expect(within(panel).getAllByText('Finish fixture')).toHaveLength(1)
  await user.click(within(panel).getByRole('button', { name: 'codingAgent.goalEdit' }))
  const dialog = await screen.findByRole('dialog', { name: 'codingAgent.goalEdit' })
  const input = within(dialog).getByRole('textbox', { name: 'codingAgent.goalObjective' })
  await waitFor(() => expect(within(dialog).getByText('14 / 4000')).toBeVisible())
  expect(within(dialog).getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
  await user.type(input, ' changed')
  f.api.command.mockRejectedValueOnce(new TermousApiError('fixture failure', 'CODING_AGENT_CONFLICT', 409))
  await user.click(within(dialog).getByRole('button', { name: 'codingAgent.save' }))
  const notice = await screen.findByRole('alert')
  expect(notice).toHaveTextContent('fixture failure')
  expect(dialog).not.toContainElement(notice)
  expect(input).toHaveValue('Finish fixture changed')
  act(() => f.update({ available: true, value: null }))
  await waitFor(() => expect(screen.queryByText('fixture failure')).not.toBeInTheDocument())
  expect(within(dialog).getByText('codingAgent.goalChanged')).toBeVisible()
  expect(within(dialog).getByRole('button', { name: 'codingAgent.save' })).toBeDisabled()
})

test('目标耗时只在活动轮次增长，原生更新校准估计，结束后显示结算值', async () => {
  const f = fixture(activeGoal)
  const details = within(await screen.findByRole('region', { name: 'Goal' })).getByRole('button', { name: 'codingAgent.goalDetails' })
  vi.useFakeTimers({ toFake: ['performance', 'setInterval', 'clearInterval'] })
  const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
  try {
    advance(4000)
    expect(within(details).getByText('3s')).toBeVisible()
    act(() => f.turn('inProgress', 'turn-1'))
    advance(4000)
    expect(within(details).getByText('7s')).toBeVisible()

    act(() => f.update({ ...activeGoal, value: { ...activeGoal.value!, tokens_used: 21, updated_at: 2 } }))
    advance(1000)
    expect(within(details).getByText('8s')).toBeVisible()

    const checkpoint = { ...activeGoal.value!, time_used_seconds: 9, updated_at: 3 }
    act(() => f.update({ ...activeGoal, value: checkpoint }))
    expect(within(details).getByText('9s')).toBeVisible()
    advance(3000)
    expect(within(details).getByText('12s')).toBeVisible()

    act(() => f.update({ ...activeGoal, value: { ...checkpoint, status: 'paused', time_used_seconds: 11 } }))
    advance(4000)
    expect(within(details).getByText('11s')).toBeVisible()

    act(() => f.update({ ...activeGoal, value: { ...checkpoint, time_used_seconds: 11 } }))
    advance(1000)
    expect(within(details).getByText('12s')).toBeVisible()
    await act(async () => f.turn('completed', 'turn-1'))
    advance(5000)
    expect(within(details).getByText('11s')).toBeVisible()
    act(() => f.turn('inProgress', 'turn-2'))
    advance(2000)
    expect(within(details).getByText('13s')).toBeVisible()
    act(() => f.update({ ...activeGoal, value: { ...checkpoint, status: 'complete', time_used_seconds: 13 } }))
    advance(4000)
    expect(within(details).getByText('13s')).toBeVisible()
  } finally {
    f.view.unmount()
    vi.useRealTimers()
  }
})

test('旧版本选择 Goal 时提示不可用，并仅展示当前支持的命令入口', async () => {
  const user = userEvent.setup(), f = fixture(undefined, false)
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, '/')
  const commands = screen.getByRole('listbox', { name: 'codingAgent.commands' })
  for (const command of ['settings', 'permissions', 'model', 'skills']) expect(within(commands).queryByText(`/${command}`)).not.toBeInTheDocument()
  for (const command of ['plan', 'goal', 'mcp', 'compact']) expect(within(commands).getByText(`/${command}`)).toBeVisible()
  await user.click(within(commands).getByRole('option', { name: /\/goal/ }))
  expect(await screen.findByText('codingAgent.goalUnavailable')).toBeVisible()
  expect(input).toHaveValue('/')
  expect(f.api.command).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'codingAgent.sessionActions' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'codingAgent.model' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'codingAgent.approvalMenu' })).toBeVisible()
})
