import { App, ConfigProvider } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { TermousApiError } from '#shared/api'
import type { CodingAgentGateway } from '#entities/coding-agent'
import type { CodingAgentEvent, CodingAgentExecutionSettings } from '#common/coding-agent'
import { CodingAgentWorkspace } from './CodingAgentWorkspace'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { defaultValue?: string }) => key.startsWith('codingAgent.effort_') ? options?.defaultValue ?? key : key }) }))

function fixture(executionSettings?: CodingAgentExecutionSettings, supportsPersistent?: boolean) {
  const scope = { source_id: 'source', generation: 'one' }
  const sessions = ['Alpha', 'Beta'].map((title) => ({ id: title, title, preview: '', directory: '/fixture', status: 'idle', loaded: true, created_at: 1, updated_at: 1, execution_settings: title === 'Alpha' ? executionSettings : undefined }))
  let finish!: () => void
  let event: (value: CodingAgentEvent) => void = () => undefined
  const api = {
    snapshot: vi.fn().mockResolvedValue({ connection: { ...scope, state: 'connected', capabilities: { plan: { implemented: true, available: true } } }, sequence: 1, sessions, interactions: [], closing: false }),
    settingsContext: vi.fn().mockResolvedValue({ permissions: [], presets: [], context: {}, compact_scope: '', warnings: [], approval_policies: [], reviewers: [] }),
    settings: vi.fn().mockResolvedValue({ revision: 1, value: { installation_id: '', executable: '', recent_directories: [] } }),
    subscribe: vi.fn((next) => { event = next; return () => undefined }),
    sessions: vi.fn().mockResolvedValue({ items: sessions }),
    session: vi.fn(async (_scope, id) => sessions.find((s) => s.id === id)),
    history: vi.fn().mockResolvedValue({ items: [], mode: 'items', truncated: false }),
    models: vi.fn().mockResolvedValue([{ id: 'native', name: 'Native model', efforts: ['low', 'high'], default_effort: 'low', default: true, supports_persistent: supportsPersistent }]), catalog: vi.fn().mockResolvedValue([]), queue: vi.fn().mockResolvedValue({ items: [] }),
    upload: vi.fn(), operation: vi.fn(),
    answer: vi.fn().mockResolvedValue(undefined),
    command: vi.fn(() => new Promise((resolve) => { finish = () => resolve({ operation: { state: 'completed' } }) })),
  }
  const element = <ConfigProvider theme={{ token: { motion: false } }}><App><CodingAgentWorkspace api={api as unknown as CodingAgentGateway} target={{ source_id: 'source', session_id: 'Alpha' }} /></App></ConfigProvider>
  const view = render(element)
  return { api, view, element, finish: () => finish(), event: (value: CodingAgentEvent) => event(value) }
}

test('持续执行附任务只提交一次，携带当前摘要并保留 Goal', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high', settings_digest: 'revision' }, true)
  await screen.findByText('Native model · high')
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  fireEvent.change(input, { target: { value: '/persistent inspect' } })
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledExactlyOnceWith('send', 'Alpha', expect.objectContaining({
    input: expect.objectContaining({ text: 'inspect' }), options: { model: 'native', effort: 'persistent' }, expected_settings_digest: 'revision',
  })))
  await act(async () => f.finish())
  expect(input).toHaveValue('')
})

test('不可用的持续执行命令不作为原文发送，保留完整输入', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  await screen.findByText('Native model · high')
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  fireEvent.change(input, { target: { value: '/persistent inspect' } })
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  expect(input).toHaveValue('/persistent inspect')
  expect(f.api.command).not.toHaveBeenCalled()
})

test('快捷命令在主机拒绝旧摘要后保留任务，再次发送前确认新强度', async () => {
  const f = fixture({ model: 'native', effort: 'high', settings_digest: 'first' }, true)
  await screen.findByText('Native model · high')
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  const [session] = (await f.api.snapshot()).sessions
  f.api.session.mockResolvedValue({ ...session, execution_settings: { model: 'native', effort: 'low', settings_digest: 'second' } })
  f.api.command.mockRejectedValueOnce(new TermousApiError('stale', 'CODING_AGENT_ERROR', 409, { reason: 'settings_conflict' }))
  fireEvent.change(input, { target: { value: '/persistent inspect' } })
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await screen.findByText('Native model · low')
  expect(input).toHaveValue('/persistent inspect')
  fireEvent.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  const mine = await screen.findByRole('button', { name: 'codingAgent.reasoningUseMine' })
  expect(f.api.command).toHaveBeenCalledTimes(1)
  fireEvent.click(mine)
  await waitFor(() => expect(f.api.command).toHaveBeenLastCalledWith('send', 'Alpha', expect.objectContaining({
    input: expect.objectContaining({ text: 'inspect' }), expected_settings_digest: 'second',
  })))
  await act(async () => f.finish())
  expect(input).toHaveValue('')
})

test('模型与强度来自原生设置，普通发送不覆盖参数', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high', mode: 'default', sandbox: 'workspace-write', approval: 'custom' })
  expect(await screen.findByText('Native model · high')).toBeVisible()
  expect(screen.queryByRole('combobox', { name: 'codingAgent.mode' })).not.toBeInTheDocument()
  expect(screen.getByText('codingAgent.preset_unknown')).toBeVisible()
  await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'use current settings')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ options: {} })))
  await act(async () => f.finish())
  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  expect(screen.queryByText('Native model · high')).not.toBeInTheDocument()
})

