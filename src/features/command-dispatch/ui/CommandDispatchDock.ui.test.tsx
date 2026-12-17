import { App as AntdApp, ConfigProvider } from 'antd'
import { Terminal } from '@xterm/xterm'
import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { KeyboardEventHandler } from 'react'
import type { CommandDispatchTargetStatus, CommandDispatchTask } from '#entities/command-dispatch'
import type { Host } from '#entities/host'
import type { Session } from '#entities/session'
import { TermousApiError } from '#shared/api'

const runtime = vi.hoisted(() => ({
  api: {
    createExecutionContext: vi.fn(), closeExecutionContext: vi.fn(), executionContext: vi.fn(), listEnvironmentPresets: vi.fn(),
    environmentPreset: vi.fn(), createEnvironmentPreset: vi.fn(), updateEnvironmentPreset: vi.fn(), deleteEnvironmentPreset: vi.fn(),
    environmentCatalog: vi.fn(), templateBindings: vi.fn(), changeTemplateBindings: vi.fn(), createExecutionContexts: vi.fn(),
  },
  retireContext: (_id: string, close: () => void) => close(),
  start: vi.fn(),
  interruptTask: vi.fn(),
  interruptTarget: vi.fn(),
  selectTask: vi.fn(),
  truncated: false,
  output: new Uint8Array(),
  task: null as CommandDispatchTask | null,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'zh-CN' },
    t: (key: string, options?: { count?: number; code?: number; max?: number }) => {
      const value = options?.count ?? options?.code ?? options?.max
      return value === undefined ? key : `${key}:${value}`
    },
  }),
}))

vi.mock('../runtime/commandDispatchContext', () => ({
  useCommandDispatchRuntime: () => ({
    tasks: runtime.task ? [runtime.task] : [],
    state: {
      task: runtime.task,
      recovering: false,
      starting: false,
      interruptingTask: false,
      interruptingSessionIds: new Set(),
      errorCode: '',
      errorMessage: '',
    },
    ...runtime,
  }),
  useCommandDispatchTargetOutput: () => ({
    taskId: '',
    sessionId: '',
    revision: runtime.output.length ? 1 : 0,
    data: runtime.output,
    chunk: new Uint8Array(),
    resetRevision: 0,
    connected: false,
    ended: false,
    truncated: runtime.truncated,
  }),
}))

import { CommandDispatchDock } from './CommandDispatchDock'

