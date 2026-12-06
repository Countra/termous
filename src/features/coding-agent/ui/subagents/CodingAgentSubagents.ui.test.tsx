import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentHistoryPage, CodingAgentSubagent, CodingAgentSubagentPage } from '#common/coding-agent'
import { renderWithFeedback } from '../../../../test/renderWithFeedback'
import { SubagentEvents } from '../../model/subagentEvents'
import { CodingAgentSubagentActivity } from './CodingAgentSubagentActivity'
import { CodingAgentSubagentDetail } from './CodingAgentSubagentDetail'
import { CodingAgentSessionFeatures } from '../session-sidebar/CodingAgentSessionFeatures'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string; names?: string; count?: number }) => {
      if (options?.names) return `${key} ${options.names}`
      if (key.startsWith('codingAgent.sessionSummary.') && options?.count !== undefined) return `${key} ${options.count}`
      return key.startsWith('codingAgent.subagent.state.') ? key : options?.defaultValue ?? key
    },
    i18n: { language: 'en-US' },
  }),
}))

const scope = { source_id: 'local', generation: 'first' }
const worker: CodingAgentSubagent = { id: 'worker', parent_id: 'root', state: 'running', name: 'Review worker' }

test('上翻到子代理首条消息仍保留最终回复、已展开的过程和工具，下翻及重新打开复用缓存', async () => {
  const commands = (page: string) => Array.from({ length: 8 }, (_, index) => ({
    id: `${page}-${index}`, turn_id: 'turn', kind: 'commandExecution', title: `命令 ${page}-${index}`, text: 'x'.repeat(100_000),
  }))
  const historyPage = (label: string, next_cursor?: string): CodingAgentHistoryPage => ({
    mode: 'items', truncated: false, next_cursor,
    turns: [{ id: 'turn', status: 'completed' }],
    items: [...(label === '1' ? [{ id: 'task', turn_id: 'turn', kind: 'userMessage', text: '最初的任务' }] : []),
      ...commands(label), ...(label === 'latest' ? [{ id: 'answer', turn_id: 'turn', kind: 'agentMessage', phase: 'final_answer', text: '最新回复' }] : [])],
  })
  const history = vi.fn((_scope, _id, cursor?: string) => Promise.resolve(
    cursor ? historyPage(cursor, Number(cursor) > 1 ? String(Number(cursor) - 1) : undefined) : historyPage('latest', '5'),
  ))
  const api = { history, image: vi.fn() }
  const events = new SubagentEvents()
  const detail = () => <CodingAgentSubagentDetail api={api} scope={scope} root="root" agent={{ ...worker, state: 'completed' }} events={events} refresh={0} />
  const mounted = render(detail())
  expect(await screen.findByText('最新回复')).toBeVisible()
  const root = screen.getByRole('region', { name: 'codingAgent.history' })
  const work = screen.getByRole('button', { name: 'codingAgent.workDetails' })
  fireEvent.click(work)
  const process = screen.getByRole('button', { name: 'codingAgent.activity.command' })
  fireEvent.click(process)
  const step = screen.getByRole('button', { name: '命令 latest-3' })
  fireEvent.click(step)
  let scrollHeight = 800
  Object.defineProperties(root, { scrollHeight: { get: () => scrollHeight }, clientHeight: { value: 400 } })
  root.scrollTop = 350; fireEvent.scroll(root)
  root.scrollTop = 100
  await act(async () => { fireEvent.scroll(root) })
  expect(history.mock.calls.map(call => call[2])).toEqual([undefined, '5'])

  root.scrollTop = 0
  scrollHeight = 350
  for (let i = 0; i < 4; i++) await act(async () => { root.scrollTop = 0; fireEvent.wheel(root, { deltaY: -60 }) })
  expect(history.mock.calls.map(call => call[2])).toEqual([undefined, '5', '4', '3', '2', '1'])
  expect(screen.getByText('最初的任务')).toBeVisible()
  expect(screen.getByText('最新回复')).toBeVisible()
  expect(work).toHaveAttribute('aria-expanded', 'true')
  expect(process).toBeVisible()
  expect(process).toHaveAttribute('aria-expanded', 'true')
  expect(step).toBeVisible()
  expect(step).toHaveAttribute('aria-expanded', 'true')
  expect(screen.queryByRole('button', { name: 'codingAgent.loadNewerHistory' })).toBeNull()

  await act(async () => { fireEvent.wheel(root, { deltaY: 60 }) })
  expect(history).toHaveBeenCalledTimes(6)
  expect(screen.getByText('最新回复')).toBeVisible()
  mounted.unmount()
  render(detail())
  expect(screen.getByText('最新回复')).toBeVisible()
  expect(history).toHaveBeenCalledTimes(6)
})

