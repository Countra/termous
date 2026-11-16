import { ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentQueuePage } from '#common/coding-agent'
import { CodingAgentDetails } from './CodingAgentDetails'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

test('刷新队列后丢弃旧分页回执，重复点击只发出一次分页请求', async () => {
  let finish!: (page: CodingAgentQueuePage) => void
  const api = { queue: vi.fn().mockResolvedValueOnce({ items: [], next_cursor: 'old-cursor' }).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve })).mockResolvedValue({ items: [] }) }
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentDetails api={api as unknown as CodingAgentGateway} scope={{ source_id: 'source', generation: 'one' }} session={{ id: 'session', title: '', preview: '', directory: '/fixture', created_at: 1, updated_at: 1, status: 'idle', loaded: true }} version={1} command={vi.fn()} onError={vi.fn()} /></ConfigProvider>)
  const more = await screen.findByRole('button', { name: 'codingAgent.more' })
  fireEvent.click(more)
  fireEvent.click(more)
  expect(api.queue).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.refresh' }))
  await waitFor(() => expect(api.queue).toHaveBeenCalledTimes(3))
  await act(async () => finish({ items: [{ id: 'old', text: 'stale queued input', status: 'queued', editable: true }] }))
  expect(screen.queryByText('stale queued input')).not.toBeInTheDocument()
})

test('队列编辑失败保留输入并展示错误，重试成功后才关闭', async () => {
  const api = { queue: vi.fn().mockResolvedValue({ items: [{ id: 'queued', text: 'input to edit', status: 'queued', editable: true }] }) }
  const command = vi.fn().mockRejectedValueOnce(new Error('update failed')).mockResolvedValue(undefined), onError = vi.fn()
  render(<ConfigProvider theme={{ token: { motion: false } }}><CodingAgentDetails api={api as unknown as CodingAgentGateway} scope={{ source_id: 'source', generation: 'one' }} session={{ id: 'session', title: '', preview: '', directory: '/fixture', created_at: 1, updated_at: 1, status: 'idle', loaded: true }} version={1} command={command} onError={onError} /></ConfigProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.edit' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'edited input' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
  await waitFor(() => expect(onError).toHaveBeenCalledWith('update failed'))
  expect(within(dialog).getByRole('textbox')).toHaveValue('edited input')
  fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(command).toHaveBeenLastCalledWith('queue-update', { queue_id: 'queued', input: { text: 'edited input' } })
})
