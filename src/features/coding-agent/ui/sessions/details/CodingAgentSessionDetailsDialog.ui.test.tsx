import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CodingAgentCatalogEntry, CodingAgentSession } from '#common/coding-agent'
import type { CodingAgentGateway } from '#entities/coding-agent'
import { writeClipboardText } from '#shared/clipboard'
import { CodingAgentSessionDetailsDialog } from './CodingAgentSessionDetailsDialog'

vi.mock('react-i18next', () => ({ useTranslation: () => ({
  i18n: { language: 'en-US' }, t: (key: string, options?: { name?: string; defaultValue?: string }) => options?.name ? `${key}:${options.name}` : key,
}) }))
vi.mock('#shared/clipboard', () => ({ writeClipboardText: vi.fn().mockResolvedValue(undefined) }))
const connection = { source_id: 'source', generation: 'one', state: 'connected', version: '0.169.0', capabilities: {} }
const session: CodingAgentSession = {
  id: 'native-session-id', tree_id: 'native-tree-id', title: 'Detailed session', directory: 'D:\\project with spaces', preview: '', loaded: true,
  status: 'inProgress', created_at: 1700000000, updated_at: 1700000100, turn_id: 'native-turn-id',
  execution_settings: { model: 'native-model', effort: 'high', mode: 'plan', access: { profile: ':workspace', sandbox: 'workspace-write', approval: 'on-request', reviewer: 'user', preset: 'ask' } },
  usage: { input_tokens: 0, output_tokens: 5, cached_input_tokens: null, total_tokens: 5, context_window: 258000 },
}
const catalog = vi.fn<CodingAgentGateway['catalog']>()
const api = { catalog } as unknown as CodingAgentGateway

test('会话概览展示原生身份、参数、日期和用量，缺失值与零值正确区分，支持复制关键字段', async () => {
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionDetailsDialog api={api} session={session} connection={connection} loading={false} error="" refresh={vi.fn()} close={vi.fn()} /></App></ConfigProvider>)
  const dialog = screen.getByRole('dialog', { name: 'codingAgent.details' })
  await waitFor(() => expect(dialog).toBeVisible())
  const property = (key: string) => within(within(dialog).getByText(`codingAgent.${key}`).parentElement!)
  expect(property('sessionId').getByText(session.id)).toBeVisible()
  expect(property('directory').getByText(session.directory)).toBeVisible()
  expect(property('createdAt').getByText(/2023/)).toBeVisible()
  expect(property('turnId').getByText('native-turn-id')).toBeVisible()
  expect(property('model').getByText('native-model')).toBeVisible()
  expect(property('reviewer').getByText('codingAgent.reviewer_user')).toBeVisible()
  expect(property('input').getByText('0')).toBeVisible()
  expect(property('inputAllowed').getByText('codingAgent.unknown')).toBeVisible()
  expect(property('cachedInput').getByText('codingAgent.unknown')).toBeVisible()
  expect(property('contextWindow').getByText('258.00K')).toHaveAttribute('title', '258,000')
  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.copyProperty:codingAgent.sessionId' }))
  expect(writeClipboardText).toHaveBeenCalledExactlyOnceWith('native-session-id')
  expect(await screen.findByText('codingAgent.copied')).toBeVisible()
  vi.mocked(writeClipboardText).mockRejectedValueOnce(new Error('clipboard denied'))
  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.copyProperty:codingAgent.directory' }))
  expect(await screen.findByText('clipboard denied')).toBeVisible()
})