describe('会话命令台输入与指定目标交互', () => {
  beforeEach(() => {
    // jsdom 没有滚动接口，标签定位在真实浏览器中另行验证。
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: vi.fn() })
    vi.resetAllMocks()
    runtime.task = null
    runtime.truncated = false
    runtime.output = new Uint8Array()
    runtime.start.mockResolvedValue(dispatchTask())
    runtime.api.closeExecutionContext.mockResolvedValue(undefined)
    runtime.interruptTask.mockResolvedValue(null)
    runtime.interruptTarget.mockResolvedValue(null)
  })

  it('指定环境只在会话内保留摘要，切换为交互执行时主动释放上下文', async () => {
    runtime.api.createExecutionContext.mockResolvedValue({ context_id: 'private-context', session_id: 'session-1', cwd: '/srv' })
    renderDock(1, undefined, undefined, undefined, environmentRuntime())
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    fireEvent.change(await screen.findByLabelText('commandDispatch.environment.cwd'), { target: { value: '/srv' } })
    fireEvent.click(screen.getByText('commandDispatch.environment.apply'))
    await waitFor(() => expect(runtime.api.createExecutionContext).toHaveBeenCalledWith(expect.objectContaining({ cwd: '/srv', session_id: 'session-1' })))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    fireEvent.change(screen.getByLabelText('commandDispatch.commandInput'), { target: { value: 'pwd' } })
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.sendToCount:1' }))
    expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ context_id: 'private-context', execution_mode: 'isolated' }))
    expect(document.body.textContent).not.toContain('private-context')
    runtime.start.mockRejectedValueOnce(new TermousApiError('会话已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409))
    runtime.api.executionContext.mockRejectedValueOnce(new TermousApiError('已过期', 'COMMAND_DISPATCH_NOT_FOUND', 404))
    const send = screen.getByRole('button', { name: 'commandDispatch.sendToCount:1' })
    fireEvent.click(send)
    await waitFor(() => expect(send).toBeDisabled())
    expect(runtime.start).toHaveBeenCalledTimes(2)
    expect(runtime.api.executionContext).toHaveBeenCalledWith('private-context')
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.interactive'))
    await waitFor(() => expect(runtime.api.closeExecutionContext).toHaveBeenCalledWith('private-context'))
    expect(send).toBeEnabled()
  })

  it('直接按目录查找预设，切换期间禁止误发，失败重试只提交预设引用', async () => {
    const entries = Array.from({ length: 8 }, (_, index) => ({
      id: 'env-' + index, name: 'Build ' + index, revision: 2, cwd: '/srv/project-' + index, ssh_profile_id: 'p',
    }))
    runtime.api.listEnvironmentPresets.mockResolvedValue({ items: entries })
    let finish!: () => void
    runtime.api.createExecutionContext.mockRejectedValueOnce(new Error('超时')).mockImplementationOnce(() =>
      new Promise(resolve => {
        finish = () => resolve({ session_id: 'session-1', context_id: 'fast', preset_id: 'env-6', name: 'Build 6', revision: 2 })
      }))
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'p')
    const input = screen.getByLabelText('commandDispatch.commandInput')
    fireEvent.change(input, { target: { value: 'pwd' } })
    const trigger = screen.getByLabelText('commandDispatch.environment.title')
    const send = screen.getByRole('button', { name: 'commandDispatch.sendToCount:1' })
    expect(runtime.api.listEnvironmentPresets).not.toHaveBeenCalled()
    fireEvent.click(trigger)
    fireEvent.change(await screen.findByLabelText('commandDispatch.environment.search'), { target: { value: 'project-6' } })
    expect(screen.queryByText('Build 5')).toBeNull()
    fireEvent.click(screen.getByText('Build 6'))
    await screen.findByText('commandDispatch.environment.switchFailed')
    fireEvent.click(screen.getByText('Build 6'))
    expect(runtime.api.createExecutionContext.mock.calls[1]).toEqual(runtime.api.createExecutionContext.mock.calls[0])
    expect(runtime.api.createExecutionContext.mock.calls[1]?.[0]).toEqual({
      session_id: 'session-1', client_request_id: expect.any(String), preset_id: 'env-6', expected_revision: 2,
    })
    expect(runtime.api.environmentPreset).not.toHaveBeenCalled()
    expect(send).toBeDisabled()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(runtime.start).not.toHaveBeenCalled()
    finish()
    await waitFor(() => expect(trigger).toHaveTextContent('Build 6'))
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(send)
    expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ context_id: 'fast', execution_mode: 'isolated' }))
    localStorage.removeItem('termous.commands.recent.v1.p')
  })

  it('预设加载失败可重试，查看预设不丢失临时草稿，也不读取变量值', async () => {
    runtime.api.listEnvironmentPresets.mockRejectedValueOnce(new Error('超时')).mockResolvedValueOnce({
      items: [{ id: 'env', ssh_profile_id: 'p', revision: 1, name: 'Service', cwd: '/srv' }],
    })
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'p')
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('app.retry'))
    await screen.findByText('Service')
    fireEvent.click(screen.getByText('commandDispatch.environment.configured'))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('commandDispatch.environment.cwd'), { target: { value: '/work' } })
    fireEvent.click(dialog.getByText('Service'))
    expect(dialog.getByText('/srv', { selector: 'dd' })).toBeInTheDocument()
    fireEvent.click(dialog.getByText('commandDispatch.environment.temporary'))
    expect(dialog.getByLabelText('commandDispatch.environment.cwd')).toHaveValue('/work')
    expect(runtime.api.listEnvironmentPresets).toHaveBeenCalledTimes(2)
    expect(runtime.api.environmentPreset).not.toHaveBeenCalled()
    expect(runtime.api.createExecutionContext).not.toHaveBeenCalled()
  })

  it('快捷菜单支持键盘切换和退出，旧版只允许跟随会话', async () => {
    const outer = vi.fn()
    const legacy = environmentRuntime()!
    delete legacy.tools!.execution_environment
    renderDock(1, undefined, undefined, outer, legacy, 'old')
    const trigger = screen.getByLabelText('commandDispatch.environment.title')
    fireEvent.click(trigger)
    const menu = await screen.findByRole('group', { name: 'commandDispatch.environment.mode' })
    const buttons = within(menu).getAllByRole('button')
    expect(buttons).toHaveLength(4)
    expect(buttons[0]).toBeEnabled()
    for (const button of buttons.slice(1)) expect(button).toBeDisabled()
    expect(runtime.api.listEnvironmentPresets).not.toHaveBeenCalled()
    buttons[0]!.focus()
    fireEvent.keyDown(buttons[0]!, { key: 'Escape' })
    expect(trigger).toHaveFocus()
    expect(outer).not.toHaveBeenCalled()
  })

  it('提示受保护的变量名，修正草稿后清除错误', async () => {
    runtime.api.createExecutionContext.mockRejectedValueOnce(new TermousApiError('受保护', 'COMMAND_DISPATCH_INVALID_REQUEST',
      400, { reason: 'reserved_variable', variable: 'HOME' }))
    renderDock(1, undefined, undefined, undefined, environmentRuntime())
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.add'))
    const key = screen.getByLabelText('commandDispatch.environment.key')
    expect(key).toHaveFocus()
    expect(screen.queryByText('commandDispatch.environment.invalidVariable')).toBeNull()
    expect(screen.getByText('commandDispatch.environment.apply').closest('button')).toBeDisabled()
    fireEvent.change(key, { target: { value: 'HOME' } })
    fireEvent.click(screen.getByText('commandDispatch.environment.apply'))
    await screen.findByText('commandDispatch.environment.reservedVariable')
    fireEvent.change(key, { target: { value: 'APP_HOME' } })
    expect(screen.queryByText('commandDispatch.environment.reservedVariable')).toBeNull()
  })

  it('创建回执丢失后仅原样重试复用身份，用户关闭环境会直接阻止下次发送', async () => {
    runtime.api.createExecutionContext.mockRejectedValueOnce(new Error('超时')).mockRejectedValueOnce(new Error('超时'))
      .mockResolvedValueOnce({ context_id: 'temporary', session_id: 'session-1', cwd: '/other' })
    renderDock(1, undefined, undefined, undefined, environmentRuntime())
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    const cwd = await screen.findByLabelText('commandDispatch.environment.cwd')
    fireEvent.change(cwd, { target: { value: '/app' } })
    const apply = screen.getByText('commandDispatch.environment.apply')
    fireEvent.click(apply)
    await screen.findByText('commandDispatch.environment.failed')
    fireEvent.click(apply)
    await waitFor(() => expect(runtime.api.createExecutionContext).toHaveBeenCalledTimes(2))
    expect(runtime.api.createExecutionContext.mock.calls[0]).toEqual(runtime.api.createExecutionContext.mock.calls[1])
    await waitFor(() => expect(cwd).toBeEnabled())
    fireEvent.change(cwd, { target: { value: '/other' } })
    fireEvent.click(apply)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(runtime.api.createExecutionContext.mock.calls[2]![0].client_request_id)
      .not.toBe(runtime.api.createExecutionContext.mock.calls[0]![0].client_request_id)
    fireEvent.change(screen.getByLabelText('commandDispatch.commandInput'), { target: { value: 'pwd' } })
    const send = screen.getByRole('button', { name: 'commandDispatch.sendToCount:1' })
    expect(send).toBeEnabled()
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    fireEvent.click(await screen.findByRole('button', { name: 'commandDispatch.environment.close' }))
    await screen.findByText('commandDispatch.environment.confirmClose')
    const buttons = screen.getAllByText('app.close')
    fireEvent.click(buttons[buttons.length - 1]!)
    await waitFor(() => expect(runtime.api.closeExecutionContext).toHaveBeenCalledWith('temporary'))
    expect(send).toBeDisabled()
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('收起命令台后迟到的创建回执只清理原环境', async () => {
    let finish: () => void = () => undefined
    runtime.api.createExecutionContext.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ context_id: 'late', session_id: 'session-1' })
    }))
    const view = renderDock(1, undefined, undefined, undefined, environmentRuntime())
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.apply'))
    await waitFor(() => expect(runtime.api.createExecutionContext).toHaveBeenCalledOnce())
    view.unmount()
    finish()
    await waitFor(() => expect(runtime.api.closeExecutionContext).toHaveBeenCalledExactlyOnceWith('late'))
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('更换网关时关闭旧环境编辑器，不在新网关查询旧配置或沿用草稿', async () => {
    const original = runtime.api
    original.listEnvironmentPresets.mockResolvedValue({ items: [] })
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'profile')
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    fireEvent.change(await screen.findByLabelText('commandDispatch.environment.cwd'), { target: { value: '/old' } })
    runtime.api = { ...original, listEnvironmentPresets: vi.fn().mockResolvedValue({ items: [] }) }
    try {
      fireEvent.change(screen.getByLabelText('commandDispatch.commandInput'), { target: { value: 'pwd' } })
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(runtime.api.listEnvironmentPresets).not.toHaveBeenCalled()
      fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
      fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
      expect(await screen.findByLabelText('commandDispatch.environment.cwd')).toHaveValue('')
    } finally {
      runtime.api = original
    }
  })

  it('预览显示全局模板的版本，应用时仍校验对应 SSH 配置的关联版本', async () => {
    runtime.api.listEnvironmentPresets.mockResolvedValue({ items: [{
      id: 'link', ssh_profile_id: 'profile-1', name: 'Compile', revision: 2, template_id: 'tmpl', template_revision: 5,
    }] })
    runtime.api.createExecutionContext.mockResolvedValue({ session_id: 'session-1', context_id: 'ctx', preset_id: 'link', revision: 2 })
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'profile-1')
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    const dialog = await screen.findByRole('dialog')
    const link = await within(dialog).findByRole('button', { name: /Compile/ })
    expect(link.title).toContain('Compile · v5')
    fireEvent.click(link)
    expect(within(dialog).getByRole('heading', { name: 'Compile' })).toBeInTheDocument()
    expect(within(dialog).getByText('v5')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByText('commandDispatch.environment.apply'))
    await waitFor(() => expect(runtime.api.createExecutionContext).toHaveBeenCalledWith(
      expect.objectContaining({ preset_id: 'link', expected_revision: 2 }),
    ))
    localStorage.removeItem('termous.commands.recent.v1.profile-1')
  })

  it('复核预设时切换至包含相同会话的范围，仍能及时移除失效关联', async () => {
    const link = { id: 'link', ssh_profile_id: 'p', name: 'Compile', revision: 2 }
    runtime.api.listEnvironmentPresets.mockResolvedValue({ items: [link] })
    runtime.api.createExecutionContext.mockResolvedValue({
      session_id: 'session-1', context_id: 'old', preset_id: 'link', revision: 2,
    })
    let finish!: () => void
    runtime.api.environmentCatalog.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ templates: [], presets: [] })
    }))
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'p')
    const trigger = screen.getByLabelText('commandDispatch.environment.title')
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByText('Compile'))
    await waitFor(() => expect(trigger).toHaveAttribute('data-active', 'true'))
    fireEvent.focus(window)
    expect(runtime.api.environmentCatalog).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.scopeValue.all' }))
    finish()
    await waitFor(() => expect(runtime.api.closeExecutionContext).toHaveBeenCalledExactlyOnceWith('old'))
    expect(trigger).toHaveAttribute('data-incomplete', 'true')
    expect(runtime.start).not.toHaveBeenCalled()
    localStorage.removeItem('termous.commands.recent.v1.p')
  })

  it('预设按 SSH 配置管理，权限跟随命令执行，应用时仅引用版本', async () => {
    const preset = { id: 'preset-1', ssh_profile_id: 'profile-1', name: 'Build', revision: 1 }
    const updated = { ...preset, name: 'Build 2', revision: 2 }
    runtime.api.listEnvironmentPresets.mockResolvedValue({ items: [] })
    runtime.api.createEnvironmentPreset.mockResolvedValue(preset)
    runtime.api.environmentPreset.mockResolvedValue({ ...preset, env: { FLAG: 'private-value' }, path_entries: ['/private-bin'] })
    runtime.api.updateEnvironmentPreset.mockResolvedValue(updated)
    runtime.api.environmentCatalog.mockResolvedValueOnce({ route_tokens: { 'profile-1': 'route' } })
    runtime.api.createExecutionContext.mockResolvedValue({ session_id: 'session-1', context_id: 'ctx', preset_id: 'preset-1', revision: 2 })
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'profile-1')
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    const saveAs = await screen.findByRole('button', { name: 'commandDispatch.environment.saveAs' })
    await waitFor(() => expect(saveAs).toBeEnabled())
    expect(runtime.api.listEnvironmentPresets).toHaveBeenCalledWith('profile-1', expect.anything())
    fireEvent.click(saveAs)
    fireEvent.change(await screen.findByLabelText('commandDispatch.environment.name'), { target: { value: 'Build' } })
    expect(screen.getByText('commandDispatch.environment.scopeHint')).toBeInTheDocument()
    expect(screen.getByText('app.add').closest('[data-editor-mode]')).toHaveAttribute('data-editor-mode', 'create')
    fireEvent.click(screen.getByText('app.save'))
    await waitFor(() => expect(runtime.api.createEnvironmentPreset).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Build', ssh_profile_id: 'profile-1', route_confirmation: 'route',
    })))
    fireEvent.click(await screen.findByText('app.edit'))
    expect(await screen.findByLabelText('commandDispatch.environment.value')).toHaveAttribute('type', 'password')
    expect(screen.getByText('app.save').closest('button')).toBeDisabled()
    fireEvent.change(await screen.findByLabelText('commandDispatch.environment.name'), { target: { value: 'Build 2' } })
    fireEvent.click(screen.getByText('app.save'))
    await waitFor(() => expect(runtime.api.updateEnvironmentPreset).toHaveBeenCalledWith('preset-1',
      expect.objectContaining({ name: 'Build 2', expected_revision: 1, env: { FLAG: 'private-value' } })))
    const editor = await screen.findByRole('dialog')
    expect(await within(editor).findByText('FLAG', { selector: 'code' })).toBeInTheDocument()
    expect(within(editor).getByText('PATH', { selector: 'code' })).toBeInTheDocument()
    expect(editor).not.toHaveTextContent(/private-value|private-bin/)
    fireEvent.click(await screen.findByText('commandDispatch.environment.apply'))
    await waitFor(() => expect(runtime.api.createExecutionContext).toHaveBeenCalledExactlyOnceWith({
      client_request_id: expect.any(String), session_id: 'session-1', preset_id: 'preset-1', expected_revision: 2,
    }))
    const key = 'termous.commands.recent.v1.profile-1'
    expect(localStorage.getItem(key)).toBe('preset-1')
    runtime.api.listEnvironmentPresets.mockResolvedValue({ items: [updated] })
    runtime.api.deleteEnvironmentPreset.mockResolvedValue(undefined)
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    const editDialog = within(await screen.findByRole('dialog'))
    fireEvent.click(await editDialog.findByText('Build 2'))
    fireEvent.click(await screen.findByText('app.delete'))
    await screen.findByText('commandDispatch.environment.confirm')
    const deleteButtons = screen.getAllByText('app.delete')
    fireEvent.click(deleteButtons[deleteButtons.length - 1]!)
    await waitFor(() => expect(runtime.api.deleteEnvironmentPreset).toHaveBeenCalledWith('preset-1', 2))
    await waitFor(() => expect(runtime.api.closeExecutionContext).toHaveBeenCalledWith('ctx'))
    expect(localStorage.getItem(key)).toBeNull()
    expect(runtime.api.createExecutionContext).toHaveBeenCalledTimes(1)
  })

  it('确认后只补齐缺失关联，应用失败保留原模式，重试一次性切换全部会话且不自动执行', async () => {
    const first = { id: 'b1', ssh_profile_id: 'p1', revision: 2 }
    const second = { id: 'b2', ssh_profile_id: 'p2', revision: 1 }
    runtime.api.environmentCatalog.mockResolvedValueOnce({
      templates: [{ id: 'tmpl', name: 'Build', revision: 1, platforms: ['linux'], variable_names: ['APP'], bindings: [first] }],
      presets: [], route_tokens: { p1: 'original', p2: 'new' },
    })
    runtime.api.templateBindings.mockResolvedValueOnce({ revision: 1, impact_token: 'before', items: [first] })
    runtime.api.changeTemplateBindings.mockResolvedValueOnce({ revision: 1, impact_token: 'next', items: [first, second] })
    runtime.api.createExecutionContexts.mockRejectedValueOnce(new Error('连接已断开')).mockResolvedValueOnce([
      { session_id: 'session-1', context_id: 'one', preset_id: 'b1', revision: 2 },
      { session_id: 'session-2', context_id: 'two', preset_id: 'b2', revision: 1 },
    ])
    renderDock(2, undefined, undefined, undefined, environmentRuntime(), 'p1', environmentRuntime(), 'p2')
    fireEvent.click(document.querySelector('[data-command-dispatch-scope="all"]')!)
    const trigger = screen.getByLabelText('commandDispatch.environment.title')
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByText('Build'))
    const confirm = await screen.findByRole('button', { name: 'commandDispatch.environment.linkApply' })
    await waitFor(() => expect(confirm).toBeEnabled())
    expect(runtime.api.changeTemplateBindings).not.toHaveBeenCalled()
    fireEvent.click(confirm)
    await screen.findByText('commandDispatch.environment.linkedNotApplied')
    expect(runtime.api.changeTemplateBindings).toHaveBeenCalledWith('tmpl', {
      expected_revision: 1, impact_token: 'before', add: ['p2'], route_tokens: { p2: 'new' },
    })
    expect(trigger).toHaveAttribute('data-active', 'false')
    fireEvent.click(screen.getByText('Build'))
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
    expect(runtime.api.changeTemplateBindings).toHaveBeenCalledTimes(1)
    const calls = runtime.api.createExecutionContexts.mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[1]).toEqual(calls[0])
    expect(runtime.start).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('commandDispatch.commandInput'), { target: { value: 'pwd' } })
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.sendToCount:2' }))
    expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({
      execution_mode: 'isolated',
      target_contexts: [{ session_id: 'session-1', context_id: 'one' }, { session_id: 'session-2', context_id: 'two' }],
    }))
    for (const id of ['p1', 'p2']) localStorage.removeItem('termous.commands.recent.v1.' + id)
  })

  it('单会话关联回执丢失后先刷新，重新应用时不重复写入已保存的关联', async () => {
    const template = { id: 't', name: 'Release', revision: 3, platforms: ['linux'], variable_names: [] }
    const link = { id: 'link', ssh_profile_id: 'p', revision: 1 }
    runtime.api.listEnvironmentPresets.mockResolvedValue({ items: [] })
    runtime.api.environmentCatalog
      .mockResolvedValueOnce({ templates: [{ ...template, bindings: [] }], presets: [], route_tokens: { p: 'route' } })
      .mockResolvedValueOnce({ templates: [{ ...template, bindings: [link] }], presets: [] })
    runtime.api.templateBindings.mockResolvedValueOnce({ revision: 3, impact_token: 'before', items: [] })
    runtime.api.changeTemplateBindings.mockRejectedValueOnce(new Error('未收到回执'))
    runtime.api.createExecutionContexts.mockResolvedValueOnce([
      { session_id: 'session-1', context_id: 'ctx', preset_id: 'link', revision: 1 },
    ])
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'p')
    const trigger = screen.getByLabelText('commandDispatch.environment.title')
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByText('commandDispatch.environment.linkTemplate'))
    fireEvent.click(await screen.findByText('Release'))
    const confirm = await screen.findByRole('button', { name: 'commandDispatch.environment.linkApply' })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)
    fireEvent.click(await screen.findByText('app.reload'))
    const retry = await screen.findByText('Release')
    expect(runtime.api.createExecutionContexts).not.toHaveBeenCalled()
    fireEvent.click(retry)
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'))
    expect(runtime.api.createExecutionContexts).toHaveBeenCalledTimes(1)
    expect(runtime.api.changeTemplateBindings).toHaveBeenCalledTimes(1)
    expect(runtime.start).not.toHaveBeenCalled()
    localStorage.removeItem('termous.commands.recent.v1.p')
  })

  it('接管自动化模板前展示批次之外的关联，确认时仅使用展示过的影响凭据', async () => {
    const template = { id: 'shared', name: 'Release', revision: 3, platforms: ['linux'], variable_names: [],
      ownership: { source: 'external', managed_by_user: false }, bindings: [] }
    runtime.api.listEnvironmentPresets.mockResolvedValue({ items: [] })
    runtime.api.environmentCatalog.mockResolvedValue({ templates: [template], presets: [], route_tokens: { p: 'route' } })
    runtime.api.templateBindings.mockResolvedValueOnce({
      revision: 3, impact_token: 'reviewed', items: [{ id: 'link', ssh_profile_id: 'other-profile', revision: 1 }],
    })
    runtime.api.changeTemplateBindings.mockRejectedValueOnce(new TermousApiError('已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409))
    renderDock(1, undefined, undefined, undefined, environmentRuntime(), 'p')
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.linkTemplate'))
    fireEvent.click(await screen.findByText('Release'))
    expect(await screen.findByLabelText('commandEnvironmentManager.manageOnSave')).toBeChecked()
    expect(screen.getByText('commandEnvironmentManager.takeOverImpact:1')).toBeInTheDocument()
    expect(screen.getByText('other-profile')).toBeInTheDocument()
    expect(runtime.api.changeTemplateBindings).not.toHaveBeenCalled()
    const confirm = await screen.findByRole('button', { name: 'commandDispatch.environment.linkApply' })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)
    await screen.findByText('commandDispatch.environment.changed')
    expect(runtime.api.templateBindings).toHaveBeenCalledTimes(1)
    expect(runtime.api.changeTemplateBindings).toHaveBeenCalledWith('shared', {
      expected_revision: 3, impact_token: 'reviewed', add: ['p'], route_tokens: { p: 'route' }, keep_manager: false,
    })
    expect(runtime.api.createExecutionContexts).not.toHaveBeenCalled()
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('目录核验冲突可重试，加载完整关联时切换目标不再提交旧批次', async () => {
    runtime.api.environmentCatalog.mockRejectedValueOnce(new TermousApiError('已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409))
      .mockResolvedValueOnce({
        templates: [{ id: 't', name: 'Build', revision: 1, platforms: ['linux'], variable_names: [], bindings: [] }],
        presets: [], route_tokens: { p1: 'first', p2: 'second' },
      })
    let finish!: () => void
    runtime.api.templateBindings.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ revision: 1, impact_token: 'before', items: [] })
    }))
    renderDock(2, undefined, undefined, undefined, environmentRuntime(), 'p1', environmentRuntime(), 'p2')
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.scopeValue.all' }))
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    await screen.findByText('commandDispatch.environment.changed')
    fireEvent.click(screen.getByText('app.retry'))
    fireEvent.click(await screen.findByText('Build'))
    expect(runtime.api.templateBindings).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.scopeValue.current' }))
    finish()
    await waitFor(() => expect(screen.queryByText('commandDispatch.environment.linkApply')).toBeNull())
    expect(runtime.api.changeTemplateBindings).not.toHaveBeenCalled()
    expect(runtime.api.createExecutionContexts).not.toHaveBeenCalled()
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('批量配置逐个应用，未配置完毕不能执行，全部目标按会话绑定', async () => {
    runtime.api.createExecutionContext.mockImplementation(async ({ session_id }) => ({ session_id, context_id: 'ctx-' + session_id }))
    renderDock(2, undefined, undefined, undefined, environmentRuntime(), undefined, environmentRuntime())
    fireEvent.click(document.querySelector('[data-command-dispatch-scope="all"]')!)
    const input = screen.getByLabelText('commandDispatch.commandInput')
    fireEvent.change(input, { target: { value: 'pwd' } })
    const send = screen.getByRole('button', { name: 'commandDispatch.sendToCount:2' })
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.configured'))
    fireEvent.change(await screen.findByLabelText('commandDispatch.environment.cwd'), { target: { value: '/app' } })
    fireEvent.click(screen.getByText('commandDispatch.environment.next'))
    const apply = await screen.findByText('commandDispatch.environment.apply')
    expect(send).toBeDisabled()
    expect(screen.getByLabelText('commandDispatch.environment.cwd')).toHaveValue('')
    fireEvent.click(apply)
    await waitFor(() => expect(send).toBeEnabled())
    fireEvent.click(send)
    expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({
      execution_mode: 'isolated',
      target_contexts: ['session-1', 'session-2'].map(session_id => ({ session_id, context_id: 'ctx-' + session_id })),
    }))
  })

  it('执行方式随目标更新，混合会话不显示单一默认值，保持命令草稿', () => {
    renderDock(2, undefined, undefined, undefined, environmentRuntime(), 'p1', {
      status: 'ready', platform: 'windows', linux_tools: false, isolated_command: true, directory_follow: false,
    }, 'p2')
    const editor = screen.getByRole('region', { name: 'commandDispatch.editor' })
    const input = within(editor).getByLabelText('commandDispatch.commandInput')
    fireEvent.change(input, { target: { value: 'echo test' } })
    expect(within(editor).getByLabelText('commandDispatch.environment.title')).toHaveTextContent('commandDispatch.environment.autoLabel')
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.scopeValue.all' }))
    expect(within(editor).getByLabelText('commandDispatch.environment.title')).toHaveTextContent(/^commandDispatch.environment.auto$/)
    expect(input).toHaveValue('echo test')
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('输入上限与多行粘贴约束保持在界面边界', () => {
    renderDock()
    const input = screen.getByLabelText('commandDispatch.commandInput')
    expect(input).toHaveAttribute('maxlength', '8192')
    expect(screen.getByRole('button', {
      name: 'commandDispatch.sendToCount:1',
    })).toBeInTheDocument()

    const paste = createEvent.paste(input, {
      clipboardData: { getData: () => 'printf one\nprintf two' },
    })
    fireEvent(input, paste)
    expect(paste.defaultPrevented).toBe(true)
  })

  it('无任务时保留独立编辑器与统一结果空态', () => {
    const { container } = renderDock()
    const resultsEmpty = container.querySelector('[data-command-dispatch-empty="results"]')
    expect(screen.getByRole('region', { name: 'commandDispatch.editor' })).toBeInTheDocument()
    expect(resultsEmpty).toHaveTextContent('commandDispatch.ready')
    expect(resultsEmpty).toHaveTextContent('commandDispatch.noResults')
    expect(screen.queryByRole('tablist', { name: 'commandDispatch.results' })).not.toBeInTheDocument()
  })

  it('单个未识别目标禁止发送，多目标仍保留原始选择供逐项处理', () => {
    renderDock(2, undefined, undefined, undefined, {
      status: 'unknown', linux_tools: false, isolated_command: false, directory_follow: false,
    })
    fireEvent.change(screen.getByLabelText('commandDispatch.commandInput'), { target: { value: 'echo test' } })
    expect(screen.getByRole('alert')).toHaveTextContent('workbench.systemInfo.runtimeUnknown')
    expect(screen.getByRole('button', { name: 'commandDispatch.sendToCount:1' })).toBeDisabled()
    fireEvent.click(document.querySelector('[data-command-dispatch-scope="all"]')!)
    expect(screen.getByRole('button', { name: 'commandDispatch.sendToCount:2' })).toBeEnabled()
  })

  it('默认方式不可用时可显式选择已支持的独立执行', async () => {
    renderDock(1, undefined, undefined, undefined, {
      status: 'ready', platform: 'linux', linux_tools: false, isolated_command: false, directory_follow: false,
      tools: { command_mode: 'unsupported', supports_isolated: true, execution_environment: true, shells: ['sh'],
        inventory: false, aliases: false, crontab: false, docker: false, services: false, firewall: false },
    })
    fireEvent.change(screen.getByLabelText('commandDispatch.commandInput'), { target: { value: 'pwd' } })
    const send = screen.getByRole('button', { name: 'commandDispatch.sendToCount:1' })
    expect(send).toBeDisabled()
    fireEvent.click(screen.getByLabelText('commandDispatch.environment.title'))
    fireEvent.click(await screen.findByText('commandDispatch.environment.isolated'))
    await waitFor(() => expect(send).toBeEnabled())
    fireEvent.click(send)
    expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({ execution_mode: 'isolated' }))
  })

  it('按 UTF-8 8 KiB 与 64 个目标限制发送', () => {
    renderDock()
    const input = screen.getByLabelText('commandDispatch.commandInput')
    fireEvent.change(input, { target: { value: '中'.repeat(2731) } })
    expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('commandDispatch.commandTooLarge:8')
    expect(screen.getByRole('alert')).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('button', {
      name: 'commandDispatch.sendToCount:1',
    })).toBeDisabled()

    renderDock(65)
    const allScopes = document.querySelectorAll('[data-command-dispatch-scope="all"]')
    fireEvent.click(allScopes[allScopes.length - 1]!)
    const alerts = screen.getAllByRole('alert')
    expect(alerts[alerts.length - 1]).toHaveTextContent('commandDispatch.tooManyTargets:65')
    expect(screen.getByRole('button', {
      name: 'commandDispatch.sendToCount:65',
    })).toBeDisabled()
  })

  it('指定目标 Popover 展示会话、主机与端点并支持搜索和全选', async () => {
    renderDock()
    fireEvent.click(document.querySelector('[data-command-dispatch-scope="selected"]')!)
    fireEvent.click(document.querySelector('[data-command-dispatch-target-picker]')!)

    const search = await screen.findByLabelText('commandDispatch.searchTargets')
    expect(screen.getByText('阿里云-上海')).toBeInTheDocument()
    expect(screen.getByText('root@203.0.113.7:22')).toBeInTheDocument()
    expect(screen.getByText('测试2')).toBeInTheDocument()
    expect(screen.getByText('tester@198.51.100.9:2222')).toBeInTheDocument()

    fireEvent.change(search, { target: { value: '198.51.100.9' } })
    await waitFor(() => expect(screen.queryByText('阿里云-上海')).not.toBeInTheDocument())
    expect(screen.getByText('测试2')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: 'commandDispatch.selectAll' }))
    expect(screen.getByRole('checkbox', { name: /测试2/ })).toBeChecked()
    expect(screen.getByText('commandDispatch.selectedCount:2')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: 'commandDispatch.selectAll' }))
    expect(screen.getByRole('checkbox', { name: /测试2/ })).not.toBeChecked()
    expect(screen.getByText('0 / 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'commandDispatch.targetPickerTitle' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'commandDispatch.sendToCount:0' })).toBeDisabled()
  })

  it('默认会话名与主机名相同时不重复显示', async () => {
    renderDock(2, (item) => item.host_id === 'host-1' ? '阿里云-上海' : '测试会话')
    fireEvent.click(document.querySelector('[data-command-dispatch-scope="selected"]')!)
    fireEvent.click(document.querySelector('[data-command-dispatch-target-picker]')!)

    await screen.findByLabelText('commandDispatch.searchTargets')
    expect(screen.getAllByText('阿里云-上海')).toHaveLength(1)
    expect(screen.getByText('root@203.0.113.7:22')).toBeInTheDocument()
  })

  it('指定会话通过 Escape 收起并归还焦点，不将按键传给外层', async () => {
    const outerKeyDown = vi.fn()
    renderDock(2, undefined, undefined, outerKeyDown)
    fireEvent.click(document.querySelector('[data-command-dispatch-scope="selected"]')!)
    const trigger = screen.getByRole('button', { name: 'commandDispatch.selectedCount:1' })
    fireEvent.click(trigger)
    const search = await screen.findByLabelText('commandDispatch.searchTargets')
    search.focus()
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
    expect(outerKeyDown).not.toHaveBeenCalled()
    expect(runtime.start).not.toHaveBeenCalled()
    fireEvent.click(trigger)
    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(outerKeyDown).not.toHaveBeenCalled()
  })

  it('退出码徽标区分成功、失败和不可用状态', () => {
    runtime.task = dispatchTask()
    const { container } = renderDock(4)

    const resultList = screen.getByRole('tablist', { name: 'commandDispatch.results' })
    expect(resultList).toBeInTheDocument()
    expect(screen.getAllByRole('tab')).toHaveLength(4)

    const badges = container.querySelectorAll<HTMLElement>('[data-exit-code-status]')
    const [success, failure, unknown] = badges
    expect(success).toHaveAttribute('data-exit-code-status', 'success')
    expect(success.querySelector('[aria-hidden="true"]')).toHaveTextContent('0')
    expect(success).toHaveTextContent('commandDispatch.exitCode:0')
    expect(failure).toHaveAttribute('data-exit-code-status', 'failure')
    expect(failure.querySelector('[aria-hidden="true"]')).toHaveTextContent('7')
    expect(failure).toHaveTextContent('commandDispatch.exitCode:7')
    expect(unknown).toHaveAttribute('data-exit-code-status', 'unknown')
    expect(unknown.querySelector('[aria-hidden="true"]')).toHaveTextContent('—')
    expect(unknown).toHaveTextContent('commandDispatch.exitCodeUnavailable')
    expect(badges).toHaveLength(3)
  })

  it('目标回执缺省执行方式或提交标记时仍能识别显式方式与准备中止', () => {
    runtime.task = { ...dispatchTask(), execution_mode: 'interactive' }
    runtime.task.targets[3]!.preparation_stage = 'aborted'
    renderDock(4)
    const results = screen.getByRole('region', { name: 'commandDispatch.results' })
    expect(within(results).getByText('commandDispatch.environment.interactive')).toBeInTheDocument()
    expect(screen.queryByText('commandDispatch.environment.notCommitted')).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('tab')[3]!)
    expect(screen.getByText('commandDispatch.environment.notCommitted')).toBeInTheDocument()
  })

  it('独立执行的多行输出回到行首并保留缩进，切换到交互目标后遵循 PTY 光标位置', async ({ onTestFinished }) => {
    // 只跳过 DOM 挂载，使用真实的 xterm 解析输出并检查缓冲区。
    let buffer: Terminal['buffer']
    const open = vi.spyOn(Terminal.prototype, 'open').mockImplementation(function (this: Terminal) {
      buffer = this.buffer
    })
    onTestFinished(() => open.mockRestore())
    const line = (index: number) => buffer.active.getLine(index)?.translateToString(true)
    runtime.task = dispatchTask()
    runtime.task.targets[0]!.execution_mode = 'isolated'
    runtime.task.targets[1]!.execution_mode = 'interactive'
    runtime.output = new TextEncoder().encode('one\ntwo\n  \x1b[32m中文\x1b[0m\r\n\n10%\r90%')
    renderDock(4)
    await waitFor(() => expect([0, 1, 2, 3, 4].map(line)).toEqual(['one', 'two', '  中文', '', '90%']))

    fireEvent.click(screen.getAllByRole('tab')[1]!)
    await waitFor(() => expect(line(1)).toBe('   two'))
    fireEvent.click(screen.getAllByRole('tab')[0]!)
    await waitFor(() => expect(line(1)).toBe('two'))
  })

  it('历史任务留在工具栏内，不挤占编辑与结果工作区', () => {
    runtime.task = dispatchTask()
    const { container } = renderDock(4)
    const dock = container.querySelector('[data-command-dispatch-dock]')!
    expect(dock.children).toHaveLength(2)
    const history = screen.getByRole('button', { name: 'commandDispatch.taskList' })
    expect(dock.querySelector('header')).toContainElement(history)
    expect(history).toHaveTextContent(/^$/)
  })

  it('输出截断警告保持可读并支持键盘聚焦', () => {
    runtime.task = dispatchTask()
    runtime.truncated = true
    renderDock(4)
    const warning = screen.getByRole('status')
    expect(warning).toHaveTextContent('commandDispatch.outputTruncated')
    expect(warning).toHaveAttribute('tabindex', '0')
  })

  it('历史命令只填入并聚焦编辑器，不直接执行或修改目标范围', () => {
    runtime.task = dispatchTask()
    renderDock(4)
    const reuse = screen.getByRole('button', { name: 'commandDispatch.reuseCommand' })
    expect(reuse).toHaveTextContent(/^$/)
    fireEvent.click(reuse)
    const input = screen.getByLabelText('commandDispatch.commandInput')
    expect(input).toHaveValue('example')
    expect(input).toHaveFocus()
    expect(document.querySelector('[data-command-dispatch-scope="current"]')).toHaveAttribute('aria-pressed', 'true')
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('回车按当前目标执行，输入法确认不触发命令提交', async () => {
    renderDock()
    const input = screen.getByLabelText('commandDispatch.commandInput')
    fireEvent.change(input, { target: { value: 'printf hello' } })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(runtime.start).not.toHaveBeenCalled()
    const enter = createEvent.keyDown(input, { key: 'Enter' })
    fireEvent(input, enter)
    expect(enter.defaultPrevented).toBe(true)
    await waitFor(() => expect(runtime.start).toHaveBeenCalledWith(expect.objectContaining({
      command: 'printf hello', scope: 'current', target_session_ids: ['session-1'],
    })))
    fireEvent.keyDown(input, { key: 'Enter', repeat: true })
    expect(runtime.start).toHaveBeenCalledTimes(1)
  })

  it('输入变更中的真实换行被拒绝，保留原有单行命令', () => {
    renderDock()
    const input = screen.getByLabelText('commandDispatch.commandInput')
    fireEvent.change(input, { target: { value: 'uptime' } })
    fireEvent.change(input, { target: { value: 'uptime\nwhoami' } })
    expect(input).toHaveValue('uptime')
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('会话标签支持键盘切换，回显与原终端跳转跟随当前结果', () => {
    runtime.task = dispatchTask()
    const onJump = vi.fn()
    renderDock(4, undefined, onJump)
    const tabs = screen.getAllByRole('tab')
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' })
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true')
    expect(tabs[1]).toHaveFocus()
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', tabs[1]!.id)
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.openOriginalTerminal' }))
    expect(onJump).toHaveBeenCalledWith('session-2')
    fireEvent.keyDown(tabs[1]!, { key: 'End' })
    expect(tabs[3]).toHaveAttribute('aria-selected', 'true')
    expect(runtime.start).not.toHaveBeenCalled()
  })

  it('任务记录支持搜索，查看记录只切换任务而不重新执行', async () => {
    runtime.task = dispatchTask()
    runtime.task.targets[0]!.environment = { name: 'Build' }
    renderDock(4)
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.taskList' }))
    const search = await screen.findByLabelText('commandDispatch.searchHistory')
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(screen.getByText('commandDispatch.noHistoryMatches')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'build' } })
    expect(screen.getByRole('button', { name: /example.*commandDispatch.targetCount:4/ })).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'example' } })
    const record = screen.getByRole('button', { name: /example.*commandDispatch.targetCount:4/ })
    record.focus()
    fireEvent.click(record)
    expect(runtime.selectTask).toHaveBeenCalledWith('task-1')
    expect(runtime.start).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'commandDispatch.taskList' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: 'commandDispatch.taskList' })).toHaveFocus()
  })

  it('任务记录通过 Escape 收起并归还焦点，不触发外层抽屉或执行动作', async () => {
    runtime.task = dispatchTask()
    const outerKeyDown = vi.fn()
    renderDock(4, undefined, undefined, outerKeyDown)
    const trigger = screen.getByRole('button', { name: 'commandDispatch.taskList' })
    fireEvent.click(trigger)
    const search = await screen.findByLabelText('commandDispatch.searchHistory')
    search.focus()
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(trigger).toHaveFocus()
    expect(outerKeyDown).not.toHaveBeenCalled()
    expect(runtime.selectTask).not.toHaveBeenCalled()
    expect(runtime.start).not.toHaveBeenCalled()
    fireEvent.click(trigger)
    fireEvent.keyDown(trigger, { key: 'Escape' })
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(outerKeyDown).not.toHaveBeenCalled()
  })

  it('中断单个目标与整个任务保持独立入口', () => {
    runtime.task = {
      ...dispatchTask(), status: 'running', interruptible: true,
      targets: [dispatchTarget('session-1', 'running', false), dispatchTarget('session-2', 'queued', false)],
    }
    renderDock()
    fireEvent.click(screen.getByRole('button', { name: 'commandDispatch.interruptTarget' }))
    expect(runtime.interruptTarget).toHaveBeenCalledWith('session-1')
    expect(runtime.interruptTask).not.toHaveBeenCalled()
    const interruptAll = screen.getByRole('button', { name: 'commandDispatch.interruptAll' })
    expect(interruptAll).toHaveTextContent(/^$/)
    fireEvent.click(interruptAll)
    expect(runtime.interruptTask).toHaveBeenCalledOnce()
  })
})

