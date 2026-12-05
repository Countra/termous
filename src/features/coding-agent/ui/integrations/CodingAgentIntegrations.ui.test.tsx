import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { CodingAgentIntegration } from '#common/coding-agent'
import type { SkillInstallBridge, SkillInstallation, SkillSessionTarget } from '#common/contracts'
import type { CodexMcpChange } from '#entities/coding-agent'
import { renderWithFeedback } from '../../../../test/renderWithFeedback'
import { CodingAgentIntegrations } from './CodingAgentIntegrations'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const target: SkillSessionTarget = { session_id: 'thread', engine_id: 'codex', source_id: 'local', generation: 'active' }
const root = 'D:\\project'
const directory = `${root}\\.agents\\skills`
const missing: SkillInstallation = { id: 'project', client: 'codex', base_directory: root, target_directory: directory,
  available_version: '1.1.1', items: [{ name: 'termous-files', state: 'missing' }] }
const entryName = 'codingAgent.integrations.entryTitle'
const mcpSection = 'codingAgent.integrations.mcpSection'
const skillsSection = 'codingAgent.integrations.skillsTitle'

function openDetails() {
  fireEvent.click(screen.getByRole('button', { name: entryName }))
  return screen.getByRole('dialog', { name: entryName })
}

function fixture() {
  const install = vi.fn<SkillInstallBridge['install']>().mockResolvedValue({ ok: true, value: { target_directory: directory, items: [{ name: 'termous-files', status: 'installed' }] } })
  const prepare = vi.fn<NonNullable<SkillInstallBridge['management']>['prepare']>().mockResolvedValue({ ok: true, value: {
    id: 'plan', client: 'codex', base_directory: root, target_directory: directory, skills: [{ name: 'termous-files', exists: false }],
  } })
  const inspectSession = vi.fn<NonNullable<SkillInstallBridge['management']>['inspectSession']>().mockResolvedValue({ ok: true, value: missing })
  const bridge: SkillInstallBridge = {
    install, selectDirectory: vi.fn(), management: { prepare, inspectSession, history: vi.fn(), remember: vi.fn(), relocate: vi.fn() },
  }
  return { bridge, prepare, install, inspectSession }
}

it('两个页签分别展示状态，MCP 异常可从详情跳转设置', async () => {
  const data = fixture()
  data.inspectSession.mockReturnValue(new Promise(() => undefined))
  let skillSignal: AbortSignal | undefined
  const inspect = vi.fn((_scope, _id, kind, _reload, signal?: AbortSignal): Promise<CodingAgentIntegration> => {
    if (kind === 'mcp') return Promise.resolve({ state: 'unauthorized' })
    skillSignal = signal
    return new Promise(() => undefined)
  })
  const open = vi.fn()
  const view = render(<CodingAgentIntegrations target={target} gateway={{ integration: inspect }} bridge={data.bridge} loaded active onOpenMCP={open} />)
  const entry = screen.getByRole('button', { name: entryName })
  expect(screen.getAllByRole('button')).toHaveLength(1)
  expect(entry).toHaveTextContent(/^$/)
  await waitFor(() => expect(entry).toHaveAttribute('aria-description', 'codingAgent.integrations.entryAttention'))
  const details = within(openDetails())
  const mcp = details.getByRole('tab', { name: mcpSection })
  expect(mcp).toHaveAttribute('aria-selected', 'true')
  expect(details.getByRole('tabpanel', { name: mcpSection })).toHaveTextContent('codingAgent.integrations.mcp.unauthorized')
  fireEvent.click(details.getByRole('tab', { name: skillsSection }))
  expect(details.getByRole('tabpanel', { name: skillsSection })).toHaveTextContent('codingAgent.integrations.skills.checking')
  fireEvent.click(mcp)
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(details.getByRole('button', { name: 'codingAgent.integrations.mcpOpenSettings' }))
  expect(open).toHaveBeenCalledTimes(1)
  expect(entry).toHaveAttribute('aria-expanded', 'false')
  view.unmount()
  expect(skillSignal?.aborted).toBe(true)
})

