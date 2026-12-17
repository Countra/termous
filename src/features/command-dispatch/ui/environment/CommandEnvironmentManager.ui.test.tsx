import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { CommandTemplateInfo } from '#entities/command-dispatch'
import type { SSHAccessProfile } from '#entities/ssh-access-profile'
import { TermousApiError } from '#shared/api'
import { CommandEnvironmentManager, type CommandEnvironmentDirectory } from './CommandEnvironmentManager'
import { filterCatalog, initialFilters, profileDirectory } from './catalog'

const runtime = vi.hoisted(() => ({
  api: {
    environmentCatalog: vi.fn(), environmentTemplate: vi.fn(), templateBindings: vi.fn(),
    saveEnvironmentTemplate: vi.fn(), changeTemplateBindings: vi.fn(), deleteEnvironmentTemplate: vi.fn(),
    environmentPreset: vi.fn(), createEnvironmentPreset: vi.fn(), updateEnvironmentPreset: vi.fn(),
    takeOverEnvironment: vi.fn(), subscribeEnvironmentChanges: vi.fn(),
  },
}))

vi.mock('../../runtime/commandDispatchContext', () => ({ useCommandDispatchRuntime: () => runtime }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const profile: SSHAccessProfile = {
  id: 'p', host_id: 'h', name: 'Frontend', address: 'example.org', port: 22, username: 'user', auth_method: 'password',
  credential_id: '', fingerprint_policy: 'confirm_on_change', is_default: false, sort_order: 1, created_at: '', updated_at: '',
}
const directory: CommandEnvironmentDirectory = {
  hostAssets: [{ id: 'h', name: 'Shanghai', group_id: '', tags: [], platform: 'linux', favorite: false, created_at: '', updated_at: '' }],
  sshAccessProfiles: [profile, { ...profile, id: 'p2', name: 'Backend', is_default: true }],
  sessions: [], groups: [],
}
const template: CommandTemplateInfo = {
  id: 't', name: 'Build', revision: 2, platforms: ['linux'], variable_names: ['MODE'], cwd: '/srv',
  bindings: [{ id: 'link', ssh_profile_id: 'p', revision: 1 }],
}
const preset = { id: 'preset', name: 'Docs', revision: 1, ssh_profile_id: 'p2' }
const snapshot = { revision: 2, impact_token: 'current', items: template.bindings }
const onClose = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [template], presets: [preset],
    route_tokens: { p: 'route-1', p2: 'route-2' } })
  runtime.api.environmentTemplate.mockResolvedValue({ ...template, env: { MODE: 'test-value' } })
  runtime.api.templateBindings.mockResolvedValue(snapshot)
})

it('筛选和计数仅按同一条关联匹配主机、配置和连接状态，不把隐藏的本机列为普通选项', () => {
  const profiles = profileDirectory({
    ...directory, localHostId: 'hidden',
    hostAssets: [...directory.hostAssets, { ...directory.hostAssets[0]!, id: 'hidden' }],
    sshAccessProfiles: [...directory.sshAccessProfiles, { ...profile, id: 'hidden-p', host_id: 'hidden' }],
  })
  expect([...profiles.keys()]).toEqual(['p', 'p2'])
  const catalog = { templates: [{ ...template, bindings: [
    ...template.bindings, { ssh_profile_id: 'p2', id: 'link-2', revision: 1, route_changed: true },
  ] }], presets: [preset] }
  const filters = { ...initialFilters('p2'), host: 'h', binding: 'changed' }
  expect(filterCatalog(catalog, profiles, filters).items).toEqual([catalog.templates[0]])
  expect(filterCatalog(catalog, profiles, { ...filters, profile: 'p' }).items).toEqual([])
  expect(filterCatalog(catalog, profiles, { ...filters, binding: '', kind: 'preset' }).counts).toEqual({
    all: 2, template: 1, preset: 1,
  })
})

const managed = { ...template, ownership: { source: 'builtin_agent' as const, creator_name: 'Review', managed_by_user: false } }