function environmentRuntime(): Session['ssh_runtime'] {
  return {
    status: 'ready', platform: 'linux', linux_tools: true, isolated_command: false, directory_follow: true,
    tools: { command_mode: 'interactive', supports_isolated: true, execution_environment: true, shells: ['sh'],
      inventory: true, aliases: true, crontab: true, docker: true, services: true, firewall: true },
  }
}

function renderDock(
  sessionCount = 2,
  resolveSessionTitle: (session: Session) => string = (item) => `会话 ${item.id.slice(-1)}`,
  onJumpToSession = vi.fn(),
  onOuterKeyDown?: KeyboardEventHandler<HTMLDivElement>,
  runtime?: Session['ssh_runtime'],
  profile?: string,
  secondRuntime?: Session['ssh_runtime'],
  secondProfile?: string,
) {
  const sessions: Session[] = Array.from({ length: sessionCount }, (_, index) => (
    session(`session-${index + 1}`, `host-${index + 1}`)
  ))
  if (sessions[0] && runtime) sessions[0].ssh_runtime = runtime
  if (sessions[1] && secondRuntime) sessions[1].ssh_runtime = secondRuntime
  if (sessions[0] && profile) sessions[0].ssh_profile_id = profile
  if (sessions[1] && secondProfile) sessions[1].ssh_profile_id = secondProfile
  const hosts: Host[] = Array.from({ length: sessionCount }, (_, index) => {
    if (index === 0) return host('host-1', '阿里云-上海', 'root', '203.0.113.7', 22)
    if (index === 1) return host('host-2', '测试2', 'tester', '198.51.100.9', 2222)
    return host(`host-${index + 1}`, `测试${index + 1}`, 'root', `192.0.2.${index + 1}`, 22)
  })
  return render(
    <ConfigProvider theme={{ token: { motion: false } }}><AntdApp>
      <div onKeyDown={onOuterKeyDown}>
        <CommandDispatchDock
          directory={{ sessions, sshAccessProfiles: [], hostAssets: [], groups: [] }}
          sessions={sessions}
          hosts={hosts}
          activeSession={sessions[0]!}
          terminalSettings={{
            font_size: 14,
            line_height: 1.2,
            letter_spacing: 0,
            scrollback: 5_000,
          } as never}
          theme="dark"
          resolveSessionTitle={resolveSessionTitle}
          onJumpToSession={onJumpToSession}
        />
      </div>
    </AntdApp></ConfigProvider>,
  )
}