test('Enter 发送，Shift+Enter 在光标处换行，输入法确认不触发发送', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, 'first line')
  await user.keyboard('{Shift>}{Enter}{/Shift}')
  await user.type(input, 'second line')
  expect(input).toHaveValue('first line\nsecond line')
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(f.api.command).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  expect(f.api.command).toHaveBeenCalledExactlyOnceWith('send', 'Alpha', expect.objectContaining({ input: expect.objectContaining({ text: 'first line\nsecond line' }) }))
  await act(async () => f.finish())
  expect(input).toHaveValue('')
})

test('选择普通文件和目录可在输入区打开，并且随消息提交本机路径', async () => {
  const user = userEvent.setup()
  const openReference = vi.fn().mockResolvedValue({ ok: true })
  const pickDirectory = vi.fn().mockResolvedValue(['/fixture/assets'])
  vi.stubGlobal('termous', { files: { pickDirectory }, codingAgentFiles: {
    pathForFile: () => '/fixture/report.pdf', openReference,
  } })
  try {
    const f = fixture()
    await screen.findByPlaceholderText('codingAgent.placeholder')
    await user.upload(f.view.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(['fixture'], 'report.pdf', { type: 'application/pdf' }))
    await user.click(await screen.findByRole('button', { name: 'report.pdf' }))
    expect(openReference).toHaveBeenCalledWith('open', '/fixture/report.pdf')
    await user.click(screen.getByRole('button', { name: 'codingAgent.addContent' }))
    const attachmentMenu = within(await screen.findByRole('menu'))
    expect(attachmentMenu.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['codingAgent.addFiles', 'codingAgent.addFolder'])
    await user.click(attachmentMenu.getByRole('menuitem', { name: 'codingAgent.addFolder' }))
    await user.click(await screen.findByRole('button', { name: 'assets' }))
    expect(openReference).toHaveBeenCalledWith('folder', '/fixture/assets')
    await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
    expect(f.api.upload).not.toHaveBeenCalled()
    expect(f.api.command).toHaveBeenCalledExactlyOnceWith('send', 'Alpha', expect.objectContaining({ input: expect.objectContaining({
      file_refs: [{ path: '/fixture/report.pdf', kind: 'file' }, { path: '/fixture/assets', kind: 'directory' }],
    }) }))
    await act(async () => f.finish())
    expect(screen.queryByRole('button', { name: 'report.pdf' })).not.toBeInTheDocument()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('一起选择两张图片和启动日志时，消息保留两张原图及独立的文本附件', async () => {
  const user = userEvent.setup()
  vi.stubGlobal('termous', { codingAgentFiles: { pathForFile: () => '/fixture/startup log.txt' } })
  try {
    const f = fixture()
    await screen.findByPlaceholderText('codingAgent.placeholder')
    const bytes = 'Virtual disk mounted.\nFile open failed: error 3.'
    const images = ['one', 'two'].map(id => new File([id], `${id}.png`, { type: 'image/png' }))
    for (const [index, id] of ['one', 'two'].entries()) {
      f.api.upload.mockResolvedValueOnce({ id, name: images[index].name, source_id: 'source', mime: 'image/png', size: 3, state: 'retained' })
    }
    await user.upload(f.view.container.querySelector<HTMLInputElement>('input[type="file"]')!, [
      images[0], new File([bytes], 'startup log.txt', { type: 'text/plain' }), images[1],
    ])
    expect(await screen.findByRole('button', { name: 'startup log.txt' })).toBeVisible()
    await user.type(screen.getByPlaceholderText('codingAgent.placeholder'), 'Identify the three attachments.{Enter}')
    expect(f.api.command).toHaveBeenCalledExactlyOnceWith('send', 'Alpha', expect.objectContaining({ input: {
      text: 'Identify the three attachments.', resource_ids: ['one', 'two'], skill_ids: [],
      file_refs: [{ path: '/fixture/startup log.txt', kind: 'file', text: { content: bytes, truncated: false } }],
    } }))
    await act(async () => f.finish())
  } finally {
    vi.unstubAllGlobals()
  }
})

test('执行时同一主按钮随草稿切换发送与停止，停止期间保留新草稿', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  const primary = screen.getByRole('button', { name: 'codingAgent.send' })
  await user.type(input, 'begin task{Enter}')
  expect(primary).toHaveAccessibleName('codingAgent.sending')
  expect(primary).toHaveAttribute('aria-busy', 'true')
  expect(primary).toBeDisabled()
  expect(primary.querySelector('svg')).toHaveClass('lucide-arrow-up')

  let finishStop!: (result: { operation: { state: string } }) => void
  f.api.command.mockImplementationOnce(() => new Promise(resolve => { finishStop = resolve }))
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'active-turn' }
  // 发送回执会触发会话重读，模拟服务端此时仍在执行同一轮次。
  const active = { ...(await f.api.snapshot()).sessions[0], status: 'inProgress', turn_id: scope.turn_id }
  f.api.session.mockResolvedValueOnce(active)
  act(() => f.event({ ...scope, type: 'turn', sequence: 2, status: 'inProgress' }))
  expect(primary).toBeDisabled()
  expect(input).toHaveValue('begin task')
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  await act(async () => f.finish())
  expect(input).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'codingAgent.stop' })).toBe(primary)
  expect(primary.querySelectorAll('svg')).toHaveLength(1)
  expect(primary.querySelector('svg')).toHaveClass('lucide-square')
  expect(screen.queryByRole('button', { name: 'codingAgent.send' })).not.toBeInTheDocument()
  fireEvent.change(input, { target: { value: 'another instruction' } })
  expect(screen.getByRole('button', { name: 'codingAgent.queue' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBe(primary)
  expect(primary).toHaveAttribute('aria-keyshortcuts', 'Enter')
  expect(primary.querySelector('svg')).toHaveClass('lucide-arrow-up')
  expect(screen.queryByRole('button', { name: 'codingAgent.stop' })).not.toBeInTheDocument()
  fireEvent.change(input, { target: { value: '  ' } })
  expect(screen.getByRole('button', { name: 'codingAgent.stop' })).toBe(primary)
  await user.click(primary)
  fireEvent.change(input, { target: { value: 'keep this draft' } })
  expect(primary).toHaveAccessibleName('codingAgent.stopping')
  expect(primary).toBeDisabled()
  expect(primary.querySelector('svg')).toHaveClass('lucide-square')
  fireEvent.click(primary)
  expect(f.api.command).toHaveBeenCalledTimes(2)
  expect(f.api.command).toHaveBeenLastCalledWith('interrupt', 'Alpha', expect.objectContaining({ turn_id: 'active-turn' }))

  act(() => f.event({ ...scope, type: 'turn', sequence: 3, status: 'interrupted' }))
  await act(async () => {
    finishStop({ operation: { state: 'completed' } })
  })
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBe(primary)
  expect(primary).toBeEnabled()
  expect(input).toHaveValue('keep this draft')
})

test('只有活跃轮次允许入队，轮次结束后立即收起入口且保留未发草稿', async () => {
  const f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'active-turn' }
  act(() => f.event({ ...scope, type: 'turn', sequence: 2, status: 'inProgress' }))
  fireEvent.change(input, { target: { value: 'do this later' } })
  expect(await screen.findByRole('button', { name: 'codingAgent.queue' })).toBeEnabled()
  act(() => f.event({ ...scope, type: 'turn', sequence: 3, status: 'completed' }))
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(f.api.command).not.toHaveBeenCalled()
  expect(input).toHaveValue('do this later')
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBeEnabled()
})

