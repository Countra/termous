import { ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { CodingRequest_Action as Action } from '@termous/remote-protocol/coding'
import { RemoteError, type RemoteClient } from '#entities/remote-control'
import { RemoteSessionComposer } from './RemoteSessionComposer'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test('项目会话的持续执行只随消息发送，冲突保留草稿，结果不明时原样重试', async () => {
  type Request = Parameters<RemoteClient['coding']>[0]
  const sent: Request[] = []
  const coding = vi.fn(async (request: Request) => {
    if (request.action === Action.MODELS) return [{ id: 'm', name: 'Native', efforts: ['high', 'low'], default_effort: 'low', default: true, supports_persistent: true }]
    if (request.action === Action.QUEUE) return { items: [] }
    if (request.action !== Action.SEND) throw new Error('unexpected')
    sent.push(request)
    if (sent.length === 1) throw new RemoteError('coding_settings_conflict')
    if (sent.length === 2) throw new RemoteError('coding_peer_unavailable', true)
    return { id: request.operationId, source_id: 'host', generation: 'g', action: 'send', session_id: 's', state: 'completed', created_at: 'now' }
  })
  const client = { coding, connection: { capabilities: [] } } as unknown as RemoteClient
  const binding = { grantId: 'grant', generation: 'g', sessionId: 's' }
  const onError = vi.fn(), refresh = vi.fn()
  const view = (digest: string, active = false) => <ConfigProvider theme={{ token: { motion: false } }}>
    <RemoteSessionComposer client={client} binding={binding} session={{
      id: 's', title: 'Session', preview: '', directory: '/work', status: 'idle', loaded: true, created_at: 1, updated_at: 1,
      execution_settings: { model: 'm', effort: digest === 'a' ? 'low' : 'high', settings_digest: digest },
    }} canSend canQueue={active} active={active} showModels allowPlan zh={false} revision={{}} refresh={refresh} onError={onError} />
  </ConfigProvider>
  const ui = render(view('a'))
  const user = userEvent.setup()
  await screen.findByRole('button', { name: 'codingAgent.model' })
  const input = screen.getByRole('textbox'), submit = screen.getByRole('button', { name: 'codingAgent.send' })
  fireEvent.change(input, { target: { value: '/persistent' } })
  fireEvent.click(submit)
  await waitFor(() => expect(input).toHaveValue(''))
  expect(sent).toHaveLength(0)
  fireEvent.change(input, { target: { value: 'inspect' } })
  fireEvent.click(submit)
  await waitFor(() => expect(onError).toHaveBeenCalledWith('codingAgent.reasoningChanged'))
  expect(input).toHaveValue('inspect')
  expect(sent[0]).toMatchObject({ model: 'm', effort: 'persistent', expectedSettingsDigest: 'a' })
  ui.rerender(view('b'))
  fireEvent.click(submit)
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.reasoningUseMine' }))
  await waitFor(() => expect(onError).toHaveBeenCalledWith('coding_peer_unavailable'))
  expect(sent[1].operationId).not.toBe(sent[0].operationId)
  expect(sent[1].expectedSettingsDigest).toBe('b')
  ui.rerender(view('c', true))
  fireEvent.click(submit)
  await waitFor(() => expect(onError).toHaveBeenCalledWith('codingAgent.retryOriginalSubmission'))
  expect(coding.mock.calls.some(([request]) => request.action === Action.QUEUE_ADD)).toBe(false)
  expect(input).toHaveValue('inspect')
  ui.rerender(view('c'))
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.model' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Persistent', pressed: true }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Persistent', pressed: false })).toBeEnabled())
  onError.mockClear()
  await user.click(submit)
  await waitFor(() => expect(onError).toHaveBeenCalledWith('codingAgent.retryOriginalSubmission'))
  expect(sent).toHaveLength(2)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Persistent', pressed: false }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Persistent', pressed: true })).toBeEnabled())
  fireEvent.click(submit)
  await waitFor(() => expect(input).toHaveValue(''))
  expect(sent[2]).toEqual(sent[1])
})

test('主机明确拒绝繁忙的发送后，允许将保留的任务改为排队', async () => {
  const coding = vi.fn(async (request: Parameters<RemoteClient['coding']>[0]) => {
    if (request.action === Action.QUEUE) return { items: [] }
    if (request.action === Action.SEND) throw new RemoteError('coding_busy')
    if (request.action !== Action.QUEUE_ADD) throw new Error('unexpected')
    return { id: request.operationId, source_id: 'host', generation: 'g', action: 'queue-add', session_id: 's', state: 'completed', created_at: 'now' }
  })
  const client = { coding, connection: { capabilities: [] } } as unknown as RemoteClient
  const binding = { grantId: 'grant', generation: 'g', sessionId: 's' }
  const onError = vi.fn()
  const view = (active: boolean) => <RemoteSessionComposer client={client} binding={binding} session={{
    id: 's', title: 'Session', preview: '', directory: '/work', status: active ? 'active' : 'idle', loaded: true, created_at: 1, updated_at: 1,
  }} canSend canQueue active={active} showModels={false} allowPlan zh={false} revision={{}} refresh={vi.fn()} onError={onError} />
  const ui = render(view(false))
  const input = screen.getByRole('textbox'), submit = screen.getByRole('button', { name: 'codingAgent.send' })
  fireEvent.change(input, { target: { value: 'inspect' } })
  fireEvent.click(submit)
  await waitFor(() => expect(onError).toHaveBeenCalledWith('coding_busy'))
  ui.rerender(view(true))
  expect(screen.getByRole('button', { name: 'codingAgent.queue' })).toBe(submit)
  expect(submit.querySelector('svg')).toHaveClass('lucide-list-plus')
  fireEvent.click(submit)
  await waitFor(() => expect(input).toHaveValue(''))
  expect(coding).toHaveBeenCalledWith(expect.objectContaining({ action: Action.QUEUE_ADD, text: 'inspect' }))
})