it('创建来源与当前管理者独立筛选，接管后仍能按原来源和名称查找', () => {
  const taken = { ...managed, ownership: { ...managed.ownership, managed_by_user: true } }
  const catalog = { presets: [preset], templates: [taken] }
  const filters = { ...initialFilters(), source: 'builtin_agent', manager: 'user', query: 'review' }
  expect(filterCatalog(catalog, profileDirectory(directory), filters).items).toEqual([taken])
  expect(filterCatalog(catalog, profileDirectory(directory), { ...filters, manager: 'builtin_agent' }).items).toEqual([])
})

it('接管自动化创建的模板须确认影响范围，提交原版本和绑定凭据', async () => {
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [managed], presets: [] })
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByLabelText('commandEnvironmentManager.more'))
  fireEvent.click(await screen.findByText('commandEnvironmentManager.takeOver'))
  await screen.findByText('commandEnvironmentManager.takeOverImpact')
  expect(runtime.api.takeOverEnvironment).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'commandEnvironmentManager.takeOver' }))
  await waitFor(() => expect(runtime.api.takeOverEnvironment).toHaveBeenCalledWith('t', 2, 'current'))
  expect(runtime.api.environmentTemplate).not.toHaveBeenCalled()
})

it('修改自动化模板默认接管，保留原管理者必须提示直接读取更新值', async () => {
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [managed], presets: [] })
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('app.edit'))
  const option = await screen.findByLabelText('commandEnvironmentManager.manageOnSave')
  expect(option).toBeChecked()
  fireEvent.click(option)
  expect(screen.getByRole('alert')).toHaveTextContent('commandEnvironmentManager.keepManagerWarning')
  fireEvent.change(screen.getByLabelText('commandDispatch.environment.value'), { target: { value: 'new-value' } })
  fireEvent.click(screen.getByText('app.save'))
  fireEvent.click(await screen.findByText('app.update'))
  await waitFor(() => expect(runtime.api.saveEnvironmentTemplate).toHaveBeenCalledWith('t', expect.objectContaining({
    keep_manager: true, env: { MODE: 'new-value' }, expected_revision: 2,
  })))
})

it('目录事件不重置搜索和草稿，编辑中的版本失效时阻止覆盖', async () => {
  const unsubscribe = vi.fn()
  runtime.api.subscribeEnvironmentChanges.mockReturnValue(unsubscribe)
  const view = render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  const search = await screen.findByLabelText('commandEnvironmentManager.search')
  fireEvent.change(search, { target: { value: 'build' } })
  fireEvent.click(screen.getByText('app.edit'))
  const name = await screen.findByLabelText('commandEnvironmentManager.name')
  fireEvent.change(name, { target: { value: 'My draft' } })
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [{ ...template, revision: 3 }], presets: [] })
  act(() => { runtime.api.subscribeEnvironmentChanges.mock.calls[0]![0]() })
  await screen.findByText('commandEnvironmentManager.draftConflict')
  expect(name).toHaveValue('My draft')
  expect(search).toHaveValue('build')
  expect(screen.getByRole('button', { name: 'app.save' })).toBeDisabled()
  view.unmount()
  expect(unsubscribe).toHaveBeenCalledOnce()
})

it('管理者改名导致条目移出搜索结果时保留编辑资格，原管理者被移除后阻止旧草稿保存', async () => {
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [managed], presets: [] })
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  const search = await screen.findByLabelText('commandEnvironmentManager.search')
  fireEvent.change(search, { target: { value: 'review' } })
  fireEvent.click(screen.getByText('app.edit'))
  const name = await screen.findByLabelText('commandEnvironmentManager.name')
  fireEvent.change(name, { target: { value: 'Draft' } })
  const renamed = { ...managed, ownership: { ...managed.ownership, creator_name: 'Another' } }
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [renamed], presets: [] })
  const refresh = runtime.api.subscribeEnvironmentChanges.mock.calls[0]![0]
  await act(async () => { refresh() })
  expect(name).toHaveValue('Draft')
  expect(screen.getByRole('button', { name: 'app.save' })).toBeEnabled()
  const removed = { ...renamed, ownership: { ...renamed.ownership, removed: true, managed_by_user: true } }
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [removed], presets: [] })
  await act(async () => { refresh() })
  expect(screen.getByText('commandEnvironmentManager.draftConflict')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'app.save' })).toBeDisabled()
})