test('切换会话和重新进入工作区后，同一轮次仍等待已有停止请求', async () => {
  const user = userEvent.setup(), f = fixture()
  await screen.findByPlaceholderText('codingAgent.placeholder')
  const alpha = (await f.api.session({}, 'Alpha'))!
  const beta = (await f.api.session({}, 'Beta'))!
  const active = { ...alpha, status: 'inProgress', turn_id: 'active-turn' }
  const snapshot = await f.api.snapshot()
  f.api.snapshot.mockResolvedValue({ ...snapshot, sequence: 2, sessions: [active, beta] })
  f.api.session.mockImplementation(async (_scope, id) => id === 'Alpha' ? active : beta)
  act(() => f.event({ ...snapshot.connection, type: 'turn', sequence: 2, session_id: alpha.id, turn_id: active.turn_id, status: 'inProgress' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.stop' }))
  expect(screen.getByRole('button', { name: 'codingAgent.stopping' })).toBeDisabled()

  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  fireEvent.change(screen.getByPlaceholderText('codingAgent.placeholder'), { target: { value: 'A different session' } })
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: /^Alpha/ }))
  expect(await screen.findByRole('button', { name: 'codingAgent.stopping' })).toBeDisabled()

  f.view.unmount()
  render(f.element)
  expect(await screen.findByRole('button', { name: 'codingAgent.stopping' })).toBeDisabled()
  const input = screen.getByPlaceholderText('codingAgent.placeholder')
  fireEvent.change(input, { target: { value: 'Keep this during stop' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(input).toHaveValue('Keep this during stop')
  expect(f.api.command).toHaveBeenCalledTimes(1)

  await act(async () => f.finish())
  expect(await screen.findByRole('button', { name: 'codingAgent.send' })).toBeEnabled()
  expect(input).toHaveValue('Keep this during stop')
})

test('发送等待原生状态时立即显示 Thinking，并且不会跨会话或在轮次结束后残留', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  const thinking = () => screen.queryByText('codingAgent.thinking')
  expect(thinking()).toBeNull()
  await user.type(input, 'start working{Enter}')
  expect(thinking()).toBeVisible()
  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  expect(thinking()).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Alpha/ }))
  expect(thinking()).toBeVisible()

  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'turn' }
  act(() => f.event({ ...scope, type: 'turn', sequence: 2, status: 'inProgress' }))
  expect(thinking()).toBeVisible()
  act(() => f.event({ ...scope, type: 'interaction', sequence: 3, interaction: { id: 'approval', session_id: 'Alpha', turn_id: 'turn', kind: 'approval', title: 'Approve file change', blocking: true, state: 'pending', questions: [], decisions: ['accept'], supported: true } }))
  expect(screen.getByRole('region', { name: 'codingAgent.waiting' })).toBeVisible()
  expect(thinking()).toBeNull()
  act(() => f.event({ ...scope, type: 'interaction-resolved', sequence: 4, interaction_id: 'approval' }))
  expect(thinking()).toBeVisible()
  act(() => f.event({ ...scope, type: 'turn', sequence: 5, status: 'interrupted' }))
  expect(thinking()).toBeNull()
  await act(async () => f.finish())
  expect(thinking()).toBeNull()
})