test('旧页失败保留正文并原位重试，载入期间的实时正文及刷新后的首条任务均可见', async () => {
  const events = new SubagentEvents()
  const reply = { id: 'reply', turn_id: 't', kind: 'agentMessage', phase: 'final_answer', text: '回复' }
  const head = { mode: 'items', truncated: false, items: [reply], next_cursor: 'before-reply' }
  let finish!: (page: CodingAgentHistoryPage) => void
  const history = vi.fn().mockResolvedValueOnce(head).mockRejectedValueOnce(new Error('offline'))
    .mockImplementationOnce(() => new Promise<CodingAgentHistoryPage>(resolve => { finish = resolve }))
    .mockResolvedValueOnce({ ...head, items: [{ ...reply, text: '完整回复' }] })
  render(<CodingAgentSubagentDetail api={{ history, image: vi.fn() }} scope={scope} root="root" agent={worker} events={events} refresh={0} />)
  const root = screen.getByRole('region', { name: 'codingAgent.history' })
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.loadOlderHistory' }))
  const retry = await screen.findByRole('button', { name: 'codingAgent.retryOlderHistory' })
  fireEvent.wheel(root, { deltaY: -80 })
  expect(history).toHaveBeenCalledTimes(2)
  expect(screen.getByText('回复')).toBeVisible()
  fireEvent.click(retry)
  expect(screen.getByRole('button', { name: 'codingAgent.loadingOlderHistory' })).toBeDisabled()
  act(() => events.receive({ ...scope, type: 'delta', sequence: 2, session_id: worker.id, child: true, turn_id: 't', item_id: 'reply', delta: '中' }))
  await act(async () => finish({ mode: 'items', truncated: false, items: [{ id: 'task', turn_id: 't', kind: 'userMessage', text: '首条任务' }] }))
  expect(screen.getByText('回复中')).toBeVisible()
  act(() => events.receive({ ...scope, type: 'invalidate', sequence: 3, session_id: worker.id, child: true }))
  expect(await screen.findByText('完整回复')).toBeVisible()
  expect(screen.getByText('首条任务')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'codingAgent.loadOlderHistory' })).toBeNull()
  expect(history.mock.calls.map(call => call[2])).toEqual([undefined, 'before-reply', 'before-reply', undefined])
})

test('父会话撤权后清除子代理缓存，迟到的首次读取无法恢复正文', async () => {
  const events = new SubagentEvents()
  let resolve!: (value: CodingAgentHistoryPage) => void
  const history = vi.fn(() => new Promise<CodingAgentHistoryPage>(done => { resolve = done }))
  const detail = () => <CodingAgentSubagentDetail api={{ history, image: vi.fn() }} scope={scope} root="root" agent={worker} events={events} refresh={0} />
  const panel = render(detail())
  expect(history).toHaveBeenCalledTimes(1)
  act(() => events.revoke({ ...scope, type: 'access-revoked', session_id: 'root', sequence: 9 }))
  await act(async () => resolve({ mode: 'items', truncated: false, items: [{ id: 'late', turn_id: 't', kind: 'agentMessage', phase: 'final_answer', text: '迟到的正文' }] }))
  expect(screen.queryByText('迟到的正文')).toBeNull()
  panel.unmount()
  render(detail())
  expect(history).toHaveBeenCalledTimes(2)
})

