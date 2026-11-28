import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CodingRequest_Action as Action, type CodingRequest } from '@termous/remote-protocol/coding'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { RemoteCodingWorkspace } from './RemoteCodingWorkspace'
import { RemoteCodingSession } from './RemoteCodingSession'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))
const project = { project_id: 'shared', name: 'Demo', engine_id: 'codex', source_id: 'source', generation: 'gen', execute: true, approve: false }
const projects = [{ ...project, grant_id: 'alpha', directory: '/a' }, { ...project, grant_id: 'beta', directory: '/b' }]
const session = (id: string, updated_at: number) => ({ id, updated_at, title: id, directory: '/work', preview: '', status: 'idle', loaded: true, created_at: 1 })

test('跨目录合并去重，打开会话始终对其来源目录发起监听和历史读取', async () => {
  const coding = vi.fn(async (request: CodingRequest) => {
    switch (request.action) {
      case Action.PROJECTS: return projects
      case Action.SESSIONS: return { items: request.grantId === 'alpha' ? [session('first', 3), session('duplicate', 1)] : [session('second', 2), session('duplicate', 2)] }
      case Action.WATCH: return { cursor: 'watch', resync: false, events: [] }
      case Action.SESSION: return { session: session(request.sessionId, 2), interactions: [] }
      case Action.HISTORY: return { items: [], turns: [], mode: 'paged', truncated: false }
      default: throw new Error('unexpected ' + request.action)
    }
  })
  const client = { coding, connection: { capabilities: [] } } as unknown as RemoteClient
  render(<RemoteCodingWorkspace client={client} />)
  fireEvent.click(await screen.findByRole('button', { name: 'second' }))
  expect(screen.getAllByRole('button', { name: 'duplicate' })).toHaveLength(1)
  await waitFor(() => expect(coding).toHaveBeenCalledWith(expect.objectContaining({ action: Action.HISTORY, grantId: 'beta', sessionId: 'second', generation: 'gen' }), expect.any(AbortSignal)))
})

test('在拥有多个目录的项目上开始会话时，执行动作绑定选择的目录', async () => {
  const user = userEvent.setup()
  const coding = vi.fn(async (request: CodingRequest) => {
    switch (request.action) {
      case Action.PROJECTS: return projects
      case Action.SESSIONS: return { items: [] }
      case Action.START: return { state: 'failed', error: 'test_response', id: 'op' }
      default: throw new Error('unexpected ' + request.action)
    }
  })
  render(<RemoteCodingWorkspace client={{ coding, connection: { capabilities: [] } } as unknown as RemoteClient} />)
  await user.click(await screen.findByRole('button', { name: 'New session' }))
  expect(screen.queryByRole('textbox')).toBeNull()
  await user.click(screen.getByRole('combobox', { name: 'Working directory' }))
  await user.click(screen.getByTitle('/b'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } })
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  expect(coding).toHaveBeenCalledWith(expect.objectContaining({ action: Action.START, grantId: 'beta', generation: 'gen', text: 'hello' }))
})

test('一个目录读取失败时保留同项目可访问目录，并按该目录自己的游标分页', async () => {
  const coding = vi.fn(async (request: CodingRequest) => {
    switch (request.action) {
      case Action.PROJECTS: return projects
      case Action.SESSIONS:
        if (request.grantId === 'alpha') throw new Error('permission changed')
        return request.cursor ? { items: [session('older', 1)] } : { items: [session('newest', 5)], next_cursor: 'beta-page' }
      case Action.WATCH: return { cursor: 'watch', resync: false, events: [] }
      case Action.SESSION: return { session: session(request.sessionId, 2), interactions: [] }
      case Action.HISTORY: return { items: [], turns: [], mode: 'paged', truncated: false }
      default: throw new Error('unexpected ' + request.action)
    }
  })
  render(<RemoteCodingWorkspace client={{ coding, connection: { capabilities: [] } } as unknown as RemoteClient} />)
  expect(await screen.findByText('/a · permission changed')).toBeVisible()
  expect(screen.getByRole('button', { name: 'newest' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Older' }))
  expect(await screen.findByRole('button', { name: 'older' })).toBeVisible()
  expect(coding).toHaveBeenCalledWith(expect.objectContaining({ action: Action.SESSIONS, grantId: 'beta', cursor: 'beta-page' }), expect.any(AbortSignal))
})

test('明确允许冷启动的目录可以直接发送首条任务，刷新后按新代次打开返回的会话', async () => {
  let connected = false
  const coding = vi.fn(async (request: CodingRequest) => {
    switch (request.action) {
      case Action.PROJECTS: return [{ ...projects[1], generation: connected ? 'new-gen' : '', auto_connect: true }]
      case Action.START:
        connected = true
        return { id:'op', source_id: 'source', generation: 'new-gen', action: 'start', state: 'completed', created_at: 'now', session_id: 'created' }
      case Action.SESSIONS: return { items: [session('prior', 3), session('created', 2)] }
      case Action.WATCH: return { cursor: 'watch', resync: false, events: [] }
      case Action.SESSION: return { session: session(request.sessionId, 2), interactions: [] }
      case Action.HISTORY: return { items: [], turns: [], mode: 'paged', truncated: false }
      default: throw new Error('unexpected ' + request.action)
    }
  })
  const user = userEvent.setup()
  render(<RemoteCodingWorkspace client={{ coding, connection: { capabilities: ['coding_attachments_v1'] } } as unknown as RemoteClient} />)
  await user.click(await screen.findByRole('button', { name: 'New session' }))
  expect(screen.queryByRole('button', { name: 'codingAgent.attachment' })).toBeNull()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'start cold' } })
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  expect(coding).toHaveBeenCalledWith(expect.objectContaining({ action: Action.START, grantId: 'beta', generation: '', text: 'start cold', attachmentIds: [] }))
  await waitFor(() => expect(coding).toHaveBeenCalledWith(expect.objectContaining({ action: Action.HISTORY, generation: 'new-gen', grantId: 'beta', sessionId: 'created' }), expect.any(AbortSignal)))
  expect(coding.mock.calls.filter(([request]) => request.action === Action.START)).toHaveLength(1)
})