test('发送失败后收起 Thinking 并保留待发送草稿', async () => {
  const user = userEvent.setup(), f = fixture()
  let reject!: (error: Error) => void
  f.api.command.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail }))
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, 'save this draft{Enter}')
  expect(screen.getByText('codingAgent.thinking')).toBeVisible()
  await act(async () => reject(new TermousApiError('Invalid request', 'INVALID_REQUEST', 400)))
  expect(screen.queryByText('codingAgent.thinking')).toBeNull()
  expect(input).toHaveValue('save this draft')
})

test('活动轮次中 Enter 补充至当前轮次', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  act(() => f.event({ type: 'turn', source_id: 'source', generation: 'one', sequence: 2, session_id: 'Alpha', turn_id: 'active-turn', status: 'inProgress' }))
  await user.type(input, 'continue this turn{Enter}')
  expect(f.api.command).toHaveBeenCalledExactlyOnceWith('steer', 'Alpha', expect.objectContaining({ turn_id: 'active-turn', input: expect.objectContaining({ text: 'continue this turn' }) }))
  await act(async () => f.finish())
})

test('/plan 带正文只发送一次，沿用目录外原生模型与强度', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'custom-provider-model', effort: 'high' })
  await user.type(await screen.findByPlaceholderText('codingAgent.placeholder'), '/plan make a plan')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ input: { text: 'make a plan', resource_ids: [], skill_ids: [] }, options: { mode: 'plan', model: 'custom-provider-model', effort: 'high' } })))
  await act(async () => f.finish())
  expect(f.api.command).toHaveBeenCalledTimes(1)
})

test('/plan 单独使用只更新设置，保留图片与等待期间的新草稿', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  f.api.upload.mockResolvedValueOnce({ id: 'image', name: 'one.png', source_id: 'source', mime: 'image/png', size: 1, state: 'retained' })
  await user.upload(f.view.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(['x'], 'one.png', { type: 'image/png' }))
  await user.type(input, '/plan')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('settings', 'Alpha', expect.objectContaining({ options: { mode: 'plan', model: 'native', effort: 'high' } })))
  await user.clear(input); await user.type(input, 'next draft')
  await act(async () => f.finish())
  expect(input).toHaveValue('next draft')
  expect(screen.getByText('one.png')).toBeVisible()
})

test('在正文中间选中 Plan 只移除命令并恢复光标', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  const input = await screen.findByPlaceholderText<HTMLTextAreaElement>('codingAgent.placeholder')
  await user.type(input, 'Review first and second')
  input.setSelectionRange(13, 13)
  await user.keyboard('/pl')
  expect(await screen.findByRole('option', { name: /\/plan/ })).toBeVisible()
  await user.keyboard('{Enter}')
  expect(f.api.command).toHaveBeenCalledExactlyOnceWith('settings', 'Alpha', expect.objectContaining({ options: { mode: 'plan', model: 'native', effort: 'high' } }))
  await act(async () => f.finish())
  expect(input).toHaveValue('Review first and second')
  expect(input.selectionStart).toBe(13)
})

test('@ 只列出启用的 Skill，回车关联文件，消息携带原生 Skill ID', async () => {
  const user = userEvent.setup()
  const openReference = vi.fn().mockResolvedValue({ ok: true })
  vi.stubGlobal('termous', { codingAgentFiles: { openReference } })
  try {
    const f = fixture()
    f.api.catalog.mockResolvedValue([
      { id: 'play', name: 'Playwright CLI', description: 'Browser testing', path: '/fixture/playwright/SKILL.md', enabled: true },
      { id: 'other', name: 'Play disabled', description: '', enabled: false },
    ])
    const input = await screen.findByPlaceholderText<HTMLTextAreaElement>('codingAgent.placeholder')
    await user.type(input, 'Run the checks.')
    input.setSelectionRange(8, 8)
    await user.keyboard('@play')
    const option = await screen.findByRole('option', { name: /Playwright CLI/ })
    expect(option).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('option', { name: /Play disabled/ })).not.toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(f.api.command).not.toHaveBeenCalled()
    expect(input).toHaveValue('Run the checks.')
    expect(input.selectionStart).toBe(8)
    const chip = screen.getByRole('button', { name: 'Playwright CLI' })
    await user.click(chip)
    expect(openReference).toHaveBeenCalledExactlyOnceWith('open', '/fixture/playwright/SKILL.md')
    await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
    expect(f.api.command).toHaveBeenCalledExactlyOnceWith('send', 'Alpha', expect.objectContaining({
      input: expect.objectContaining({ text: 'Run the checks.', skill_ids: ['play'] }),
    }))
    await act(async () => f.finish())
    expect(chip).not.toBeInTheDocument()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('Skills 按需读取，目录返回前按 Enter 不会发送消息', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  expect(f.api.catalog).not.toHaveBeenCalled()
  let resolveCatalog!: (entries: { id: string; name: string; description: string; enabled: boolean }[]) => void
  f.api.catalog.mockImplementationOnce(() => new Promise(resolve => { resolveCatalog = resolve }))
  await user.type(input, 'Inspect @fixture{Enter}')
  expect(f.api.command).not.toHaveBeenCalled()
  expect(input).toHaveValue('Inspect @fixture')
  expect(screen.getByText('codingAgent.loading')).toBeVisible()
  await act(async () => resolveCatalog([{ id: 'fixture', name: 'Fixture', description: '', enabled: true }]))
  await user.keyboard('{Enter}')
  expect(input).toHaveValue('Inspect')
  expect(f.api.command).not.toHaveBeenCalled()
})

test('Skills 读取失败在候选处提示，重开候选可以重试', async () => {
  const user = userEvent.setup(), f = fixture()
  f.api.catalog.mockRejectedValueOnce(new Error('fixture catalog failed'))
  f.api.catalog.mockResolvedValueOnce([{ id: 'fixture', name: 'Fixture', description: '', enabled: true }])
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, '@')
  expect(await screen.findByText('codingAgent.skillSuggestionsFailed')).toBeVisible()
  expect(screen.queryByText('fixture catalog failed')).not.toBeInTheDocument()
  await user.keyboard('{Backspace}@')
  expect(await screen.findByRole('option', { name: 'Fixture' })).toBeVisible()
  expect(f.api.catalog).toHaveBeenCalledTimes(2)
})

