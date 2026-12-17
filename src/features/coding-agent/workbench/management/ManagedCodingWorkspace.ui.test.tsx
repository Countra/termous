import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { RemoteCodingWorkspace } from '../RemoteCodingWorkspace'
import { createManagementGateways } from './agentGateway'
import { submitCodingAgentCommand } from '../../model/operation'
import { hostPickerTarget } from './pickerTarget'
import { HostFilePicker } from './HostFilePicker'
import { managementSnapshot, type Request } from './transport'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))
const scope = { source_id: 'source', generation: 'host-generation', engine_id: 'codex' }
const session = { id: 'thread', title: 'On host', preview: '', directory: '/work', status: 'idle', loaded: true, created_at: 1, updated_at: 1 }
const snapshot = { connection: { ...scope, state: 'connected', capabilities: {} }, sequence: 2, sessions: [session], interactions: [], closing: false }
const grant = { grant_id: 'grant', engine_id: 'codex', source_id: 'source', generation: 'host-generation', execute: false, approve: false, project_id: 'p', name: 'Shared', directory: '/work', role: 'view' }
const item = { id: 'i', turn_id: 't', kind: 'agentMessage', text: 'Active host reply', status: 'inProgress', truncated: false }
const clientFor = (coding: RemoteClient['coding']) => ({ connection: { capabilities: ['coding_management_v1', 'coding_attachments_v1'], id: 'test', scope: { host_id: 'host', controller_id: 'controller' } }, coding }) as unknown as RemoteClient

test('归档只读会话复用目录和时间线，可查看原生队列与未持久化正文', async () => {
  let watching = false
  const coding = vi.fn(async (r: Request) => {
    expect(r.management).toBeDefined()
    switch (r.action) {
      case Action.SNAPSHOT: return { snapshot: { ...snapshot, connection: { ...snapshot.connection, capabilities: { project_queue: { implemented: true, available: true } } } }, grants: [grant], full_control: false }
      case Action.WORKSPACE: return { revision: 1, projects: [] }
      case Action.DIRECTORY: return { revision: 1, items: r.management?.view === 'other' ? [{ session, availability: 'available' }] : [] }
      case Action.SESSION: return { ...session, archived: true, remote_actions: [], can_answer: false, can_approve: false }
      case Action.WATCH:
        if (watching) return new Promise<never>(() => undefined)
        watching = true
        return { cursor: '2', resync: true, events: [{ ...scope, sequence: 2, type: 'item', session_id: 'thread', turn_id: item.turn_id, item }] }
      case Action.HISTORY: return { items: [], turns: [], mode: 'items', truncated: false }
      case Action.MODELS: return []
      case Action.QUEUE: return { items: [{ id: 'q', text: 'Queued on host', status: 'queued', editable: true }] }
      default: throw new Error('unexpected ' + r.action)
    }
  })
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><RemoteCodingWorkspace client={clientFor(coding)} /></App></ConfigProvider>)
  expect(await screen.findByRole('region', { name: 'codingAgent.title' })).toHaveAttribute('data-surface', 'remote')
  fireEvent.click(await screen.findByRole('button', { name: /On host/ }))
  expect(await screen.findByText(item.text)).toBeVisible()
  expect(await screen.findByText('Queued on host')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'codingAgent.queueActions' })).not.toBeInTheDocument()
  expect(screen.queryByPlaceholderText('codingAgent.placeholder')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'codingAgent.disconnect' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.sessionActions' }))
  const menu = await screen.findByRole('menu')
  expect(within(menu).getAllByRole('menuitem').map(item => item.textContent)).toEqual(['codingAgent.details'])
  expect(coding.mock.calls.some(([r]) => r.action === Action.SETTINGS_CONTEXT || r.action === Action.PROJECTS)).toBe(false)
})

