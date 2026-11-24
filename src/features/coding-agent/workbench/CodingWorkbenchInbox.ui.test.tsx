import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { InboxCard, InboxGateway, InboxOperation, InboxSnapshot, InboxTaskDraft } from '#common/coding-workbench'
import { CodingWorkbenchInbox } from './CodingWorkbenchInbox'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))
const project = { host: 'host', grant_id: 'grant', project_id: 'project', name: 'Demo', directory: '/demo', engine_id: 'codex', source_id: 'source', generation: 'engine', execute: true, approve: true }
const plan: InboxCard = {
  host: 'host', grant: 'grant', engine: 'codex', source: 'source', generation: 'engine', session: 's', turn: 't', item: 'i',
  kind: 'plan', title: 'Proposed change', text: 'Review this plan', status: 'pending', digest: 'd'.repeat(64), ticket: 'ticket', expires_at: Math.floor(Date.now() / 1000) + 120, decisions: ['implement', 'refine']
}
function renderInbox(snapshot: InboxSnapshot) {
  const submit = vi.fn<InboxGateway['submit']>().mockResolvedValue({ operation_id: 'id', host: 'host', kind: 'decision', state: 'waiting' })
  const api = { inbox: vi.fn(), submit }
  const props = { generation: 'account', gateway: api, refresh: vi.fn(), drafts: new Map<string, InboxTaskDraft>() }
  const view = render(<CodingWorkbenchInbox {...props} snapshot={snapshot} />)
  return { submit, update: (next?: InboxSnapshot) => view.rerender(<CodingWorkbenchInbox {...props} snapshot={next} />) }
}
test('方案只有用户确认才会实施，重复刷新不会重放，授权撤销后正文和操作一并移除', async () => {
  const data = { projects: [project], cards: [plan], operations: [] }
  const inbox = renderInbox(data)
  expect(inbox.submit).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Yes, implement this plan' }))
  await waitFor(() => expect(inbox.submit).toHaveBeenCalledTimes(1))
  expect(inbox.submit.mock.calls[0].slice(0, 2)).toEqual(['account', 'host'])
  expect(inbox.submit.mock.calls[0][4]).toMatchObject({ action: 'implement', generation: 'engine', ticket: 'ticket', digest: plan.digest })
  inbox.update({ ...data, operations: [] })
  expect(inbox.submit).toHaveBeenCalledTimes(1)
  inbox.update({ projects: [], cards: [plan], operations: [] })
  expect(screen.queryByText('Review this plan')).toBeNull()
})

test('确认方案期间切换页签仍跟踪原投递，主机拒绝后才可重新确认', async () => {
  let finish!: (operation: InboxOperation) => void
  const data = { projects: [project], cards: [plan], operations: [] }
  const inbox = renderInbox(data)
  inbox.submit.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Yes, implement this plan' }))
  const operationId = inbox.submit.mock.calls[0][2]

  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.workbench.deliveries' }))
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.workbench.pendingWithCount' }))
  expect(screen.getByRole('button', { name: 'Yes, implement this plan' })).toBeDisabled()
  await act(async () => finish({ operation_id: operationId, host: project.host, kind: 'decision', state: 'waiting' }))
  expect(screen.queryByRole('button', { name: 'Yes, implement this plan' })).toBeNull()
  expect(screen.getByText('codingAgent.workbench.awaitingConfirmation')).toBeVisible()

  inbox.update({ ...data, operations: [{ operation_id: operationId, host: project.host, kind: 'decision', state: 'failed' }] })
  fireEvent.click(screen.getByRole('button', { name: 'Yes, implement this plan' }))
  await waitFor(() => expect(inbox.submit).toHaveBeenCalledTimes(2))
  expect(inbox.submit.mock.calls[1][2]).not.toBe(operationId)
})
test('过期待办仅请求新票据，用户必须重新确认', async () => {
  const inbox = renderInbox({ projects: [project], cards: [{ ...plan, expires_at: 1 }], operations: [] })
  expect(screen.queryByRole('button', { name: 'Yes, implement this plan' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.refreshDecision' }))
  await waitFor(() => expect(inbox.submit).toHaveBeenCalledTimes(1))
  expect(inbox.submit.mock.calls[0][4]).toMatchObject({ action: 'refresh', ticket: undefined })
  inbox.update({projects:[project],cards:[{...plan,ticket:'fresh-ticket'}],operations:[]})
  expect(inbox.submit).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button',{name:'Yes, implement this plan'}))
  await waitFor(()=>expect(inbox.submit).toHaveBeenCalledTimes(2))
  expect(inbox.submit.mock.calls[1][4]).toMatchObject({action:'implement',ticket:'fresh-ticket'})
})

test('多问题确认保留选项原值和自定义答复，整组答完后提交一次', async () => {
  const questions: InboxCard = {
    ...plan, kind: 'questions', text: '', decisions: ['submit'], questions: [
      { id: 'first', title: 'Select a target', required: true, options: [{ label: 'Stable channel', value: 'stable' }] },
      { id: 'second', title: 'Describe it', required: true },
    ]
  }
  const inbox = renderInbox({ projects: [project], cards: [questions], operations: [] })
  fireEvent.click(screen.getByRole('button', { name: 'Stable channel' }))
  expect(inbox.submit).not.toHaveBeenCalled()
  const input = screen.getByRole('textbox', { name: 'codingAgent.customAnswer' })
  fireEvent.change(input, { target: { value: 'typed answer' } })
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
  await waitFor(() => expect(inbox.submit).toHaveBeenCalledTimes(1))
  expect(inbox.submit.mock.calls[0][4]).toMatchObject({ action: 'submit', answers: { first: ['stable'], second: ['typed answer'] } })
})

test.each([false, undefined])('主机 Plan 能力降为 %s 时清理旧草稿模式并按普通任务发送',async supports_plan=>{
  const data={projects:[{...project,supports_plan:true}],cards:[],operations:[]}
  const inbox=renderInbox(data)
  fireEvent.click(screen.getByRole('button',{name:'codingAgent.workbench.newTask'}))
  fireEvent.click(screen.getByText('Plan'))
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'Keep draft'}})
  inbox.update({...data,projects:[{...project,supports_plan}]})
  expect(screen.queryByText('Plan')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'codingAgent.send'}))
  await waitFor(()=>expect(inbox.submit).toHaveBeenCalledTimes(1))
  expect(inbox.submit.mock.calls[0][4]).toMatchObject({action:'start',text:'Keep draft'})
})