test('子代理读取时保留轮次完成事件，实时预览与原生页重叠时维持消息顺序', async () => {
  const events = new SubagentEvents()
  const reply = { id: 'reply', turn_id: 't', kind: 'agentMessage', text: '任务结论' }
  const task = { id: 'task', turn_id: 't', kind: 'userMessage', text: '原始任务' }
  let resolve!: (page: CodingAgentHistoryPage) => void
  const api = { history: vi.fn().mockImplementationOnce(() => new Promise<CodingAgentHistoryPage>(done => { resolve = done }))
    .mockResolvedValueOnce({ mode: 'items', truncated: false, items: [task, { ...task, id: 'extra', text: '追加任务' }] }), image: vi.fn() }
  render(<CodingAgentSubagentDetail api={api} scope={scope} root="root" agent={worker} events={events} refresh={0} />)
  act(() => events.receive({ ...scope, child: true, session_id: worker.id, type: 'turn', sequence: 3, turn_id: 't', status: 'completed' }))
  await act(async () => resolve({ mode: 'items', truncated: false, next_cursor: 'earlier', sequence: 4, turns: [{ id: 't', status: 'inProgress' }],
    items: [reply], live_items: [task, reply] }))
  const answer = screen.getByText('任务结论').closest('article')!
  expect(within(answer).getByRole('button', { name: 'codingAgent.copy' })).toBeVisible()
  expect(screen.getByText('原始任务').compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.loadOlderHistory' }))
  expect(await screen.findByText('追加任务')).toBeVisible()
  expect(screen.getAllByText('原始任务')).toHaveLength(1)
})

test('权威历史移除计划后，已打开的计划页及摘要同时清除', async () => {
  const events = new SubagentEvents(), api = { history: vi.fn(), image: vi.fn() }
  const plan = { kind: 'plan', id: 'p', turn_id: 't', text: '# 旧方案' }
  const detail = (value?: typeof plan) => <ConfigProvider theme={{ token: { motion: false } }}><App>
    <CodingAgentSessionFeatures api={api} scope={scope} root="root" events={events} subagents={false} plan={value}>主会话</CodingAgentSessionFeatures>
  </App></ConfigProvider>
  const view = render(detail(plan))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.sessionSummary.title' }))
  fireEvent.click(await screen.findByRole('button', { name: '旧方案' }))
  expect(screen.getByRole('tab')).toBeVisible()
  view.rerender(detail())
  expect(screen.queryByRole('tab')).toBeNull()
  expect(screen.queryByRole('heading', { name: '旧方案' })).toBeNull()
  view.rerender(detail({ ...plan, id: 'new', text: '# 新方案' }))
  expect(screen.queryByRole('tab')).toBeNull()
})

test('缺少起始消息时只补读一次，补读失败保留正文并允许主动重试', async () => {
  const events = new SubagentEvents()
  const task = { kind: 'userMessage', id: 'task', turn_id: 't', text: '异步任务' }
  const reply = { kind: 'agentMessage', phase: 'final_answer', id: 'reply', turn_id: 't', text: '已找回' }
  const head = { mode: 'items', truncated: false, items: [task] }
  const api = { history: vi.fn().mockResolvedValueOnce(head).mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ ...head, items: [task, reply] }), image: vi.fn() }
  renderWithFeedback(<CodingAgentSubagentDetail api={api} scope={scope} root="root" agent={worker} events={events} refresh={0} />)
  expect(await screen.findByText(task.text)).toBeVisible()
  const delta = (sequence: number) => events.receive({ ...scope, type: 'delta', sequence, session_id: worker.id,
    child: true, turn_id: 't', item_id: 'reply', delta: '。' })
  await act(async () => { delta(1); delta(2) })
  expect(api.history).toHaveBeenCalledTimes(2)
  expect(screen.getByText(task.text)).toBeVisible()
  await act(async () => delta(3))
  expect(api.history).toHaveBeenCalledTimes(2)
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.diagnostic.retryRead' }))
  expect(await screen.findByText(reply.text)).toBeVisible()
  await act(async () => delta(4))
  expect(screen.getByText('已找回。')).toBeVisible()
  expect(api.history).toHaveBeenCalledTimes(3)
})

test.each([false, true])('会话摘要固定保留两个分区，空项仅显示状态（有 Plan：%s）', async hasPlan => {
  const user = userEvent.setup()
  const api = { history: vi.fn(), image: vi.fn() }
  const plan = hasPlan ? { kind: 'plan', id: 'plan', turn_id: 'turn', text: '# 检查接口' } : undefined
  render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <CodingAgentSessionFeatures api={api} scope={scope} root="root" events={new SubagentEvents()} subagents={false} plan={plan}>
      <div>主会话</div>
    </CodingAgentSessionFeatures>
  </App></ConfigProvider>)
  const trigger = screen.getByRole('button', { name: 'codingAgent.sessionSummary.title' })
  await user.click(trigger)
  const popup = await screen.findByRole('dialog', { name: 'codingAgent.sessionSummary.title' })
  await waitFor(() => expect(popup).toBeVisible())
  const sections = within(popup)
  const planRegion = within(sections.getByRole('region', { name: 'codingAgent.sessionSummary.plan' }))
  const subagents = within(sections.getByRole('region', { name: 'codingAgent.subagent.title' }))
  expect(subagents.getByText('codingAgent.sessionSummary.emptySubagents')).toBeVisible()
  expect(subagents.queryByRole('button')).toBeNull()
  if (hasPlan) await waitFor(() => expect(planRegion.getByRole('button', { name: '检查接口' })).toHaveFocus())
  else {
    expect(planRegion.getByText('codingAgent.sessionSummary.emptyPlan')).toBeVisible()
    expect(planRegion.queryByRole('button')).toBeNull()
    await waitFor(() => expect(popup).toHaveFocus())
  }
  expect(screen.queryByRole('complementary')).toBeNull()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(trigger).toHaveFocus()
})