test.each(['coding_peer_unavailable', 'coding_document_changed'])('%s 时保留草稿，撤销访问清除工作区，协作者只通过显式操作入队', async code => {
  let fault: RemoteError | undefined
  const executing = { ...session, status: 'inProgress', turn_id: 'turn' }
  const coding = vi.fn(async (r: Request) => {
    switch (r.action) {
      case Action.SNAPSHOT:
        if (fault) throw fault
        return { snapshot: { ...snapshot, sessions: [executing] }, grants: [{ ...grant, execute: true }], full_control: false }
      case Action.WORKSPACE: return { revision: 1, projects: [] }
      case Action.DIRECTORY: return { revision: 1, items: r.management?.view === 'other' ? [{ session: executing, availability: 'available' }] : [] }
      case Action.SESSION: return { ...executing, remote_actions: ['send', 'queue-add'], can_answer: true, can_approve: false }
      case Action.WATCH: return new Promise<never>(() => undefined)
      case Action.HISTORY: return { items: [], turns: [], mode: 'items', truncated: false }
      case Action.MODELS: return []
      case Action.QUEUE: return { items: [] }
      case Action.COMMAND: return { operation: { ...scope, id: r.operationId, session_id: session.id, action: 'queue-add', state: 'completed', created_at: 'now' } }
      default: throw new Error('unexpected ' + r.action)
    }
  })
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><RemoteCodingWorkspace client={clientFor(coding)} /></App></ConfigProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /On host/ }))
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  fireEvent.change(input, { target: { value: 'queued text' } })
  fault = new RemoteError(code)
  fireEvent.focus(window)
  expect(await screen.findByText(code)).toBeVisible()
  expect(input).toHaveValue('queued text')
  fault = undefined
  fireEvent.focus(window)
  await waitFor(() => expect(screen.queryByText(code)).not.toBeInTheDocument())
  await waitFor(() => expect(screen.getByRole('button', { name: 'codingAgent.queue' })).toBeEnabled())
  expect(screen.queryByRole('button', { name: 'codingAgent.stop' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'codingAgent.inProgress' })).toBeDisabled()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(coding.mock.calls.some(([r]) => r.action === Action.COMMAND)).toBe(false)
  expect(input).toHaveValue('queued text')
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  await waitFor(() => expect(coding.mock.calls.filter(([r]) => r.action === Action.COMMAND).map(([r]) => [r.management?.command, r.text])).toEqual([['queue-add', 'queued text']]))
  fault = new RemoteError('coding_access_denied')
  fireEvent.focus(window)
  await waitFor(() => expect(input).not.toBeInTheDocument())
  expect(screen.queryByRole('button', { name: /On host/ })).not.toBeInTheDocument()
})

test('超限请求直接返回 413，编辑后可立即重发且不查询回执', async () => {
  const envelope = managementSnapshot({ snapshot, grants: [], full_control: true })
  const coding = vi.fn(async (r: Request) => {
    if (r.action !== Action.COMMAND) throw new Error('unexpected ' + r.action)
    if ((r.text?.length ?? 0) > 65536) throw new RemoteError('coding_request_too_large')
    return { operation: { ...scope, id: r.operationId, session_id: session.id, action: 'send', state: 'completed', created_at: 'now' } }
  })
  const { api } = createManagementGateways(clientFor(coding), undefined, envelope)
  const send = (id: string, text: string) => submitCodingAgentCommand(api, 'send', session.id, { ...scope, operation_id: id, input: { text } })
  await expect(send('first', 'a'.repeat(65537))).rejects.toMatchObject({ code: 'coding_request_too_large', status: 413 })
  await expect(send('edited', 'short')).resolves.toMatchObject({ operation: { id: 'edited', state: 'completed' } })
  expect(coding.mock.calls.map(([r]) => r.action)).toEqual([Action.COMMAND, Action.COMMAND])
})

test('删除回执身份不符时保留原操作供查询', async () => {
  const envelope = managementSnapshot({ snapshot, grants: [], full_control: true })
  const foreign = { ...scope, id: 'different-operation', action: 'delete', session_id: session.id, state: 'completed', created_at: 'now' }
  const coding = vi.fn(async (r: Request) => r.action === Action.OPERATION ? foreign : { operation: foreign })
  const { api } = createManagementGateways(clientFor(coding), undefined, envelope)
  const body = { ...scope, operation_id: 'delete-request', confirmed: true }
  await expect(submitCodingAgentCommand(api, 'delete', session.id, body)).rejects.toMatchObject({
    operation: { id: body.operation_id, action: 'delete', state: 'uncertain' },
  })
  expect(coding.mock.calls.map(([r]) => r.action)).toEqual([Action.COMMAND, Action.OPERATION])
})