test('暂时断线后恢复尚未发送的任务，不自动投递', async () => {
  const snapshot = { projects: [project], cards: [], operations: [] }
  const inbox = renderInbox(snapshot)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.newTask' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Offline draft' } })
  inbox.update()
  expect(screen.queryByDisplayValue('Offline draft')).toBeNull()
  inbox.update(snapshot)
  expect(screen.getByDisplayValue('Offline draft')).toBeVisible()
  expect(inbox.submit).not.toHaveBeenCalled()
})

test.each(['accepted', 'failed'])('旧任务返回 %s 后保留重新打开后写下的草稿', async result => {
  let finish!: (operation: InboxOperation) => void
  let fail!: (error: Error) => void
  const inbox = renderInbox({ projects: [project], cards: [], operations: [] })
  inbox.submit.mockImplementationOnce(() => new Promise((resolve, reject) => { finish = resolve; fail = reject }))
  const toggle = screen.getByRole('button', { name: 'codingAgent.workbench.newTask' })
  fireEvent.click(toggle)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'First task' } })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(inbox.submit).toHaveBeenCalledTimes(1))

  fireEvent.click(toggle)
  fireEvent.click(toggle)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Next task draft' } })
  await act(async () => {
    if (result === 'accepted') finish({ operation_id: inbox.submit.mock.calls[0][2], host: project.host, kind: 'task', state: 'waiting' })
    else fail(new Error('Previous task failed'))
  })
  expect(screen.queryByText('Previous task failed')).not.toBeInTheDocument()
  fireEvent.click(toggle)
  fireEvent.click(toggle)
  expect(screen.getByRole('textbox')).toHaveValue('Next task draft')
})

test('投递回执通过共享项目和主机会话身份定位已完成的回复', async () => {
  renderInbox({
    projects: [project], cards: [{ ...plan, kind: 'final', status: 'completed', decisions: [], text: 'Final task output' }],
    operations: [{ operation_id: 'task', host: 'host', kind: 'task', state: 'completed', session: 's' }]
  })
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.workbench.deliveries' }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.openSession' }))
  expect(screen.getByText('Final task output')).toBeVisible()
})