test.each([{ execute: false, auto_connect: true }, { execute: true, auto_connect: false }, { execute: true }])(
  '离线目录缺少执行或自动连接权限时不提供启动入口 %j', async permission => {
    const coding = vi.fn(async () => [{ ...projects[0], generation: '', ...permission }])
    render(<RemoteCodingWorkspace client={{ coding, connection: {} } as unknown as RemoteClient} />)
    expect(await screen.findByText('Host engine disconnected')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'New session' })).toBeNull()
    expect(coding).toHaveBeenCalledTimes(1)
  })

test('已打开的会话在目录降为查看后立即移除编辑器，不等待下一次会话快照', async () => {
  const coding = vi.fn(async (request: CodingRequest) => {
    switch (request.action) {
      case Action.WATCH: return { cursor: 'watch', resync: false, events: [] }
      case Action.SESSION: return { session: session(request.sessionId, 2), interactions: [], can_execute: true, can_queue: false }
      case Action.HISTORY: return { items: [], turns: [], mode: 'paged', truncated: false }
      default: throw new Error('unexpected ' + request.action)
    }
  })
  const client = { coding, connection: {} } as unknown as RemoteClient
  const ui = render(<RemoteCodingSession id="selected" client={client} project={projects[0]} zh={false} />)
  expect(await screen.findByRole('textbox', { name: 'Message…' })).toBeVisible()
  ui.rerender(<RemoteCodingSession id="selected" client={client} project={{ ...projects[0], execute: false }} zh={false} />)
  expect(screen.getByText('Read-only session')).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Message…' })).toBeNull()
})

test('旧协议项目和会话短暂不可用时保留当前草稿，按目录清除确定失效的条目', async () => {
  let projectsError = '', sessionError = '', alphaError = '', betaError = ''
  const coding = vi.fn(async (request: CodingRequest) => {
    switch (request.action) {
      case Action.PROJECTS:
        if (projectsError) throw new RemoteError(projectsError)
        return projects
      case Action.SESSIONS: {
        const grant = request.grantId
        const error = grant === 'alpha' ? alphaError : betaError
        if (error) throw new RemoteError(error)
        return { items: [session(grant, grant === 'alpha' ? 2 : 1)] }
      }
      case Action.WATCH: return { cursor: 'watch', resync: false, events: [] }
      case Action.SESSION:
        if (sessionError) throw new RemoteError(sessionError)
        return { session: session(request.sessionId, 2), interactions: [], can_execute: true }
      case Action.HISTORY: return { items: [], turns: [], mode: 'paged', truncated: false }
      default: throw new Error('unexpected ' + request.action)
    }
  })
  render(<RemoteCodingWorkspace client={{ coding, connection: { capabilities: [] } } as unknown as RemoteClient} />)
  const editor = await screen.findByRole('textbox', { name: 'Message…' })
  fireEvent.change(editor, { target: { value: 'keep this draft' } })
  projectsError = 'remote_signaling_unavailable'
  sessionError = 'remote_request_timeout'
  alphaError = 'remote_recovering'
  betaError = 'coding_access_denied'
  fireEvent.focus(window)
  expect(await screen.findByText('/a · remote_recovering')).toBeVisible()
  expect(await screen.findByText(sessionError)).toBeVisible()
  expect(await screen.findByText(projectsError)).toBeVisible()
  expect(screen.getByRole('button', { name: 'alpha' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'beta' })).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Message…' })).toHaveValue('keep this draft')
  projectsError = sessionError = ''
  alphaError = 'coding_access_denied'
  fireEvent.focus(window)
  expect(await screen.findByText('/a · coding_access_denied')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'alpha' })).toBeNull()
  expect(screen.queryByRole('textbox', { name: 'Message…' })).toBeNull()
  alphaError = ''
  fireEvent.focus(window)
  expect(await screen.findByRole('textbox', { name: 'Message…' })).toHaveValue('')
})

test('监听暂时失败后手动恢复保留草稿，确定撤权后再次登记使用空草稿', async () => {
  let failure = ''
  const coding = vi.fn(async (request: CodingRequest) => {
    switch (request.action) {
      case Action.WATCH:
        if (failure) throw new RemoteError(failure)
        return { cursor: 'watch', resync: false, events: [] }
      case Action.SESSION: return { session: session('selected', 1), interactions: [], can_execute: true }
      case Action.HISTORY: return { items: [], turns: [], mode: 'paged', truncated: false }
      default: throw new Error('unexpected ' + request.action)
    }
  })
  render(<RemoteCodingSession id="selected" client={{ coding, connection: {} } as unknown as RemoteClient} project={projects[0]} zh={false} />)
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'unsent' } })
  failure = 'remote_recovering'
  expect(await screen.findByText(failure)).toBeVisible()
  expect(screen.getByRole('textbox')).toHaveValue('unsent')
  failure = ''
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  await waitFor(() => expect(screen.queryByText('remote_recovering')).toBeNull())
  expect(screen.getByRole('textbox')).toHaveValue('unsent')
  failure = 'coding_access_denied'
  expect(await screen.findByText(failure)).toBeVisible()
  expect(screen.queryByRole('textbox')).toBeNull()
  failure = ''
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  expect(await screen.findByRole('textbox')).toHaveValue('')
})