it('按非默认 SSH 配置和变量名筛选，预览不请求正文，取消编辑保护草稿', async () => {
  render(<CommandEnvironmentManager directory={directory} initialProfileId="p" onClose={onClose} />)
  await screen.findByText('MODE')
  expect(screen.queryByText('Docs')).toBeNull()
  expect(runtime.api.environmentTemplate).not.toHaveBeenCalled()
  const query = screen.getByLabelText('commandEnvironmentManager.search')
  fireEvent.change(query, { target: { value: 'shanghai mode' } })
  expect(screen.getByText('MODE')).toBeInTheDocument()
  fireEvent.change(query, { target: { value: 'test-value' } })
  expect(screen.getByText('commandEnvironmentManager.noMatch')).toBeInTheDocument()
  fireEvent.change(query, { target: { value: '' } })
  fireEvent.click(screen.getByText('app.edit'))
  fireEvent.change(await screen.findByLabelText('commandEnvironmentManager.name'), { target: { value: 'Next' } })
  expect(screen.getByText('app.edit').closest('[data-editor-mode]')).toHaveAttribute('data-editor-mode', 'edit')
  expect(screen.getByLabelText('commandDispatch.environment.value')).toHaveAttribute('type', 'password')
  fireEvent.click(screen.getByText('app.cancel'))
  fireEvent.click(await screen.findByText('hosts.discardAndContinue'))
  expect(screen.queryByDisplayValue('test-value')).toBeNull()
  expect(runtime.api.saveEnvironmentTemplate).not.toHaveBeenCalled()
})

it('还原模板内容后不重复升级版本，取消不再误报草稿', async () => {
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('app.edit'))
  const value = await screen.findByLabelText('commandDispatch.environment.value')
  const save = screen.getByRole('button', { name: 'app.save' })
  expect(save).toBeDisabled()
  fireEvent.change(value, { target: { value: 'changed' } })
  expect(save).toBeEnabled()
  fireEvent.change(value, { target: { value: 'test-value' } })
  fireEvent.change(screen.getByLabelText('commandEnvironmentManager.name'), { target: { value: ' Build ' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'commandDispatch.environment.paths' }), { target: { value: '\n' } })
  expect(save).toBeDisabled()
  fireEvent.click(screen.getByText('app.cancel'))
  expect(screen.getByText('MODE')).toBeInTheDocument()
  expect(runtime.api.templateBindings).not.toHaveBeenCalled()
  expect(runtime.api.saveEnvironmentTemplate).not.toHaveBeenCalled()
})

it('网关切换后立即关闭旧窗口，不带入先前的编辑内容', async () => {
  const original = runtime.api
  const view = render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('app.edit'))
  const value = await screen.findByLabelText('commandDispatch.environment.value')
  fireEvent.change(value, { target: { value: 'changed' } })
  try {
    runtime.api = { ...original, environmentCatalog: vi.fn() }
    view.rerender(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
    expect(onClose).toHaveBeenCalledOnce()
    expect(value).not.toBeInTheDocument()
    expect(runtime.api.environmentCatalog).not.toHaveBeenCalled()
  } finally {
    runtime.api = original
  }
})

it('更新模板确认最新关联范围，统一使用命令权限', async () => {
  runtime.api.saveEnvironmentTemplate.mockResolvedValue(template)
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('app.edit'))
  fireEvent.change(await screen.findByLabelText('commandEnvironmentManager.name'), { target: { value: 'Next' } })
  fireEvent.click(screen.getByText('app.save'))
  await screen.findByText('commandEnvironmentManager.updateImpact')
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(runtime.api.saveEnvironmentTemplate).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('app.update'))
  await waitFor(() => expect(runtime.api.saveEnvironmentTemplate).toHaveBeenCalledWith('t', expect.objectContaining({
    name: 'Next', env: { MODE: 'test-value' }, expected_revision: 2, impact_token: 'current',
  })))
})