test('输入法组词期间保留 Skill 查询，确认组词不会选择候选或发送', async () => {
  const user = userEvent.setup(), f = fixture()
  f.api.catalog.mockResolvedValue([{ id: 'fixture', name: '测试文档', description: '', enabled: true }])
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, '检查 @')
  fireEvent.input(input, { target: { value: '检查 @测试' }, data: '测试', inputType: 'insertCompositionText', isComposing: true })
  expect(await screen.findByRole('option', { name: '测试文档' })).toBeVisible()
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(input).toHaveValue('检查 @测试')
  await user.keyboard('{Enter}')
  expect(input).toHaveValue('检查')
  expect(f.api.command).not.toHaveBeenCalled()
})

test('选择原生强度独立提交，会话显示只接受原生确认', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  await screen.findByText('Native model · high')
  await waitFor(() => expect(screen.queryByText('codingAgent.loading')).not.toBeInTheDocument())
  const historyReads = f.api.history.mock.calls.length, directoryReads = f.api.sessions.mock.calls.length
  await user.click(screen.getByRole('button', { name: 'codingAgent.model' }))
  expect(screen.queryByRole('button', { name: 'ultra' })).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('slider', { name: 'codingAgent.effort' }), { target: { value: '0' } })
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('settings', 'Alpha', expect.objectContaining({ options: { effort: 'low' } })))
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).not.toHaveClass('ant-btn-loading')
  await act(async () => f.finish())
  expect(f.api.history).toHaveBeenCalledTimes(historyReads)
  expect(f.api.sessions).toHaveBeenCalledTimes(directoryReads)
  expect(screen.queryByText('codingAgent.loading')).not.toBeInTheDocument()
  expect(screen.getByText('Native model · high')).toBeVisible()
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 2, session_id: 'Alpha', execution_settings: { model: 'native', effort: 'low' } }))
  expect(screen.getByText('Native model · low')).toBeVisible()
})

test('再次选择当前模型保留已选推理强度，不重复提交原生设置', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  await user.click(await screen.findByRole('button', { name: 'codingAgent.model' }))
  await user.click(screen.getByRole('button', { name: 'codingAgent.selectModel' }))
  await user.click(screen.getByRole('button', { name: 'Native model' }))
  expect(f.api.command).not.toHaveBeenCalled()
  expect(screen.getByText('Native model · high')).toBeVisible()
})

test('未知命令保留草稿，明确选择普通消息后才发送', async () => {
  const user = userEvent.setup(), f = fixture()
  await user.type(await screen.findByPlaceholderText('codingAgent.placeholder'), '/unknown')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  expect(f.api.command).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.sendLiteral' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ input: expect.objectContaining({ text: '/unknown' }) })))
  await act(async () => f.finish())
})

test('任务已开始时，等待发送回执期间编辑的新草稿仅在回执后展开入队入口', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, 'first message')
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledTimes(1))
  const snapshot = await f.api.snapshot()
  const active = { ...snapshot.sessions[0], status: 'inProgress', turn_id: 'active-turn' }
  f.api.session.mockResolvedValueOnce(active)
  act(() => f.event({ ...snapshot.connection, type: 'turn', sequence: 2, session_id: active.id, turn_id: active.turn_id, status: active.status }))
  await user.clear(input)
  await user.type(input, 'new draft')
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  await act(async () => f.finish())
  expect(input).toHaveValue('new draft')
  expect(await screen.findByRole('button', { name: 'codingAgent.queue' })).toBeEnabled()
})