test('会话摘要显示计划和子代理状态，并将它们打开到同一个侧栏', async () => {
  const user = userEvent.setup()
  const events = new SubagentEvents()
  const api = {
    subagents: vi.fn().mockResolvedValue({ items: [worker], coverage: 'scoped', sequence: 1 }),
    history: vi.fn(),
    image: vi.fn(),
  }
  render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <CodingAgentSessionFeatures api={api} scope={scope} root="root" events={events} subagents
      header={<h2>主会话</h2>}
      plan={{ kind: 'plan', id: 'plan', turn_id: 'parent-turn', text: '# 接口验证\n\n- 检查兼容性' }}>
      <textarea aria-label="主会话草稿" defaultValue="保留草稿" />
    </CodingAgentSessionFeatures>
  </App></ConfigProvider>)
  const trigger = screen.getByRole('button', { name: 'codingAgent.sessionSummary.title' })
  expect(trigger.nextElementSibling).toBe(screen.getByRole('button', { name: 'codingAgent.sessionSidebar.show' }))
  await user.click(trigger)
  const dialog = await screen.findByRole('dialog', { name: 'codingAgent.sessionSummary.title' })
  const popup = within(dialog)
  await waitFor(() => expect(popup.getByText('codingAgent.sessionSummary.working 1')).toBeVisible())
  await user.click(popup.getByRole('button', { name: '接口验证' }))
  const panel = within(screen.getByRole('complementary'))
  expect(panel.getByRole('tab', { name: 'codingAgent.sessionSummary.plan' })).toHaveAttribute('aria-selected', 'true')
  expect(panel.getByRole('heading', { name: '接口验证' })).toBeVisible()
  expect(panel.getByText('检查兼容性')).toBeVisible()
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  await user.click(trigger)
  act(() => events.receive({
    type: 'turn', child: true, session_id: worker.id, sequence: 2, ...scope,
    subagent_updates: [{ ...worker, state: 'completed' }],
  }))
  const ended = await screen.findByRole('button', { name: 'codingAgent.sessionSummary.ended 1' })
  await waitFor(() => expect(ended).toBeVisible())
  await user.click(ended)
  expect(panel.getByRole('tab', { name: 'codingAgent.subagent.title' })).toHaveAttribute('aria-selected', 'true')
  expect(panel.getByRole('region', { name: 'codingAgent.subagent.group.ended' })).toHaveTextContent(worker.name!)
  expect(panel.getByRole('tab', { name: 'codingAgent.sessionSummary.plan' })).toHaveAttribute('aria-selected', 'false')
  expect(screen.getByRole('textbox', { name: '主会话草稿' })).toHaveValue('保留草稿')
})