test('主机引擎换代后仍可查询原删除操作的回执', async () => {
  let generation = scope.generation
  let rejectDelete!: (error: Error) => void
  const coding = vi.fn(async (r: Request) => {
    switch (r.action) {
      case Action.SNAPSHOT: return { snapshot: { ...snapshot, connection: { ...snapshot.connection, generation,
        capabilities: { 'command/delete': { available: true, implemented: true } } } }, grants: [], full_control: true }
      case Action.WORKSPACE: return { revision: 1, projects: [] }
      case Action.DIRECTORY: return { revision: 1, items: r.management?.view === 'other' ? [{ session, availability: 'available' }] : [] }
      case Action.SETTINGS_CONTEXT: return { permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }
      case Action.MODELS: return []
      case Action.COMMAND: return new Promise((_resolve, reject) => { rejectDelete = reject })
      case Action.OPERATION:
        if (r.generation !== generation) throw new RemoteError('coding_state_changed')
        return { ...scope, id: r.operationId, action: 'delete', session_id: session.id, state: 'completed', created_at: 'now' }
      default: throw new Error('unexpected ' + r.action)
    }
  })
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><RemoteCodingWorkspace client={clientFor(coding)} /></App></ConfigProvider>)
  fireEvent.contextMenu(await screen.findByRole('button', { name: /On host/ }), { clientX: 40, clientY: 140 })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'codingAgent.delete' }))
  const dialog = await screen.findByRole('dialog', { name: 'codingAgent.deleteSessionDialog.title' })
  const confirm = within(dialog).getByRole('button', { name: 'codingAgent.deleteSessionDialog.confirm' })
  await waitFor(() => expect(confirm).toBeVisible())
  fireEvent.click(confirm)
  await waitFor(() => expect(rejectDelete).toBeDefined())

  generation = 'next-generation'
  fireEvent.focus(window)
  await waitFor(() => expect(coding.mock.calls.some(([r]) => r.action === Action.DIRECTORY && r.generation === generation)).toBe(true))
  await act(async () => { rejectDelete(new Error('reply interrupted')) })
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.checkOperation' }))
  expect(await screen.findByText('codingAgent.diagnostic.success.delete')).toBeVisible()
  expect(screen.queryByRole('button', { name: /On host/ })).not.toBeInTheDocument()
  const submissions = coding.mock.calls.filter(([r]) => r.action === Action.COMMAND)
  expect(submissions).toHaveLength(1)
  expect(coding.mock.calls.some(([r]) => r.action === Action.OPERATION && r.generation === generation && r.operationId === submissions[0][0].operationId)).toBe(true)
})

test('远控订阅把已核验的删除事件直接交给工作台', async () => {
  const envelope = managementSnapshot({ snapshot, grants: [], full_control: true })
  const event = { ...scope, type: 'invalidate', reason: 'deleted', session_id: session.id, sequence: 3 }
  const coding = vi.fn().mockResolvedValue({ cursor: '3', resync: true, events: [event] })
  const { api } = createManagementGateways(clientFor(coding), undefined, envelope)
  const receive = vi.fn(), error = vi.fn()
  const unsubscribe = api.subscribe(receive, error)
  const stop = api.watchSession?.(scope, session.id)
  try {
    await waitFor(() => expect(receive).toHaveBeenCalledWith(expect.objectContaining(event)))
    expect(coding).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
  } finally {
    stop?.()
    unsubscribe()
  }
})

test('全控零项目可操作，计划决定绑定摘要，操作查询保留控制端请求标识', async () => {
  const envelope = managementSnapshot({ snapshot, grants: [], full_control: true })
  const op = { ...scope, id: 'host-receipt', action: 'send', session_id: session.id, state: 'completed', created_at: 'now' }
  const coding = vi.fn(async (r: Request) => r.action === Action.OPERATION ? op : { operation: op })
  const { api } = createManagementGateways(clientFor(coding), undefined, envelope)
  const review = { turn_id: 'turn', item_id: 'plan', digest: '1'.repeat(64), action: 'implement' as const }
  const result = await api.command('send', session.id, { ...scope, operation_id: 'user-request', review, input: { text: 'Please implement the plan.' } })
  expect(result.operation.id).toBe('user-request')
  expect(coding.mock.calls[0][0]).toMatchObject({ action: Action.IMPLEMENT, sessionId: session.id, digest: review.digest, turnId: 'turn', itemId: 'plan', operationId: 'user-request' })
  expect((await api.operation(scope, 'user-request')).id).toBe('user-request')
  expect(coding.mock.lastCall?.[0]).toMatchObject({ action: Action.OPERATION, sessionId: session.id, operationId: 'user-request' })
})

