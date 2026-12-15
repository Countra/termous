import { App, ConfigProvider } from 'antd'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentCommand, CodingAgentSnapshot } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { TermousApiError } from '#shared/api'
import { writeClipboardText } from '#shared/clipboard'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en-US' } }) }))
vi.mock('#shared/clipboard', () => ({ writeClipboardText: vi.fn().mockResolvedValue(undefined) }))

test('局部读取按原查询重试，发送待确认按原回执结束', async () => {
  const scope = { source_id: 'source', generation: 'connection-1' }
  const session = { id: 'thread', title: 'Fixture', preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 1, model: 'fixture' }
  const snapshot: CodingAgentSnapshot = {
    connection: { ...scope, state: 'connected', capabilities: {} }, sequence: 1, sessions: [session], interactions: [], closing: false,
  }
  let submitted: CodingAgentCommand | undefined
  const historyError = new TermousApiError('history fixture', 'CODING_AGENT_ERROR', 400, {
    operation: 'history', stage: 'query', reason: 'history_store_unavailable', rpc_method: 'thread/turns/list', rpc_code: -32601, raw_detail: 'fixture-only-private',
  })
  const api = {
    snapshot: vi.fn().mockResolvedValue(snapshot),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    subscribe: vi.fn(() => () => undefined),
    sessions: vi.fn().mockResolvedValue({ items: [session] }),
    session: vi.fn().mockResolvedValue(session),
    history: vi.fn().mockRejectedValueOnce(historyError).mockResolvedValue({ items: [], mode: 'items', truncated: false }),
    models: vi.fn().mockResolvedValue([]),
    catalog: vi.fn().mockResolvedValue([]),
    queue: vi.fn().mockResolvedValue({ items: [] }),
    command: vi.fn(async (_action: string, _session: string, command: CodingAgentCommand) => {
      submitted = command
      throw new Error('response interrupted')
    }),
    operation: vi.fn().mockRejectedValue(new Error('receipt unavailable')),
  }
  const target = { source_id: scope.source_id, session_id: session.id }
  const view = (active = true) => <ConfigProvider theme={{ token: { motion: false } }}><App>
    <CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={target} integrationActive={active} />
  </App></ConfigProvider>
  const workspace = render(view())

  const user = userEvent.setup()
  const reading = await screen.findByRole('alert')
  expect(reading).toHaveTextContent('codingAgent.diagnostic.operations.history')
  expect(reading.closest('.ant-notification-topRight')).toBeInTheDocument()
  expect(workspace.container).not.toContainElement(reading)
  expect(within(reading).getByText('codingAgent.diagnostic.reasons.history_store_unavailable')).toBeVisible()
  expect(within(reading).queryByRole('button', { name: 'codingAgent.diagnostic.copy' })).not.toBeInTheDocument()
  await user.click(within(reading).getByRole('button', { name: 'codingAgent.diagnostic.details' }))
  await user.click(within(reading).getByRole('button', { name: 'codingAgent.diagnostic.copy' }))
  expect(writeClipboardText).toHaveBeenCalledWith('operation=history\nstage=query\nreason=history_store_unavailable\nrpc_method=thread/turns/list\nrpc_code=-32601')
  await user.click(screen.getByRole('button', { name: 'codingAgent.diagnostic.retryRead' }))
  await waitFor(() => expect(screen.queryByText('codingAgent.diagnostic.operations.history')).not.toBeInTheDocument())
  expect(api.history).toHaveBeenCalledTimes(2)
  expect(api.snapshot).toHaveBeenCalledTimes(1)
  expect(api.models).toHaveBeenCalledTimes(1)

  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, 'Retained draft')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  const pending = (await screen.findByRole('button', { name: 'codingAgent.checkOperation' })).closest<HTMLElement>('[role="alert"]')!
  expect(pending.closest('.ant-notification-topRight')).toBeInTheDocument()
  await user.click(within(pending).getByRole('button', { name: 'app.close' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'codingAgent.checkOperation' })).not.toBeInTheDocument())
  await user.click(screen.getByRole('button', { name: 'codingAgent.diagnostic.receipts' }))
  await user.click(await screen.findByRole('menuitem', { name: 'codingAgent.diagnostic.pending' }))
  const check = await screen.findByRole('button', { name: 'codingAgent.checkOperation' })
  await user.click(check)
  await screen.findByText('codingAgent.diagnostic.checkFailed')
  expect(input).toHaveValue('Retained draft')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  expect(api.command).toHaveBeenCalledTimes(1)
  expect(input).toHaveValue('Retained draft')
  api.operation.mockResolvedValueOnce({
    ...scope, id: submitted!.operation_id, session_id: session.id, action: 'send', state: 'failed', error: 'Authoritative failure',
  })
  await user.click(screen.getByRole('button', { name: 'codingAgent.checkOperation' }))
  expect(await screen.findByText('Authoritative failure')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'codingAgent.checkOperation' })).not.toBeInTheDocument()
  expect(api.command).toHaveBeenCalledTimes(1)
  expect(api.operation.mock.calls.map(call => call[1])).toEqual(Array(3).fill(submitted!.operation_id))
  workspace.rerender(view(false))
  await waitFor(() => expect(screen.queryByText('Authoritative failure')).not.toBeInTheDocument())
})