test('发送结果待确认时，任务开始事件不会让原消息变成可排队草稿', async () => {
  const f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha' }
  f.api.command.mockResolvedValueOnce({ operation: { ...scope, id: 'pending-send', action: 'send', state: 'submitted', created_at: 'now' } })
  fireEvent.change(input, { target: { value: 'sent once' } })
  await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
  act(() => f.event({ ...scope, type: 'turn', sequence: 2, turn_id: 'turn', status: 'inProgress' }))
  expect(input).toHaveValue('sent once')
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  fireEvent.change(input, { target: { value: 'next message' } })
  expect(await screen.findByRole('button', { name: 'codingAgent.queue' })).toBeEnabled()
})

test.each(['steer', 'queue-add'])('%s 未收到终态时阻止原稿重复发送和入队，核对完成后清理', async action => {
  const f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha' }
  const receipt = { ...scope, id: 'pending', action, state: 'submitted', created_at: 'now' }
  f.api.command.mockResolvedValueOnce({ operation: receipt })
  f.api.operation.mockResolvedValue({ ...receipt, state: 'completed' })
  act(() => f.event({ ...scope, type: 'turn', sequence: 2, turn_id: 'turn', status: 'inProgress' }))
  fireEvent.change(input, { target: { value: 'submit once' } })
  await screen.findByRole('button', { name: 'codingAgent.queue' })
  await act(async () => { fireEvent.keyDown(input, { key: 'Enter', ctrlKey: action === 'queue-add' }) })
  expect(f.api.command).toHaveBeenCalledExactlyOnceWith(action, 'Alpha', expect.anything())
  expect(screen.getByRole('button', { name: 'codingAgent.send' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'codingAgent.queue' })).not.toBeInTheDocument()
  fireEvent.keyDown(input, { key: 'Enter' })
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(f.api.command).toHaveBeenCalledTimes(1)
  expect(input).toHaveValue('submit once')
  fireEvent.click(await screen.findByRole('button', { name: 'codingAgent.checkOperation' }))
  await waitFor(() => expect(input).toHaveValue(''))
  expect(f.api.operation).toHaveBeenCalledWith(expect.anything(), receipt.id)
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
  expect(screen.getByRole('button', { name: 'codingAgent.sending' })).toBeDisabled()
  await act(async () => f.finish())
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('')
  expect(f.api.command).toHaveBeenCalledTimes(1)
})

test('批量图片上传部分失败时保留已经成功的图片', async () => {
  const user = userEvent.setup(), f = fixture()
  const image = { id: 'image', name: 'first.png', source_id: 'source', mime: 'image/png', size: 10, state: 'retained' }
  f.api.upload.mockResolvedValueOnce(image).mockRejectedValueOnce(new Error('second upload failed'))
    .mockResolvedValueOnce({ ...image, id: 'third', name: 'third.png' })
  await screen.findByPlaceholderText('codingAgent.placeholder')
  const picker = f.view.container.querySelector<HTMLInputElement>('input[type="file"]')!
  await user.upload(picker, ['first', 'second', 'third'].map(name => new File([name], `${name}.png`, { type: 'image/png' })))
  expect(await screen.findByText('second upload failed')).toBeVisible()
  expect(screen.getByRole('button', { name: 'third.png' })).toBeVisible()
  await user.click(screen.getByText('first.png'))
  const preview = await screen.findByRole('dialog', { name: 'first.png' })
  await waitFor(() => expect(preview).toBeVisible())
  await user.keyboard('{Escape}')
  await waitFor(() => expect(preview).not.toBeVisible())
  await user.click(screen.getByRole('button', { name: 'codingAgent.send' }))
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('send', 'Alpha', expect.objectContaining({ input: expect.objectContaining({ resource_ids: ['image', 'third'] }) })))
  await act(async () => f.finish())
})

test('Slash 菜单选中即执行，输入法确认不执行，Plan 等待原生确认后展示', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native', effort: 'high' })
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, '/pl')
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  expect(f.api.command).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(f.api.command).toHaveBeenCalledWith('settings', 'Alpha', expect.objectContaining({ options: { mode: 'plan', model: 'native', effort: 'high' } })))
  expect(screen.queryByRole('button', { name: 'codingAgent.planExit' })).not.toBeInTheDocument()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(f.api.command).toHaveBeenCalledTimes(1)
  await act(async () => f.finish())
  expect(input).toHaveValue('')
  act(() => f.event({ type: 'settings', source_id: 'source', generation: 'one', sequence: 2, session_id: 'Alpha', execution_settings: { mode: 'plan' } }))
  expect(screen.getByRole('button', { name: 'codingAgent.planExit' })).toHaveTextContent('Plan')
  expect(screen.getByPlaceholderText('codingAgent.planPlaceholder')).toBe(input)
  await user.click(screen.getByRole('button', { name: 'codingAgent.planExit' }))
  await waitFor(() => expect(f.api.command).toHaveBeenLastCalledWith('settings', 'Alpha', expect.objectContaining({ options: { mode: 'default', model: 'native', effort: 'high' } })))
  await act(async () => f.finish())
})