it('首次查看有更新的 Skills，记住手动切换的页签且复用检查结果', async () => {
  const data = fixture()
  data.inspectSession.mockResolvedValue({ ok: true, value: { ...missing, items: [{ name: 'termous-files', state: 'update' }] } })
  const inspect = vi.fn().mockResolvedValue({ state: 'available' })
  render(<CodingAgentIntegrations target={target} gateway={{ integration: inspect }} bridge={data.bridge} loaded active onOpenMCP={vi.fn()} />)
  const entry = screen.getByRole('button', { name: entryName })
  await waitFor(() => expect(entry).toHaveAttribute('aria-description', 'codingAgent.integrations.entryAttention'))
  const dialog = openDetails()
  const details = within(dialog)
  expect(details.getByRole('tab', { name: skillsSection })).toHaveAttribute('aria-selected', 'true')
  fireEvent.click(details.getByRole('tab', { name: mcpSection }))
  fireEvent.keyDown(dialog, { key: 'Escape' })
  expect(within(openDetails()).getByRole('tab', { name: mcpSection })).toHaveAttribute('aria-selected', 'true')
  expect(inspect).toHaveBeenCalledTimes(2)
  expect(data.inspectSession).toHaveBeenCalledTimes(1)
})

it('没有 Skills 桥接时仍可检查 MCP，未加载的会话不发起请求', async () => {
  const inspect = vi.fn().mockResolvedValue({ state: 'available', server_name: 'termous' })
  const gateway = { integration: inspect }
  const view = render(<CodingAgentIntegrations target={target} gateway={gateway} loaded={false} active onOpenMCP={vi.fn()} />)
  const details = within(openDetails())
  expect(inspect).not.toHaveBeenCalled()
  expect(details.getByRole('region', { name: mcpSection })).toHaveTextContent('codingAgent.integrations.mcp.unloaded')
  expect(details.queryByRole('region', { name: skillsSection })).not.toBeInTheDocument()

  view.rerender(<CodingAgentIntegrations target={target} gateway={gateway} loaded={false} active
    configuration={{ enabled: false, revision: 'disabled' }} onOpenMCP={vi.fn()} />)
  expect(details.getByRole('region', { name: mcpSection })).toHaveTextContent('codingAgent.integrations.mcp.disabled')
  expect(inspect).not.toHaveBeenCalled()

  view.rerender(<CodingAgentIntegrations target={target} gateway={gateway} loaded active onOpenMCP={vi.fn()} />)
  expect(await details.findByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()
  expect(inspect).toHaveBeenCalledTimes(1)
})

it('窗口聚焦和短时间返回会话复用缓存，授权修订与连接代次变化后重新检查', async () => {
  const gateway = { integration: vi.fn().mockResolvedValue({ state: 'available' }) }
  const props = { gateway, target, configuration: { enabled: true, revision: '1' }, loaded: true, active: true, onOpenMCP: vi.fn() }
  const view = render(<CodingAgentIntegrations {...props} />)
  const entry = screen.getByRole('button', { name: entryName })
  const details = within(openDetails())
  expect(await details.findByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()

  fireEvent(window, new Event('focus'))
  view.rerender(<CodingAgentIntegrations {...props} active={false} />)
  view.rerender(<CodingAgentIntegrations {...props} />)
  expect(entry).toHaveAttribute('aria-expanded', 'false')
  view.unmount()
  const reopened = render(<CodingAgentIntegrations {...props} target={{ ...target }} />)
  expect(within(openDetails()).getByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()
  expect(gateway.integration).toHaveBeenCalledTimes(1)

  reopened.rerender(<CodingAgentIntegrations {...props} configuration={{ enabled: true, revision: '2' }} />)
  await waitFor(() => expect(gateway.integration).toHaveBeenCalledTimes(2))
  reopened.rerender(<CodingAgentIntegrations {...props} configuration={{ enabled: false, revision: '3' }} />)
  expect(gateway.integration).toHaveBeenCalledTimes(2)
  reopened.rerender(<CodingAgentIntegrations {...props} target={{ ...target, generation: 'reconnected' }} />)
  await waitFor(() => expect(gateway.integration).toHaveBeenCalledTimes(3))
})

it('配置和授权变化只刷新匹配数据来源和注册项的会话缓存', async () => {
  let change: ((value: CodexMcpChange) => void) | undefined
  const gateway = {
    integration: vi.fn().mockResolvedValue({ state: 'available', server_name: 'custom', client_id: 'active-client', client_revision: 1 }),
    subscribeMcpChanges: (listener: (value: CodexMcpChange) => void) => {
      change = listener
      return () => { change = undefined }
    },
  }
  const initial = { enabled: true, revision: 'service', clientRevisions: new Map([['active-client', 1], ['other-client', 1]]) }
  const props = { gateway, target, loaded: true, active: true, onOpenMCP: vi.fn() }
  const view = render(<CodingAgentIntegrations {...props} configuration={initial} />)
  expect(await within(openDetails()).findByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()
  act(() => {
    change?.({ sourceId: 'another', name: 'custom' })
    change?.({ sourceId: target.source_id, name: 'unused' })
    change?.({ sourceId: target.source_id, name: 'unused', clientId: 'other-client' })
  })
  view.rerender(<CodingAgentIntegrations {...props} configuration={{ ...initial, clientRevisions: new Map([['active-client', 1], ['other-client', 2]]) }} />)
  expect(gateway.integration).toHaveBeenCalledTimes(1)
  act(() => change?.({ sourceId: target.source_id, name: 'custom' }))
  await waitFor(() => expect(gateway.integration).toHaveBeenCalledTimes(2))
})

it('客户端已删除时检查失败也不再展示旧的可用状态', async () => {
  const gateway = { integration: vi.fn()
    .mockResolvedValueOnce({ state: 'available', server_name: 'termous', client_id: 'active-client', client_revision: 1 })
    .mockRejectedValueOnce(new Error('探测超时')) }
  const configuration = { enabled: true, revision: 'service', clientRevisions: new Map([['active-client', 1]]) }
  const props = { gateway, target, configuration, loaded: true, active: true, onOpenMCP: vi.fn() }
  const view = render(<CodingAgentIntegrations {...props} />)
  const details = within(openDetails())
  expect(await details.findByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()

  view.rerender(<CodingAgentIntegrations {...props} configuration={{ ...configuration, clientRevisions: new Map() }} />)
  expect(await details.findByText('codingAgent.integrations.mcp.checkFailed')).toBeInTheDocument()
  expect(details.queryByText('codingAgent.integrations.mcpCached')).not.toBeInTheDocument()
  expect(gateway.integration).toHaveBeenCalledTimes(2)
})

it('会话已验证更新的授权版本时，滞后的客户端列表不会触发重查', async () => {
  const gateway = { integration: vi.fn().mockResolvedValue({
    state: 'available', server_name: 'termous', client_id: 'active-client', client_revision: 2,
  }) }
  const configuration = { enabled: true, revision: 'service', clientRevisions: new Map([['active-client', 1]]) }
  const props = { gateway, target, configuration, loaded: true, active: true, onOpenMCP: vi.fn() }
  const view = render(<CodingAgentIntegrations {...props} />)
  const details = within(openDetails())
  expect(await details.findByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()

  view.rerender(<CodingAgentIntegrations {...props} configuration={{ ...configuration, clientRevisions: new Map([['active-client', 2]]) }} />)
  expect(details.getByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()
  expect(gateway.integration).toHaveBeenCalledTimes(1)
})

it('连接中保持上次状态，窗口聚焦和计时器不会触发重试，异常可以手动检查', async () => {
  vi.useFakeTimers()
  try {
    const inspect = vi.fn().mockResolvedValueOnce({ state: 'connecting' }).mockResolvedValueOnce({ state: 'available' })
    const view = render(<CodingAgentIntegrations gateway={{ integration: inspect }} target={target} loaded active onOpenMCP={vi.fn()} />)
    const details = within(openDetails())
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const refresh = details.getByRole('button', { name: 'codingAgent.integrations.mcpRefresh' })
    expect(refresh).toBeEnabled()
    fireEvent(window, new Event('focus'))
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(inspect).toHaveBeenCalledTimes(1)

    fireEvent.click(refresh)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(inspect).toHaveBeenCalledTimes(2)
    expect(details.getByText('codingAgent.integrations.mcp.available')).toBeInTheDocument()
    view.unmount()
  } finally {
    vi.useRealTimers()
  }
})

it('手动刷新失败时保留上次结果，直到新检查明确返回授权异常', async () => {
  const inspect = vi.fn().mockResolvedValueOnce({ state: 'available', server_name: 'local_alias' })
    .mockRejectedValueOnce(new Error('超时')).mockResolvedValueOnce({ state: 'unauthorized' })
  await act(async () => {
    render(<CodingAgentIntegrations gateway={{ integration: inspect }} target={target} loaded active onOpenMCP={vi.fn()} />)
  })
  const entry = screen.getByRole('button', { name: entryName })
  const details = within(openDetails())
  expect(details.getByText('local_alias')).toBeInTheDocument()
  const refresh = details.getByRole('button', { name: 'codingAgent.integrations.mcpRefresh' })
  await act(async () => { fireEvent.click(refresh) })
  expect(inspect).toHaveBeenCalledTimes(2)
  expect(screen.getByText('codingAgent.integrations.mcp.checkFailed')).toBeInTheDocument()
  expect(screen.getByText('local_alias')).toBeInTheDocument()
  expect(entry).toHaveAttribute('aria-expanded', 'true')
  expect(entry).toHaveAttribute('aria-description', 'codingAgent.integrations.entryAttention')
  await act(async () => { fireEvent.click(refresh) })
  expect(inspect).toHaveBeenCalledTimes(3)
  expect(screen.getByText('codingAgent.integrations.mcp.unauthorized')).toBeInTheDocument()
  expect(screen.queryByText('local_alias')).not.toBeInTheDocument()
})

it('同一会话共享正在进行的检查，切走后取消请求并忽略迟到的结果', async () => {
  let finish: (result: CodingAgentIntegration) => void = () => undefined
  let signal: AbortSignal | undefined
  const inspect = vi.fn((_scope, id, _kind, _reload, current?: AbortSignal) => {
    if (id !== 'thread') return Promise.resolve<CodingAgentIntegration>({ state: 'unauthorized' })
    signal = current
    return new Promise<CodingAgentIntegration>(resolve => { finish = resolve })
  })
  const props = { gateway: { integration: inspect }, target, loaded: true, active: true, onOpenMCP: vi.fn() }
  const view = render(<><CodingAgentIntegrations {...props} /><CodingAgentIntegrations {...props} /></>)
  await waitFor(() => expect(inspect).toHaveBeenCalledTimes(1))
  view.rerender(<CodingAgentIntegrations {...props} target={{ ...target, session_id: 'another' }} />)
  expect(signal?.aborted).toBe(true)
  await act(async () => { finish({ state: 'available' }) })
  await waitFor(() => expect(screen.getByRole('button', { name: entryName })).toHaveAttribute('aria-description', 'codingAgent.integrations.entryAttention'))
  expect(inspect).toHaveBeenCalledTimes(2)
})

it('一键安装提交当前会话身份并强制重读引擎发现，Esc 关闭详情并回焦', async () => {
  const data = fixture()
  data.inspectSession.mockResolvedValueOnce({ ok: true, value: missing }).mockResolvedValue({ ok: true, value: {
    ...missing, installed_version: '1.1.1', items: [{ name: 'termous-files', state: 'current' }],
  } })
  const inspect = vi.fn((_scope, _id, kind, reload): Promise<CodingAgentIntegration> => Promise.resolve(kind === 'skills' && reload
    ? { state: 'available', skills: [{ id: 'files', name: 'termous-files', description: 'Files', enabled: true, path: `${directory}\\termous-files\\SKILL.md` }] }
    : { state: kind === 'mcp' ? 'disabled' : 'available' }))
  const props = { target, gateway: { integration: inspect }, bridge: data.bridge, loaded: true, onOpenMCP: vi.fn() }
  const { rerender } = renderWithFeedback(<CodingAgentIntegrations {...props} active />)
  const details = openDetails()
  await waitFor(() => expect(details).toHaveFocus())
  fireEvent.click(within(details).getByRole('tab', { name: skillsSection }))
  const skills = within(within(details).getByRole('tabpanel', { name: skillsSection }))
  fireEvent.click(await skills.findByRole('button', { name: 'settings.mcp.skills.install' }))
  await waitFor(() => expect(data.install).toHaveBeenCalledWith({ plan_id: 'plan', policy: 'safe' }))
  expect(data.prepare).toHaveBeenCalledWith({ session: target })
  await waitFor(() => expect(inspect).toHaveBeenCalledWith(target, target.session_id, 'skills', true, expect.any(AbortSignal)))
  const item = within(await skills.findByRole('listitem'))
  expect(await item.findByRole('img', { name: 'codingAgent.integrations.discovery.discovered' })).toBeInTheDocument()
  expect(skills.getByRole('listitem').textContent).toBe('termous-files')
  expect(skills.getByText('codingAgent.integrations.skills.installed')).toBeInTheDocument()
  const notice = await screen.findByText('settings.mcp.skills.manage.finished')
  expect(notice.closest('.ant-notification-topRight')).toBeInTheDocument()
  expect(details).not.toContainElement(notice)
  fireEvent.keyDown(details, { key: 'Escape' })
  const entry = screen.getByRole('button', { name: entryName })
  expect(entry).toHaveAttribute('aria-expanded', 'false')
  expect(entry).toHaveFocus()
  expect(notice).toBeVisible()

  rerender(<CodingAgentIntegrations {...props} active={false} />)
  await waitFor(() => expect(notice).not.toBeInTheDocument())
  rerender(<CodingAgentIntegrations {...props} active />)
  expect(screen.queryByText('settings.mcp.skills.manage.finished')).not.toBeInTheDocument()
})

it('磁盘检查失败时即使引擎仍在读取也会发出通知', async () => {
  const data = fixture()
  data.inspectSession.mockResolvedValue({ ok: false, error: 'permission_denied' })
  const inspect = vi.fn((_scope, _id, kind): Promise<CodingAgentIntegration> => kind === 'skills'
    ? new Promise(() => undefined) : Promise.resolve({ state: 'disabled' }))
  renderWithFeedback(<CodingAgentIntegrations target={target} gateway={{ integration: inspect }}
    bridge={data.bridge} loaded active onOpenMCP={vi.fn()} />)
  const details = within(openDetails())
  fireEvent.click(details.getByRole('tab', { name: skillsSection }))
  const message = await screen.findByRole('alert')
  expect(message).toHaveTextContent('settings.mcp.skills.checkFailed')
  expect(message.closest('.ant-notification-topRight')).toBeInTheDocument()
  expect(message).toHaveTextContent('settings.mcp.skills.errors.permission_denied')
  expect(details.queryByRole('alert')).not.toBeInTheDocument()
})

it('项目卸载未完成时提示从安装记录重试，暂不提供重新安装入口', async () => {
  const data = fixture()
  data.inspectSession.mockResolvedValue({ ok: true, value: {
    ...missing, error: 'recovery_failed', recovery_path: 'D:\\fixture-backup', removal_pending: true,
  } })
  renderWithFeedback(<CodingAgentIntegrations target={target} gateway={{}}
    bridge={data.bridge} loaded active onOpenMCP={vi.fn()} />)
  const details = within(openDetails())
  expect(await details.findByText('settings.mcp.skills.manage.summaryUninstall')).toBeInTheDocument()
  expect(await screen.findByRole('alert')).toHaveTextContent('settings.mcp.skills.manage.removal.retryInSettings')
  expect(details.queryByRole('button', { name: 'settings.mcp.skills.install' })).not.toBeInTheDocument()
  expect(details.getByRole('button', { name: 'codingAgent.integrations.skillsRefresh' })).toBeEnabled()
})

it.each([
  { state: 'empty', items: [] },
  { state: 'partial', items: [{ name: 'termous-installed', state: 'current' as const }, ...missing.items] },
])('项目 Skill 清单正确显示 $state', async ({ state, items }) => {
  const data = fixture()
  data.inspectSession.mockResolvedValue({ ok: true, value: { ...missing, items } })
  render(<CodingAgentIntegrations target={target} gateway={{}} bridge={data.bridge} loaded active onOpenMCP={vi.fn()} />)
  const details = within(openDetails())
  expect(await details.findByText(`codingAgent.integrations.skills.${state}`)).toBeInTheDocument()
})

it('Skills 预览失败通过通知提示，取消冲突确认后返回详情', async () => {
  const data = fixture()
  const installation: SkillInstallation = { ...missing, items: [{ name: 'termous-files', state: 'modified' }] }
  data.inspectSession.mockResolvedValue({ ok: true, value: installation })
  data.prepare.mockResolvedValueOnce({ ok: false, error: 'target_changed' }).mockResolvedValue({ ok: true, value: {
    id: 'plan', client: 'codex', base_directory: root, target_directory: directory, installation,
    skills: [{ name: 'termous-files', exists: true }],
  } })
  renderWithFeedback(<CodingAgentIntegrations target={target} gateway={{}} bridge={data.bridge} loaded active onOpenMCP={vi.fn()} />)
  const details = within(openDetails())
  const review = 'settings.mcp.skills.manage.review'
  fireEvent.click(await details.findByRole('button', { name: review }))
  const notice = await screen.findByText('settings.mcp.skills.errors.target_changed')
  expect(notice.closest('.ant-notification-topRight')).toBeInTheDocument()
  expect(details.queryByText('settings.mcp.skills.errors.target_changed')).not.toBeInTheDocument()
  fireEvent.click(details.getByRole('button', { name: review }))
  const confirmation = within(await screen.findByRole('dialog', { name: review }))
  const entry = screen.getByRole('button', { name: entryName })
  expect(entry).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(confirmation.getByRole('button', { name: 'app.cancel' }))
  expect(entry).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(screen.getByRole('dialog', { name: entryName })).toHaveFocus())
  expect(data.install).not.toHaveBeenCalled()
})