it('刷新时保留输入框和详情，重排后仍显示原选择，刷新失败可重试', async () => {
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  const search = await screen.findByLabelText('commandEnvironmentManager.search')
  fireEvent.change(search, { target: { value: 'build' } })
  const heading = screen.getByRole('heading', { name: 'Build' })
  const reload = screen.getByLabelText('app.reload')
  const edit = screen.getByText('app.edit').closest('button')
  let finish!: () => void
  runtime.api.environmentCatalog.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ templates: [
      { ...template, id: 'other', name: 'Build first' }, { ...template, name: 'Build updated' },
    ], presets: [] })
  }))
  fireEvent.click(reload)
  expect(reload).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByRole('button', { name: 'commandEnvironmentManager.create' })).toBeDisabled()
  expect(edit).toBeDisabled()
  expect(heading).toBeInTheDocument()
  expect(screen.queryByText('commandEnvironmentManager.loading')).toBeNull()
  fireEvent.click(reload)
  expect(runtime.api.environmentCatalog).toHaveBeenCalledTimes(2)
  finish()
  await waitFor(() => expect(heading).toHaveTextContent('Build updated'))
  expect(search).toHaveValue('build')
  expect(edit).toBeEnabled()

  runtime.api.environmentCatalog.mockRejectedValueOnce(new Error('刷新失败'))
  fireEvent.click(reload)
  await screen.findByText('commandEnvironmentManager.refreshFailed')
  expect(heading).toHaveTextContent('Build updated')
  expect(edit).toBeDisabled()
  fireEvent.click(reload)
  await waitFor(() => expect(edit).toBeEnabled())
  expect(heading).toHaveTextContent(/^Build$/)
  expect(screen.queryByText('commandEnvironmentManager.refreshFailed')).toBeNull()
})

it('首次加载失败可重试，关闭时取消正在进行的刷新', async () => {
  runtime.api.environmentCatalog.mockRejectedValueOnce(new Error('暂不可用'))
  const view = render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('app.retry'))
  await screen.findByText('MODE')
  runtime.api.environmentCatalog.mockImplementationOnce(() => new Promise(() => {}))
  fireEvent.click(screen.getByLabelText('app.reload'))
  const signal = runtime.api.environmentCatalog.mock.lastCall?.[1].signal
  expect(signal.aborted).toBe(false)
  view.unmount()
  expect(signal.aborted).toBe(true)
})

it('首次使用可直接创建全局模板，没有 SSH 配置时不能创建专属预设', async () => {
  runtime.api.environmentCatalog.mockResolvedValueOnce({ templates: [], presets: [] })
  render(<CommandEnvironmentManager directory={{ ...directory, sshAccessProfiles: [] }} onClose={onClose} />)
  expect(await screen.findByRole('button', { name: /commandEnvironmentManager.newPreset/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /commandEnvironmentManager.newTemplate/ }))
  expect(await screen.findByLabelText('commandEnvironmentManager.name')).toHaveValue('')
  expect(screen.getByText('app.add').closest('[data-editor-mode]')).toHaveAttribute('data-editor-mode', 'create')
  expect(runtime.api.environmentTemplate).not.toHaveBeenCalled()
})

it('翻页切换到该页首项，清除过滤后保留可见选择', async () => {
  runtime.api.environmentCatalog.mockResolvedValueOnce({
    templates: Array.from({ length: 42 }, (_, index) => ({ ...template, id: 't' + index, name: 'Build ' + index })), presets: [],
  })
  render(<CommandEnvironmentManager directory={directory} initialProfileId="p" onClose={onClose} />)
  fireEvent.click(await screen.findByRole('button', { name: 'commandEnvironmentManager.next' }))
  expect(screen.getByRole('heading', { name: 'Build 40' })).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('commandEnvironmentManager.clearOne'))
  expect(screen.getByRole('button', { name: /Build 40/, pressed: true })).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('commandEnvironmentManager.previous'))
  expect(screen.getByRole('heading', { name: 'Build 0' })).toBeInTheDocument()
})