test('离开投递页后取消仍只执行一次，失败提示留在投递页', async () => {
  let fail!: (error: Error) => void
  const inbox = renderInbox({ projects: [project], cards: [plan], operations: [
    { operation_id: 'task', host: project.host, kind: 'task', state: 'waiting' },
  ] })
  inbox.submit.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
  const deliveries = screen.getByRole('tab', { name: 'codingAgent.workbench.deliveries' })
  const pending = screen.getByRole('tab', { name: 'codingAgent.workbench.pendingWithCount' })
  fireEvent.click(deliveries)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.cancelTask' }))
  fireEvent.click(pending)
  fireEvent.click(deliveries)
  const cancelling = screen.getByRole('button', { name: 'codingAgent.workbench.cancelTask' })
  expect(cancelling).toHaveAttribute('aria-busy', 'true')
  fireEvent.click(cancelling)
  expect(inbox.submit).toHaveBeenCalledExactlyOnceWith('account', project.host, 'task', 'cancel')

  fireEvent.click(pending)
  await act(async () => fail(new Error('Cancel failed')))
  expect(screen.queryByText('Cancel failed')).not.toBeInTheDocument()
  fireEvent.click(deliveries)
  expect(screen.getByText('Cancel failed')).toBeVisible()
})

test('同一项目下多个可执行目录必须先选目录再投递，查看权限的目录不能创建任务', async () => {
  const user = userEvent.setup()
  const second = { ...project, directory: '/backend', grant_id: 'backend' }
  const readonly = { ...project, directory: '/docs', grant_id: 'docs', execute: false }
  const inbox = renderInbox({ projects: [project, second, readonly], cards: [], operations: [] })
  await user.click(screen.getByRole('button', { name: 'codingAgent.workbench.newTask' }))
  expect(screen.queryByRole('textbox')).toBeNull()
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.workbench.directory' }))
  expect(screen.queryByTitle('/docs')).toBeNull()
  await user.click(screen.getByTitle('/backend'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'work here' } })
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  expect(inbox.submit).toHaveBeenCalledWith('account', 'host', expect.any(String), 'task',
    expect.objectContaining({ grant: 'backend', source: second.source_id, text: 'work here' }))
})

test('回执按主机定位没有同步卡片的历史会话，不会展示同名会话的其他设备消息', async () => {
  const other = { ...project, host: 'another', sessions: [{ id: 's', title: 'Historical session' }] }
  renderInbox({ projects: [project, other], cards: [plan], operations: [
    { operation_id: 'op', host: 'another', state: 'completed', kind: 'task', session: 's' }
  ] })
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.workbench.deliveries' }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.openSession' }))
  expect(screen.getByText('Historical session')).toBeVisible()
  expect(screen.getByText('codingAgent.workbench.noMessages')).toBeVisible()
  expect(screen.queryByText('Review this plan')).toBeNull()
})

test('项目降为查看权限后撤去旧卡片中的方案确认和新任务入口', () => {
  const inbox = renderInbox({ projects: [project], cards: [plan], operations: [] })
  inbox.update({ projects: [{ ...project, execute: false, approve: false }], cards: [plan], operations: [] })
  expect(screen.getByText('Review this plan')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Yes, implement this plan' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'codingAgent.workbench.newTask' })).toBeNull()
})

test('保留旧引擎代次的方案正文，但只允许确认当前代次的待办', () => {
  const inbox = renderInbox({ projects: [project], cards: [plan], operations: [] })
  inbox.update({ projects: [{ ...project, generation: 'restarted' }], cards: [plan], operations: [] })
  expect(screen.getByText('Review this plan')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Yes, implement this plan' })).toBeNull()
  inbox.update({ projects: [{ ...project, generation: 'restarted' }], cards: [{ ...plan, generation: 'restarted', ticket: 'next' }], operations: [] })
  expect(screen.getByRole('button', { name: 'Yes, implement this plan' })).toBeEnabled()
  expect(inbox.submit).not.toHaveBeenCalled()
})

test('默认汇总各设备待办，选择项目后只显示该项目的记录', async () => {
  const other = { ...project, host: 'other-host', name: 'Tools' }
  const otherPlan = { ...plan, host: other.host, title: 'Second plan', text: 'Review second plan' }
  const orphan = { ...plan, host: 'removed-host', title: 'Previous plan', text: 'Old plan' }
  const inbox = renderInbox({ projects: [project, other], cards: [plan, otherPlan, orphan], operations: [] })
  const navigation = screen.getByRole('navigation', { name: 'codingAgent.workbench.projects' })
  const all = within(navigation).getByRole('button', { name: 'codingAgent.workbench.allProjects' })
  const tools = within(navigation).getByRole('button', { name: /^Tools/ })
  expect(all).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('Review this plan')).toBeVisible()
  expect(screen.getByText('Review second plan')).toBeVisible()
  expect(screen.queryByText('Old plan')).not.toBeInTheDocument()
  const user = userEvent.setup()
  await user.click(tools)
  expect(tools).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByText('Review this plan')).not.toBeInTheDocument()
  expect(screen.getByText('Review second plan')).toBeVisible()
  await user.click(all)
  expect(screen.getByText('Review this plan')).toBeVisible()
  expect(inbox.submit).not.toHaveBeenCalled()
})