test('运行中的 Plan 命令保留正文并提示，选中失败保留命令草稿', async () => {
  const user = userEvent.setup(), f = fixture({ model: 'native' })
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  f.api.command.mockRejectedValueOnce(new TermousApiError('fixture failure', 'CODING_AGENT_CONFLICT', 409))
  await user.type(input, '/pl')
  await user.click(screen.getByRole('option', { name: /\/plan/ }))
  expect(await screen.findByText('fixture failure')).toBeVisible()
  expect(input).toHaveValue('/pl')
  expect(screen.queryByRole('button', { name: 'codingAgent.planExit' })).not.toBeInTheDocument()
  act(() => f.event({ type: 'turn', source_id: 'source', generation: 'one', sequence: 2, session_id: 'Alpha', turn_id: 'turn', status: 'inProgress' }))
  await user.clear(input); await user.type(input, '/plan keep my task')
  await user.keyboard('{Enter}')
  expect(await screen.findByText('codingAgent.commandIdleOnly')).toBeVisible()
  expect(input).toHaveValue('/plan keep my task')
  expect(f.api.command).toHaveBeenCalledTimes(1)
})

test('只有最新的原生方案完成后才出现确认，采用方案在同一轮切换到默认模式', async () => {
  const user = userEvent.setup(), f = fixture({ mode: 'plan', model: 'native', effort: 'high' })
  await user.type(await screen.findByPlaceholderText('codingAgent.planPlaceholder'), 'keep my draft')
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'plan-turn' }
  const plan = { id: 'plan', turn_id: scope.turn_id, kind: 'plan', text: '# Native proposal', status: 'completed' }
  const confirm = () => screen.queryByRole('button', { name: 'Yes, implement this plan' })
  act(() => {
    f.event({ ...scope, type: 'turn', sequence: 2, status: 'inProgress' })
    f.event({ ...scope, type: 'item', sequence: 3, item: plan })
  })
  expect(confirm()).not.toBeInTheDocument()
  f.api.history.mockResolvedValue({ items: [plan], turns: [{ id: scope.turn_id, status: 'completed' }], mode: 'items', truncated: false })
  act(() => f.event({ ...scope, type: 'turn', sequence: 4, status: 'completed' }))
  const button = await screen.findByRole('button', { name: 'Yes, implement this plan' })
  expect(screen.getByRole('heading', { name: 'Native proposal' })).toBeVisible()
  expect(screen.queryByPlaceholderText('codingAgent.planPlaceholder')).not.toBeInTheDocument()
  await user.dblClick(button)
  expect(f.api.command).toHaveBeenCalledExactlyOnceWith('send', 'Alpha', expect.objectContaining({
    input: { text: 'Please implement the plan.' }, options: { mode: 'default', model: 'native', effort: 'high' },
  }))
  await act(async () => f.finish())
  expect(confirm()).not.toBeInTheDocument()
  expect(screen.getByPlaceholderText('codingAgent.planPlaceholder')).toHaveValue('keep my draft')
})

test('方案补充在确认卡内编辑，Enter 仅发送可见文字并沿用 Plan，附件保留', async () => {
  const user = userEvent.setup(), f = fixture({ mode: 'plan', model: 'native' })
  await user.type(await screen.findByPlaceholderText('codingAgent.planPlaceholder'), '/compact 作为备选')
  f.api.upload.mockResolvedValueOnce({ id: 'image', name: 'one.png', source_id: 'source', mime: 'image/png', size: 1, state: 'retained' })
  await user.upload(f.view.container.querySelector<HTMLInputElement>('input[type="file"]')!, new File(['x'], 'one.png', { type: 'image/png' }))
  expect(await screen.findByText('one.png')).toBeVisible()
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'plan-turn' }
  const plan = { id: 'plan', turn_id: scope.turn_id, kind: 'plan', text: '# Native proposal', status: 'completed' }
  f.api.history.mockResolvedValue({ items: [plan], turns: [{ id: scope.turn_id, status: 'completed' }], mode: 'items', truncated: false })
  act(() => {
    f.event({ ...scope, type: 'turn', sequence: 2, status: 'inProgress' })
    f.event({ ...scope, type: 'item', sequence: 3, item: plan })
    f.event({ ...scope, type: 'turn', sequence: 4, status: 'completed' })
  })
  const input = await screen.findByRole('textbox', { name: 'codingAgent.refinePlan' })
  expect(input).toHaveValue('/compact 作为备选')
  expect(screen.queryByPlaceholderText('codingAgent.planPlaceholder')).not.toBeInTheDocument()
  await user.click(input)
  await user.keyboard('{End}{Shift>}{Enter}{/Shift}')
  await user.type(input, 'Use fewer dependencies')
  expect(input).toHaveValue('/compact 作为备选\nUse fewer dependencies')
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(f.api.command).not.toHaveBeenCalled()
  await user.keyboard('{Enter}{Enter}')
  expect(f.api.command).toHaveBeenCalledExactlyOnceWith('send', 'Alpha', expect.objectContaining({
    input: { text: '/compact 作为备选\nUse fewer dependencies' }, options: {},
  }))
  expect(input).toHaveAttribute('readonly')
  await act(async () => f.finish())
  expect(screen.queryByRole('textbox', { name: 'codingAgent.refinePlan' })).not.toBeInTheDocument()
  expect(screen.getByPlaceholderText('codingAgent.planPlaceholder')).toHaveValue('')
  expect(screen.getByText('one.png')).toBeVisible()
  await user.click(screen.getByRole('button', { name: /^Beta/ }))
  await user.click(screen.getByRole('button', { name: /^Alpha/ }))
  expect(screen.queryByRole('button', { name: 'Yes, implement this plan' })).not.toBeInTheDocument()
})