it('另存为专属预设只复制内容并确认目标', async () => {
  runtime.api.createEnvironmentPreset.mockResolvedValue(preset)
  render(<CommandEnvironmentManager directory={directory} initialProfileId="p" onClose={onClose} />)
  fireEvent.click(await screen.findByRole('button', { name: 'commandEnvironmentManager.more' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'commandEnvironmentManager.savePreset' }))
  fireEvent.click(await screen.findByText('app.save'))
  await waitFor(() => expect(runtime.api.createEnvironmentPreset).toHaveBeenCalledWith(expect.objectContaining({
    ssh_profile_id: 'p', route_confirmation: 'route-1', env: { MODE: 'test-value' },
  })))
  expect(runtime.api.saveEnvironmentTemplate).not.toHaveBeenCalled()
})

it('命令台通过当前关联定位模板，未编辑时不读取变量值', async () => {
  runtime.api.environmentCatalog.mockResolvedValueOnce({ templates: [
    { ...template, id: 'other', name: 'First', bindings: [] }, template,
  ], presets: [] })
  render(<CommandEnvironmentManager directory={directory} initialPresetId="link" onClose={onClose} />)
  expect(await screen.findByRole('heading', { name: 'Build' })).toBeInTheDocument()
  expect(runtime.api.environmentTemplate).not.toHaveBeenCalled()
})

it('按 Escape 收起新建菜单并将焦点还给按钮，保留执行环境窗口', async () => {
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  await screen.findByText('MODE')
  const create = screen.getByRole('button', { name: 'commandEnvironmentManager.create' })
  expect(create).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(create)
  const menu = await screen.findByRole('menu')
  expect(create).toHaveAttribute('aria-expanded', 'true')
  fireEvent.keyDown(menu, { key: 'Escape', keyCode: 27 })
  expect(create).toHaveAttribute('aria-expanded', 'false')
  expect(create).toHaveFocus()
  expect(onClose).not.toHaveBeenCalled()
})

it('从 SSH 配置新建模板只发送已选择配置的路由确认', async () => {
  runtime.api.saveEnvironmentTemplate.mockResolvedValue(template)
  render(<CommandEnvironmentManager directory={directory} initialProfileId="p" onClose={onClose} />)
  await screen.findByText('MODE')
  fireEvent.click(screen.getByRole('button', { name: 'commandEnvironmentManager.create' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'commandEnvironmentManager.newTemplate' }))
  fireEvent.change(await screen.findByLabelText('commandEnvironmentManager.name'), { target: { value: 'New' } })
  fireEvent.click(screen.getByText('app.save'))
  await waitFor(() => expect(runtime.api.saveEnvironmentTemplate).toHaveBeenCalledWith('', expect.objectContaining({
    ssh_profile_ids: ['p'], route_tokens: { p: 'route-1' },
  })))
})

it('模板更新为不兼容的平台时标记受影响的配置', async () => {
  const online: CommandEnvironmentDirectory = { ...directory, sessions: [{
    id: 's', kind: 'ssh', status: 'connected', ssh_profile_id: 'p', origin: 'app', started_at: '', pty_cols: 80, pty_rows: 24,
    ssh_runtime: { status: 'ready', platform: 'linux', directory_follow: true, isolated_command: true, linux_tools: true },
  }] }
  render(<CommandEnvironmentManager directory={online} initialProfileId="p" onClose={onClose} />)
  fireEvent.click(await screen.findByText('app.edit'))
  fireEvent.change(await screen.findByLabelText('commandDispatch.environment.cwd'), { target: { value: 'C:\\Work' } })
  fireEvent.click(screen.getByText('app.save'))
  expect(await screen.findByText('commandEnvironmentManager.mismatch')).toBeInTheDocument()
  expect(runtime.api.saveEnvironmentTemplate).not.toHaveBeenCalled()
})

it('专属预设路由改变仍要求二次确认', async () => {
  const changed = { ...preset, route_changed: true, route_confirmation: 'route-token' }
  runtime.api.environmentCatalog.mockResolvedValue({ templates: [], presets: [changed] })
  runtime.api.environmentPreset.mockResolvedValue(changed)
  runtime.api.updateEnvironmentPreset.mockResolvedValue({ ...preset, revision: 2 })
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('app.edit'))
  fireEvent.click(await screen.findByText('app.save'))
  await screen.findByText('commandEnvironmentManager.relinkTitle')
  expect(runtime.api.updateEnvironmentPreset).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('commandEnvironmentManager.relinkSave'))
  await waitFor(() => expect(runtime.api.updateEnvironmentPreset).toHaveBeenCalledWith('preset', expect.objectContaining({
    ssh_profile_id: 'p2', expected_revision: 1, route_confirmation: 'route-token',
  })))
})