test('从全部项目新建任务时明确选择设备和项目后才出现输入框', async () => {
  const other = { ...project, host: 'other-host', name: 'Tools' }
  const inbox = renderInbox({ projects: [project, other], cards: [], operations: [] })
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'codingAgent.workbench.newTask' }))
  const form = within(screen.getByRole('region', { name: 'codingAgent.workbench.newTask' }))
  expect(form.queryByRole('textbox')).not.toBeInTheDocument()
  await user.click(form.getByRole('combobox', { name: 'codingAgent.workbench.projects' }))
  await user.click(screen.getByTitle(/^Tools ·/))
  fireEvent.change(form.getByRole('textbox'), { target: { value: 'Make a plan' } })
  await user.click(form.getByRole('button', { name: 'codingAgent.send' }))
  expect(inbox.submit).toHaveBeenCalledWith('account', 'other-host', expect.any(String), 'task',
    expect.objectContaining({ grant: other.grant_id, text: 'Make a plan' }))
})

test('编辑任务期间项目撤权，草稿不会自动转到其他设备', () => {
  const other = { ...project, host: 'other-host', name: 'Tools' }
  const inbox = renderInbox({ projects: [project, other], cards: [], operations: [] })
  fireEvent.click(screen.getByRole('button', { name: /^Demo/ }))
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.newTask' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Target-specific draft' } })
  inbox.update({ projects: [other], cards: [], operations: [] })
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.workbench.newTask' }))
  expect(screen.getByRole('textbox')).toHaveValue('')
  expect(inbox.submit).not.toHaveBeenCalled()
})

test('工作台页签支持方向键和首尾跳转，结果区的标签随选中项更新', async () => {
  const user = userEvent.setup()
  renderInbox({ projects: [project], cards: [], operations: [] })
  const pending = screen.getByRole('tab', { name: 'codingAgent.workbench.pending' })
  const sessions = screen.getByRole('tab', { name: 'codingAgent.workbench.sessions' })
  const deliveries = screen.getByRole('tab', { name: 'codingAgent.workbench.deliveries' })

  await user.click(pending)
  await user.keyboard('{ArrowRight}')
  expect(sessions).toHaveFocus()
  expect(sessions).toHaveAttribute('aria-selected', 'true')
  const panel = screen.getByRole('tabpanel', { name: 'codingAgent.workbench.sessions' })
  expect(panel.id).toBe(sessions.getAttribute('aria-controls'))
  expect(within(panel).getByText('codingAgent.workbench.noSessionsHint')).toBeVisible()

  await user.keyboard('{End}')
  expect(deliveries).toHaveFocus()
  expect(within(panel).getByText('codingAgent.workbench.noDeliveriesHint')).toBeVisible()
  await user.keyboard('{Home}')
  expect(pending).toHaveFocus()
  expect(pending).toHaveAttribute('aria-selected', 'true')
  await user.keyboard('{ArrowLeft}')
  expect(deliveries).toHaveFocus()
})

test('所选项目没有待办时可直接查看其他项目的待办并转移焦点', async () => {
  const user = userEvent.setup()
  const other = { ...project, host: 'other-host', name: 'Tools' }
  const inbox = renderInbox({ projects: [project, other], cards: [plan], operations: [] })

  await user.click(screen.getByRole('button', { name: /^Tools/ }))
  expect(screen.getByText('codingAgent.workbench.noProjectPending')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'codingAgent.workbench.showAllPending' }))
  expect(screen.getByText('Review this plan')).toBeVisible()
  expect(screen.getByRole('button', { name: 'codingAgent.workbench.allProjects' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('tabpanel')).toHaveFocus()
  expect(inbox.submit).not.toHaveBeenCalled()
})

test('从全局投递记录返回待办时，角标和列表使用同一个项目范围', () => {
  const other = { ...project, host: 'other-host', name: 'Tools' }
  renderInbox({ projects: [project, other], cards: [plan], operations: [] })
  fireEvent.click(screen.getByRole('button', { name: /^Tools/ }))
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.workbench.deliveries' }))
  fireEvent.click(screen.getByRole('tab', { name: 'codingAgent.workbench.pending' }))
  expect(screen.getByText('codingAgent.workbench.noProjectPending')).toBeVisible()
})
