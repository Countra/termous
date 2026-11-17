import { App, ConfigProvider } from 'antd'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CodingAgentSession } from '#common/coding-agent'
import { writeClipboardText } from '#shared/clipboard'
import { CodingAgentSessionPropertiesDialog } from './CodingAgentSessionPropertiesDialog'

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

test('独立属性弹窗展示原生身份、参数、日期和用量，缺失值与零值正确区分，支持复制关键字段', async () => {
  render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionPropertiesDialog session={session} connection={connection} loading={false} error="" refresh={vi.fn()} close={vi.fn()} /></App></ConfigProvider>)
  const dialog = screen.getByRole('dialog', { name: 'codingAgent.properties' })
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
  expect(property('contextWindow').getByText('258,000')).toBeVisible()
  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.copyProperty:codingAgent.sessionId' }))
  expect(writeClipboardText).toHaveBeenCalledExactlyOnceWith('native-session-id')
  expect(await screen.findByText('codingAgent.copied')).toBeVisible()
  vi.mocked(writeClipboardText).mockRejectedValueOnce(new Error('clipboard denied'))
  fireEvent.click(within(dialog).getByRole('button', { name: 'codingAgent.copyProperty:codingAgent.directory' }))
  expect(await screen.findByText('clipboard denied')).toBeVisible()
})

test('读取失败保留属性并允许局部重试，离线禁止刷新但仍可关闭', async () => {
  const refresh = vi.fn(), close = vi.fn()
  const props = { session, connection, loading: false, error: 'read failed', refresh, close }
  const view = render(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionPropertiesDialog {...props} /></App></ConfigProvider>)
  await waitFor(() => expect(screen.getByRole('dialog')).toBeVisible())
  expect(screen.getByRole('alert')).toHaveTextContent('read failed')
  expect(screen.getByText(session.id)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.retry' }))
  expect(refresh).toHaveBeenCalledOnce()
  view.rerender(<ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentSessionPropertiesDialog {...props} connection={{ ...connection, state: 'disconnected' }} /></App></ConfigProvider>)
  expect(screen.getByRole('button', { name: 'codingAgent.refresh' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'codingAgent.retry' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.close' }))
  expect(close).toHaveBeenCalledOnce()
})