test('补充方案提交失败保留输入，关闭确认卡后文字留在会话草稿', async () => {
  const user = userEvent.setup(), f = fixture({ mode: 'plan', model: 'native' })
  await screen.findByPlaceholderText('codingAgent.planPlaceholder')
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'plan-turn' }
  const plan = { id: 'plan', turn_id: scope.turn_id, kind: 'plan', text: '# Native proposal', status: 'completed' }
  f.api.history.mockResolvedValue({ items: [plan], turns: [{ id: scope.turn_id, status: 'completed' }], mode: 'items', truncated: false })
  act(() => {
    f.event({ ...scope, type: 'turn', sequence: 2, status: 'inProgress' })
    f.event({ ...scope, type: 'item', sequence: 3, item: plan })
    f.event({ ...scope, type: 'turn', sequence: 4, status: 'completed' })
  })
  f.api.command.mockRejectedValueOnce(new TermousApiError('fixture failure', 'CODING_AGENT_CONFLICT', 409))
  const input = await screen.findByRole('textbox', { name: 'codingAgent.refinePlan' })
  const send = screen.getByRole('button', { name: 'codingAgent.send' })
  expect(send).toBeDisabled()
  await user.type(input, 'try a simpler design')
  await user.click(send)
  expect(await screen.findByText('fixture failure')).toBeVisible()
  expect(input).toHaveValue('try a simpler design')
  expect(send).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'codingAgent.close' }))
  const composer = screen.getByPlaceholderText('codingAgent.planPlaceholder')
  expect(composer).toHaveFocus()
  expect(composer).toHaveValue('try a simpler design')
  expect(f.api.command).toHaveBeenCalledTimes(1)
})

test('Plan 提问接管输入区，原生解决后恢复草稿', async () => {
  const user = userEvent.setup(), f = fixture({ mode: 'plan' })
  await user.type(await screen.findByPlaceholderText('codingAgent.planPlaceholder'), 'keep my draft')
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'turn' }
  act(() => f.event({ ...scope, type: 'interaction', sequence: 2, interaction: {
    id: 'question', session_id: 'Alpha', turn_id: 'turn', kind: 'questions', title: 'requestUserInput', blocking: true, state: 'pending', supported: true, decisions: ['submit'],
    questions: [{ id: 'choice', title: 'Approach', description: 'Which approach?', kind: 'string', required: true, is_secret: false, choices: [{ label: 'Reuse', value: 'reuse', description: 'Keep the current base' }] }],
  } }))
  expect(screen.getByRole('region', { name: 'Which approach?' })).toBeVisible()
  expect(screen.queryByPlaceholderText('codingAgent.planPlaceholder')).toBeNull()
  await user.click(screen.getByRole('button', { name: /Reuse/ }))
  expect(f.api.answer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ generation: 'one' }), 'question', 'submit', { choice: ['reuse'] }, 'Alpha', 'turn')
  expect(screen.getByText('codingAgent.submitted')).toBeVisible()
  expect(screen.queryByPlaceholderText('codingAgent.planPlaceholder')).toBeNull()
  act(() => f.event({ ...scope, type: 'interaction-resolved', sequence: 3, interaction_id: 'question' }))
  expect(await screen.findByPlaceholderText('codingAgent.planPlaceholder')).toHaveValue('keep my draft')
})

test('非阻塞提问收起后可继续输入，待答请求优先于已提交请求', async () => {
  const user = userEvent.setup(), f = fixture()
  const input = await screen.findByPlaceholderText('codingAgent.placeholder')
  await user.type(input, 'keep my draft')
  const scope = { source_id: 'source', generation: 'one', session_id: 'Alpha', turn_id: 'turn' }
  const question = { id: 'choice', title: 'Approach', kind: 'string', required: true, is_secret: false }
  const request = { id: 'first', session_id: 'Alpha', turn_id: 'turn', kind: 'questions', title: 'requestUserInput', blocking: false, state: 'pending', supported: true, decisions: ['submit'], questions: [question] }
  act(() => f.event({ ...scope, type: 'interaction', sequence: 2, interaction: request }))
  expect(screen.queryByPlaceholderText('codingAgent.placeholder')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'codingAgent.deferQuestion' }))
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('keep my draft')
  await user.click(screen.getByRole('button', { name: 'codingAgent.reopenQuestion' }))
  expect(screen.queryByPlaceholderText('codingAgent.placeholder')).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'codingAgent.skipQuestion' }))
  act(() => f.event({ ...scope, type: 'interaction', sequence: 3, interaction: { ...request, state: 'submitted' } }))
  expect(screen.getByPlaceholderText('codingAgent.placeholder')).toHaveValue('keep my draft')
  act(() => f.event({ ...scope, type: 'interaction', sequence: 4, interaction: { ...request, id: 'second', questions: [{ ...question, title: 'Follow-up' }] } }))
  expect(screen.getByRole('region', { name: 'Follow-up' })).toBeVisible()
  expect(screen.queryByPlaceholderText('codingAgent.placeholder')).not.toBeInTheDocument()
  expect(f.api.answer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ generation: 'one' }), 'first', 'submit', { choice: [] }, 'Alpha', 'turn')
})
