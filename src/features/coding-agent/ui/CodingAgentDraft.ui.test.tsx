import { App, ConfigProvider } from 'antd'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentEvent, CodingAgentExecutionSettings } from '#common/coding-agent'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function fixture(executionSettings?: CodingAgentExecutionSettings) {
  const scope = { source_id: 'source', generation: 'one' }
  const sessions = ['Alpha', 'Beta'].map((title) => ({ id: title, title, preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 1, execution_settings: title === 'Alpha' ? executionSettings : undefined }))
  let finish!: () => void
  let event: (value: CodingAgentEvent) => void = () => undefined
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { ...scope, state: 'connected', capabilities: { plan: { implemented: true, available: true } } }, sequence: 1, sessions, interactions: [], closing: false }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    subscribe: vi.fn((next) => { event = next; return () => undefined }),
    sessions: vi.fn().mockResolvedValue({ items: sessions }),
    session: vi.fn(async (_scope, id) => sessions.find((s) => s.id === id)),
    history: vi.fn().mockResolvedValue({ items: [], mode: 'items', truncated: false }),
    models: vi.fn().mockResolvedValue([{ id: 'native', name: 'Native model', efforts: ['low', 'high'], default_effort: 'low', default: true }]), catalog: vi.fn().mockResolvedValue([]), queue: vi.fn().mockResolvedValue({ items: [] }),
    upload: vi.fn(),
    command: vi.fn(() => new Promise((resolve) => { finish = () => resolve({ operation: { state: 'completed' } }) })),
  }
  const element = <ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={{ source_id: 'source', session_id: 'Alpha' }} /></App></ConfigProvider>
  const view = render(element)
  return { api, view, element, finish: () => finish(), event: (value: CodingAgentEvent) => event(value) }
}

test('打开会话显示原生模型及执行参数，原样发送不覆盖原生配置', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high', mode: 'default', sandbox: 'workspace-write', approval: 'custom' })
  await screen.findByText('Native model')
  expect(screen.getByText('high')).toBeVisible()
  expect(screen.getByText('codingAgent.default')).toBeVisible()
  expect(screen.getByText('codingAgent.workspaceWrite')).toBeVisible()
  expect(screen.getByText('codingAgent.nativeCustom')).toBeVisible()
  await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'use current settings')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ options: {} })))
  await act(async () => f.finish())
  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  expect(screen.queryByText('high')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /^Alpha/ }))
  expect(await screen.findByText('high')).toBeVisible()
})

test('目录外原生模型仍显示，切换 Plan 自动使用会话模型及强度', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'custom-provider-model', effort: 'high', sandbox: 'external-sandbox', approval: 'custom' })
  expect(await screen.findByText('custom-provider-model')).toBeVisible()
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.mode' }))
  await user.click(await screen.findByText('Plan'))
  await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'make a plan')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ options: { mode: 'plan', model: 'custom-provider-model', effort: 'high' } })))
  await act(async () => f.finish())
})

test('未发送的参数修改不被原生事件覆盖，清除后恢复最新原生值', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  await screen.findByText('Native model')
  expect(f.view.container.querySelector('.ant-select-clear')).toBeNull()
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.effort' }))
  await user.click(screen.getByTitle('low'))
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 2, session_id: 'Alpha', execution_settings: { model: 'native', effort: 'high', mode: 'plan' } }))
  expect(screen.getByRole('combobox', { name: 'codingAgent.effort' }).parentElement).toHaveAttribute('title', 'low')
  expect(screen.getByText('Plan')).toBeVisible()
  await user.click(f.view.container.querySelector<HTMLElement>('.ant-select-clear')!)
  expect(screen.getByRole('combobox', { name: 'codingAgent.effort' }).parentElement).toHaveAttribute('title', 'high')
  await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'inherit again')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ options: { effort: undefined } })))
  await act(async () => f.finish())
})

test('参数发送成功后跟随原生后续变更，不再被已提交草稿遮住', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  await screen.findByText('Native model')
  await user.click(screen.getByRole('combobox', { name: 'codingAgent.effort' }))
  await user.click(screen.getByTitle('low'))
  await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'apply low')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledTimes(1))
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 2, session_id: 'Alpha', execution_settings: { model: 'native', effort: 'low' } }))
  await act(async () => f.finish())
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 3, session_id: 'Alpha', execution_settings: { model: 'native', effort: 'high' } }))
  expect(screen.getByRole('combobox', { name: 'codingAgent.effort' }).parentElement).toHaveAttribute('title', 'high')
  expect(f.view.container.querySelector('.ant-select-clear')).toBeNull()
})

test('发送回执不清空等待期间编辑的新草稿', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, 'first message')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledTimes(1))
  await user.clear(input)
  await user.type(input, 'new draft')
  await act(async () => f.finish())
  expect(input).toHaveValue('new draft')
})

test('切换会话期间发送成功仍清理原会话已提交草稿', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.type(await screen.findByPlaceholderText('codingAgent.placeholder'), 'sent once')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledTimes(1))
  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'beta draft')
  await act(async () => f.finish())
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('beta draft')
  await user.click(screen.getByRole('button', { name: /^Alpha/ }))
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('')
  expect(f.api.command).toHaveBeenCalledTimes(1)
})

test('整个页面卸载后仍保留发送状态，回执只清理已发送内容', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.type(await screen.findByPlaceholderText('codingAgent.placeholder'), 'sent once')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledTimes(1))
  f.view.unmount()
  render(f.element)
  expect(await screen.findByPlaceholderText('codingAgent.placeholder')).toHaveValue('sent once')
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBeDisabled()
  await act(async () => f.finish())
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('')
  expect(f.api.command).toHaveBeenCalledTimes(1)
})

test('批量图片上传部分失败时保留已经成功的图片', async () => {
  const user = userEvent.setup(), f = fixture()
  const image = { id: 'image', name: 'first.png', source_id: 'source', mime: 'image/png', size: 10, state: 'retained' }
  f.api.upload.mockResolvedValueOnce(image).mockRejectedValueOnce(new Error('second upload failed'))
  await screen.findByPlaceholderText('codingAgent.placeholder')
  const picker = f.view.container.querySelector<HTMLInputElement>('input[type="file"]')!
  await user.upload(picker, [new File(['first'], 'first.png', { type: 'image/png' }), new File(['second'], 'second.png', { type: 'image/png' })])
  expect(await screen.findByText('second upload failed')).toBeVisible()
  expect(screen.getByText('first.png')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ input: expect.objectContaining({ resource_ids: ['image'] }) })))
  await act(async () => f.finish())
})