test('远控新建会话仅预填当前引擎可执行的目录，排除只读目录和其他来源', async () => {
  const grants = [grant, { ...grant, grant_id: 'other', directory: '/other', execute: true, source_id: 'other', generation: '' },
    { ...grant, grant_id: 'active', directory: '/active', execute: true }]
  const project = { id: 'p', name: 'Shared', created_at: 1, updated_at: 1, revision: 1,
    directories: grants.map(g => ({ id: g.grant_id, path: g.directory })) }
  const coding = vi.fn(async (r: Request) => {
    switch (r.action) {
      case Action.SNAPSHOT: return { snapshot, grants, full_control: false }
      case Action.WORKSPACE: return { revision: 1, projects: [project] }
      case Action.DIRECTORY: return { revision: 1, items: [] }
      case Action.PROJECT_SUMMARY: return { sessions: 0 }
      case Action.MODELS: return []
      default: throw new Error('unexpected ' + r.action)
    }
  })
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><RemoteCodingWorkspace client={clientFor(coding)} /></App></ConfigProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.newProjectSession' }))
  const dialog = await screen.findByRole('dialog', { name: 'codingAgent.newSession' })
  const directory = within(dialog).getByRole('combobox', { name: 'codingAgent.directory' })
  expect(directory).toHaveValue('/active')
  fireEvent.mouseDown(directory)
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
})

test('目录和项目计数覆盖所有授权，跨项目分支回执丢失后按操作号恢复新会话', async () => {
  const second = { ...grant, grant_id: 'second', project_id: 'other', directory: '/other', execute: true }
  const third = { ...second, grant_id: 'third', directory: '/extra' }
  const envelope = managementSnapshot({ snapshot, grants: [grant, second, third], full_control: false })
  const receipt = { ...scope, id: 'fork-id', action: 'fork', session_id: 'child', state: 'completed', created_at: 'now' }
  const coding = vi.fn(async (r: Request) => {
    if (r.grantId) throw new Error('Unexpected first-directory binding')
    switch (r.action) {
      case Action.DIRECTORY:
        return { revision: 1, items: [second, third].map(g => ({ session: { ...session, id: g.grant_id, directory: g.directory }, availability: 'available' })) }
      case Action.PROJECT_SUMMARY: return { sessions: 2 }
      case Action.FORK:
        expect(r.sessionId).toBe('parent')
        throw new Error('transport_closed')
      case Action.OPERATION:
        if (r.sessionId) throw new Error('The target conversation is known only on the host')
        return receipt
      default: throw new Error('unexpected ' + r.action)
    }
  })
  expect(hostPickerTarget({ directory: '/extra/src', sessionId: 'current', files: true }, envelope.grants, false)).toMatchObject({ sessionId: 'current', grantId: '' })
  expect(hostPickerTarget({ directory: '/extra/src', projectId: 'other' }, envelope.grants, false)).toMatchObject({ directory: '/extra/src', sessionId: '', grantId: 'third' })
  for (const directory of ['src', '/extra-other', '/unrelated']) {
    expect(hostPickerTarget({ directory, projectId: 'other' }, envelope.grants, false)).toMatchObject({ directory: '/other', grantId: 'second' })
  }
  expect(() => hostPickerTarget({ projectId: 'denied' }, envelope.grants, false)).toThrow('coding_access_denied')
  const { workspaceApi, api } = createManagementGateways(clientFor(coding), envelope.grants[0], envelope)
  const page = await workspaceApi.directory(scope, { view: 'project', project_id: 'other' })
  expect(page.items.map(i => i.session.directory)).toEqual(['/other', '/extra'])
  expect(await workspaceApi.projectSummary(scope, 'other', false)).toEqual({ sessions: 2 })
  const body = { ...scope, operation_id: 'fork-id', project_id: 'other' }
  const result = await submitCodingAgentCommand(api, 'fork', 'parent', body, () => workspaceApi.create('fork', 'parent', body))
  expect(result.operation.session_id).toBe('child')
  expect(coding.mock.calls.filter(([r]) => r.action === Action.FORK)).toHaveLength(1)
})

test('目录选择仅向主机分页读取，输入绝对路径可以切换卷', async () => {
  const read = vi.fn(async (_action: Action, req?: Omit<Request, 'action'>) => ({
    directory: req?.management?.directory || '/work', parent: '/', items: [{ name: req?.cursor ? 'second' : 'first', path: req?.cursor ? '/work/b' : '/work/a', directory: false }],
    next_cursor: req?.cursor ? '' : '256'
  }))
  render(<ConfigProvider theme={{ token: { motion: false } }}><HostFilePicker call={read} directory="/work" generation="g" grantId="authorized" sessionId="" files finish={vi.fn()} /></ConfigProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.more' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'second' })).toBeVisible())
  const field = screen.getByRole('textbox', { name: 'codingAgent.directory' })
  fireEvent.change(field, { target: { value: 'D:/code' } })
  fireEvent.keyDown(field, { key: 'Enter', code: 'Enter' })
  await waitFor(() => expect(read.mock.lastCall?.[1]).toMatchObject({ grantId: 'authorized', cursor: '', management: { directory: 'D:/code' } }))
})
