import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import type { InboxCard, InboxGateway, InboxSnapshot, InboxTaskDraft } from '#common/coding-workbench'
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
test('过期待办仅请求新票据，用户必须重新确认', async () => {
  const inbox = renderInbox({ projects: [project], cards: [{ ...plan, expires_at: 1 }], operations: [] })
  expect(screen.queryByRole('button', { name: 'Yes, implement this plan' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh decision' }))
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
  fireEvent.click(screen.getByRole('button',{name:'New task'}))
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
  fireEvent.click(screen.getByRole('button', { name: 'New task' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Offline draft' } })
  inbox.update()
  expect(screen.queryByDisplayValue('Offline draft')).toBeNull()
  inbox.update(snapshot)
  expect(screen.getByDisplayValue('Offline draft')).toBeVisible()
  expect(inbox.submit).not.toHaveBeenCalled()
})

test('投递回执通过共享项目和主机会话身份定位已完成的回复', async () => {
  renderInbox({
    projects: [project], cards: [{ ...plan, kind: 'final', status: 'completed', decisions: [], text: 'Final task output' }],
    operations: [{ operation_id: 'task', host: 'host', kind: 'task', state: 'completed', session: 's' }]
  })
  fireEvent.click(screen.getByText('Deliveries'))
  fireEvent.click(screen.getByRole('button', { name: 'Open session' }))
  expect(screen.getByText('Final task output')).toBeVisible()
})

test('同一项目下多个可执行目录必须先选目录再投递，查看权限的目录不能创建任务', async () => {
  const user = userEvent.setup()
  const second = { ...project, directory: '/backend', grant_id: 'backend' }
  const readonly = { ...project, directory: '/docs', grant_id: 'docs', execute: false }
  const inbox = renderInbox({ projects: [project, second, readonly], cards: [], operations: [] })
  await user.click(screen.getByRole('button', { name: 'New task' }))
  expect(screen.queryByRole('textbox')).toBeNull()
  await user.click(screen.getByRole('combobox', { name: 'Working directory' }))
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
  fireEvent.click(screen.getByText('Deliveries'))
  fireEvent.click(screen.getByRole('button', { name: 'Open session' }))
  expect(screen.getByText('Historical session')).toBeVisible()
  expect(screen.getByText('No synced messages for this session')).toBeVisible()
  expect(screen.queryByText('Review this plan')).toBeNull()
})

test('项目降为查看权限后撤去旧卡片中的方案确认和新任务入口', () => {
  const inbox = renderInbox({ projects: [project], cards: [plan], operations: [] })
  inbox.update({ projects: [{ ...project, execute: false, approve: false }], cards: [plan], operations: [] })
  expect(screen.getByText('Review this plan')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Yes, implement this plan' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'New task' })).toBeNull()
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