test('从过程打开子代理正文并实时更新状态，保留主会话输入和焦点', async () => {
  const user = userEvent.setup()
  const events = new SubagentEvents()
  const api = {
    subagents: vi.fn().mockResolvedValue({ items: [worker], coverage: 'scoped', sequence: 1 }),
    history: vi.fn().mockResolvedValue({
      mode: 'items', sequence: 1, items: [{ id: 'response', turn_id: 'turn', kind: 'agentMessage', phase: 'final_answer', text: '子代理正文' }],
    }),
    image: vi.fn(),
  }

  render(<ConfigProvider theme={{ token: { motion: false } }}><App>
    <CodingAgentSessionFeatures api={api} scope={scope} root="root" events={events} subagents>
      <CodingAgentSubagentActivity items={[{ id: 'spawn', turn_id: 'parent-turn', kind: 'subagentActivity', text: '',
        subagent_activity: [{ id: worker.id, state: 'running' }] }]} />
      <textarea aria-label="主会话草稿" />
    </CodingAgentSessionFeatures>
  </App></ConfigProvider>)
  const draft = screen.getByRole('textbox', { name: '主会话草稿' })
  await user.type(draft, 'keep draft')
  const node = await screen.findByRole('button', { name: 'codingAgent.subagent.activity.running Review worker' })
  expect(screen.queryByRole('tab')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'codingAgent.sessionSidebar.show' }))
  const emptySidebar = within(screen.getByRole('complementary', { name: 'codingAgent.sessionSidebar.title' }))
  expect(emptySidebar.getByText('codingAgent.sessionSidebar.empty')).toBeVisible()
  expect(emptySidebar.queryByRole('tab')).toBeNull()
  expect(emptySidebar.queryByRole('button')).toBeNull()
  expect(api.history).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.sessionSidebar.hide' }))
  await user.click(node)

  const panel = within(screen.getByRole('complementary', { name: 'codingAgent.sessionSidebar.title' }))
  expect(panel.getByRole('tab', { name: 'codingAgent.subagent.title' })).toHaveAttribute('aria-selected', 'true')
  expect(await panel.findByText('子代理正文')).toBeVisible()
  expect(panel.queryByRole('textbox')).toBeNull()
  expect(api.history).toHaveBeenCalledWith({ ...scope, engine_id: 'codex' }, worker.id, undefined, expect.any(AbortSignal))

  act(() => events.receive({
    type: 'turn', child: true, session_id: worker.id, sequence: 2, ...scope,
    subagent_updates: [{ ...worker, state: 'completed' }],
  }))
  expect(panel.getByText('codingAgent.subagent.state.completed')).toBeVisible()
  await user.click(panel.getByRole('button', { name: 'codingAgent.subagent.back' }))
  const row = panel.getByRole('button', { name: /Review worker/ })
  expect(within(panel.getByRole('region', { name: 'codingAgent.subagent.group.ended' })).getByRole('button')).toBe(row)
  expect(row).toHaveFocus()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(node).toHaveFocus())
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(screen.getByRole('textbox')).toBe(draft)
  expect(draft).toHaveValue('keep draft')
})

test('延迟的列表响应不会覆盖实时终态或污染切换后的会话', async () => {
  const user = userEvent.setup()
  const events = new SubagentEvents()
  let resolveOlder!: (page: CodingAgentSubagentPage) => void
  let resolvePrevious!: (page: CodingAgentSubagentPage) => void
  const api = {
    subagents: vi.fn()
      .mockImplementationOnce(() => new Promise(resolve => { resolveOlder = resolve }))
      .mockImplementationOnce(() => new Promise(resolve => { resolvePrevious = resolve }))
      .mockResolvedValue({ items: [], coverage: 'scoped', sequence: 3 }),
    history: vi.fn(),
    image: vi.fn(),
  }
  const view = (root: string) => <ConfigProvider theme={{ token: { motion: false } }}><App>
    <CodingAgentSessionFeatures api={api} scope={scope} root={root} events={events} subagents>
      {root === 'root' && <CodingAgentSubagentActivity items={[{ id: 'spawn', turn_id: 'parent-turn', kind: 'subagentActivity', text: '',
        subagent_activity: [{ id: worker.id, state: 'running' }, { id: 'another', state: 'running' }] }]} />}
    </CodingAgentSessionFeatures>
  </App></ConfigProvider>
  const fixture = render(view('root'))
  act(() => events.receive({
    type: 'turn', child: true, session_id: worker.id, sequence: 2, ...scope,
    subagent_updates: [{ ...worker, state: 'completed' }],
  }))
  await act(async () => resolveOlder({ items: [worker, { ...worker, id: 'leaf', parent_id: 'unloaded-parent', name: '跨页子代理' }], coverage: 'scoped', sequence: 1 }))
  await user.click(screen.getByRole('button', { name: /codingAgent.subagent.activity.running Review worker/ }))
  expect(screen.getByRole('region', { name: 'codingAgent.subagent.group.ended' })).toHaveTextContent('Review worker')
  expect(screen.getByRole('region', { name: 'codingAgent.subagent.group.active' })).toHaveTextContent('跨页子代理')
  act(() => events.resync(scope, scope, 2))
  fixture.rerender(view('second-root'))
  await act(async () => resolvePrevious({ items: [worker], coverage: 'scoped', sequence: 2 }))
  expect(screen.queryByRole('complementary')).toBeNull()
  expect(screen.getByRole('button', { name: 'codingAgent.sessionSidebar.show' })).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByText('Review worker')).toBeNull()
})