function session(id: string, hostId: string): Session {
  return {
    id,
    host_id: hostId,
    kind: 'ssh',
    origin: 'app',
    status: 'connected',
    started_at: '2026-08-12T00:00:00Z',
    pty_cols: 120,
    pty_rows: 32,
  }
}

function host(
  id: string,
  name: string,
  username: string,
  address: string,
  port: number,
): Host {
  return {
    id,
    name,
    username,
    address,
    port,
    platform: 'linux',
    group_id: 'group-1',
    auth_method: 'password',
    credential_id: 'credential-1',
    tags: [],
    favorite: false,
    fingerprint_policy: 'strict',
  }
}

function dispatchTask(): CommandDispatchTask {
  return {
    id: 'task-1',
    client_request_id: 'request-1',
    revision: 1,
    scope: 'selected',
    status: 'partial_failed',
    command: 'example',
    target_session_ids: ['session-1', 'session-2', 'session-3', 'session-4'],
    targets: [
      dispatchTarget('session-1', 'succeeded', true, 0),
      dispatchTarget('session-2', 'failed', true, 7),
      dispatchTarget('session-3', 'completed_unknown', false),
      dispatchTarget('session-4', 'rejected', false),
    ],
    total_targets: 4,
    completed_targets: 4,
    succeeded_targets: 1,
    failed_targets: 1,
    interrupted_targets: 0,
    rejected_targets: 1,
    unknown_targets: 1,
    interruptible: false,
    created_at: '2026-08-12T00:00:00Z',
  }
}

function dispatchTarget(
  sessionId: string,
  status: CommandDispatchTargetStatus,
  exitCodeKnown: boolean,
  exitCode?: number,
) {
  return {
    session_id: sessionId,
    index: Number(sessionId.slice(-1)) - 1,
    status,
    status_message: status,
    input_lock: { locked: false },
    exit_code_known: exitCodeKnown,
    ...(exitCode === undefined ? {} : { exit_code: exitCode }),
    output_stream: {
      epoch: '00000000000000000000000000000000',
      oldest_offset: '0',
      next_offset: '0',
      resume_offset: '0',
      truncated: false,
    },
  }
}