it('编辑关联时目标上线或被删除，保留选择并区分不兼容和不可用', async () => {
  const view = render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('commandEnvironmentManager.manageBindings'))
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'commandEnvironmentManager.addProfiles' }))
  fireEvent.click(await screen.findByText('Shanghai · Backend · user@example.org:22'))
  const save = screen.getByRole('button', { name: 'app.save' })
  expect(save).toBeEnabled()
  const online: CommandEnvironmentDirectory = { ...directory, sessions: [{
    id: 's', kind: 'ssh', status: 'connected', ssh_profile_id: 'p2', origin: 'app', started_at: '', pty_cols: 80, pty_rows: 24,
    ssh_runtime: { status: 'ready', platform: 'windows', directory_follow: false, isolated_command: true, linux_tools: false },
  }] }
  view.rerender(<CommandEnvironmentManager directory={online} onClose={onClose} />)
  expect(save).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('commandEnvironmentManager.mismatch')
  view.rerender(<CommandEnvironmentManager directory={{ ...directory, sshAccessProfiles: [profile] }} onClose={onClose} />)
  expect(save).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent('commandEnvironmentManager.missingProfile')
  expect(screen.getByRole('combobox', { name: 'commandEnvironmentManager.addProfiles' })).toBeInTheDocument()
})

it('撤销全部解绑时取消编辑无需确认', async () => {
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('commandEnvironmentManager.manageBindings'))
  fireEvent.click(await screen.findByText('commandEnvironmentManager.unlink'))
  fireEvent.click(screen.getByText('commandEnvironmentManager.undoRemove'))
  expect(screen.getByRole('button', { name: 'app.save' })).toBeDisabled()
  fireEvent.click(screen.getByText('app.cancel'))
  expect(screen.getByText('MODE')).toBeInTheDocument()
  expect(runtime.api.changeTemplateBindings).not.toHaveBeenCalled()
})

it('解绑基于关联 ID 和快照提交，冲突时保留草稿', async () => {
  runtime.api.changeTemplateBindings.mockRejectedValueOnce(new TermousApiError('已变化', 'COMMAND_DISPATCH_TARGET_REJECTED', 409))
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByText('commandEnvironmentManager.manageBindings'))
  fireEvent.click(await screen.findByText('commandEnvironmentManager.unlink'))
  fireEvent.click(screen.getByText('app.save'))
  await screen.findByText('commandEnvironmentManager.unlinkTitle')
  fireEvent.click(screen.getByText('commandEnvironmentManager.unlink'))
  await screen.findByText('commandEnvironmentManager.stale')
  expect(screen.getByText('commandEnvironmentManager.undoRemove')).toBeInTheDocument()
  expect(runtime.api.changeTemplateBindings).toHaveBeenCalledWith('t', {
    expected_revision: 2, impact_token: 'current', add: [], remove: ['link'],
  })
  expect(runtime.api.environmentTemplate).not.toHaveBeenCalled()
})

it('删除前重新检查版本，版本变化中止并允许刷新', async () => {
  runtime.api.templateBindings.mockResolvedValueOnce({ ...snapshot, revision: 3 })
  render(<CommandEnvironmentManager directory={directory} onClose={onClose} />)
  fireEvent.click(await screen.findByRole('button', { name: 'commandEnvironmentManager.more' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'app.delete' }))
  await screen.findByText('commandEnvironmentManager.stale')
  expect(runtime.api.deleteEnvironmentTemplate).not.toHaveBeenCalled()
  fireEvent.click(screen.getByLabelText('app.reload'))
  await waitFor(() => expect(runtime.api.environmentCatalog).toHaveBeenCalledTimes(2))
})