test('读取失败保留属性并允许局部重试，离线禁止刷新但仍可关闭', async () => {
  const refresh = vi.fn(), close = vi.fn()
  const props = { api, session, connection, loading: false, error: 'read failed', refresh, close }
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionDetailsDialog {...props} /></App></ConfigProvider>)
  await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible())
  expect(screen.getByRole('alert')).toHaveTextContent('read failed')
  expect(screen.getByText(session.id)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.retry' }))
  expect(refresh).toHaveBeenCalledOnce()
  view.rerender(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionDetailsDialog {...props} connection={{ ...connection, state: 'disconnected' }} /></App></ConfigProvider>)
  expect(screen.getByRole('button', { name: 'codingAgent.refresh' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'codingAgent.retry' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.close' }))
  expect(close).toHaveBeenCalledOnce()
})

test('按标签读取目录，切换时取消旧请求并仅刷新当前目录', async () => {
  let finishSkills!: (entries: CodingAgentCatalogEntry[]) => void
  const mcp = { id: 'example', name: 'Example MCP', description: '', enabled: true, status: 'notLoggedIn' }
  catalog.mockReset().mockImplementationOnce(() => new Promise(resolve => { finishSkills = resolve })).mockResolvedValue([mcp])
  const refresh = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionDetailsDialog api={api}
    session={session} connection={connection} loading={false} error="" refresh={refresh} close={vi.fn()} /></App></ConfigProvider>)
  const dialog = within(await screen.findByRole('dialog', { name: 'codingAgent.details' }))
  await waitFor(() => expect(dialog.getByRole('tab', { name: 'codingAgent.sessionOverview' })).toBeVisible())
  expect(catalog).not.toHaveBeenCalled()
  const scope = { source_id: connection.source_id, generation: connection.generation }
  fireEvent.click(dialog.getByRole('tab', { name: 'codingAgent.skills' }))
  expect(catalog).toHaveBeenNthCalledWith(1, scope, 'skills', session.directory, expect.any(AbortSignal), session.id)
  const staleSignal = catalog.mock.calls[0][3]
  fireEvent.click(dialog.getByRole('tab', { name: 'codingAgent.mcp' }))
  expect(staleSignal?.aborted).toBe(true)
  expect(catalog).toHaveBeenNthCalledWith(2, scope, 'mcp', session.id, expect.any(AbortSignal), session.id)
  await waitFor(() => expect(dialog.getByText(mcp.name)).toBeVisible())
  expect(dialog.getByText('codingAgent.mcpAuthSignedOut')).toBeVisible()
  await act(async () => finishSkills([{ id: 'stale', name: 'Stale skill', description: '', enabled: true }]))
  expect(dialog.queryByText('Stale skill')).not.toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: 'codingAgent.refresh' }))
  expect(catalog).toHaveBeenNthCalledWith(3, scope, 'mcp', session.id, expect.any(AbortSignal), session.id)
  expect(refresh).not.toHaveBeenCalled()
  await dialog.findByText(mcp.name)
})

test('历史会话可查看工作目录的 Skills，MCP 等待会话继续', async () => {
  catalog.mockReset().mockResolvedValue([{ id: 'read', name: 'Read skill', description: 'Reads the project', enabled: false }])
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionDetailsDialog api={api}
    initialTab="mcp" session={{ ...session, loaded: false }} connection={connection} loading={false} error="" refresh={vi.fn()} close={vi.fn()} /></App></ConfigProvider>)
  const dialog = within(await screen.findByRole('dialog', { name: 'codingAgent.details' }))
  await waitFor(() => expect(dialog.getByRole('tab', { name: 'codingAgent.mcp' })).toBeVisible())
  expect(dialog.getByRole('status')).toHaveTextContent('codingAgent.sessionMcpNeedsResume')
  expect(dialog.getByRole('button', { name: 'codingAgent.refresh' })).toBeDisabled()
  expect(catalog).not.toHaveBeenCalled()
  fireEvent.click(dialog.getByRole('tab', { name: 'codingAgent.skills' }))
  await waitFor(() => expect(dialog.getByText('Read skill')).toBeVisible())
  expect(dialog.getByText('codingAgent.skillDisabled')).toBeVisible()
  expect(catalog).toHaveBeenCalledExactlyOnceWith({ source_id: connection.source_id, generation: connection.generation }, 'skills', session.directory, expect.any(AbortSignal), session.id)
})
