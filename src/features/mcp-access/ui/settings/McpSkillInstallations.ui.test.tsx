import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntdApp, ConfigProvider } from 'antd'
import { beforeEach, expect, it, vi } from 'vitest'
import type { SkillInstallBridge, SkillInstallation, SkillInstallPlan, SkillInstallRemovalRequest, SkillInstallResponse, SkillInstallResult } from '#common/contracts'
import { McpSkillInstallations } from './McpSkillInstallations'

const state = vi.hoisted(() => ({ gateway: null as SkillInstallBridge | null }))
vi.mock('../../api/skillInstallGateway', () => ({ getSkillInstallGateway: () => state.gateway }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'zh-CN' } }) }))
const plan: SkillInstallPlan = { id: 'plan-1', client: 'codex', base_directory: 'D:\\Project', target_directory: 'D:\\Project\\.agents\\skills', skills: [{ name: 'termous-files', exists: false }, { name: 'termous-remote-ops', exists: true }] }
const installed: SkillInstallation = {
  id: 'project-1', client: 'codex', base_directory: plan.base_directory, target_directory: plan.target_directory,
  installed_version: '1.1.1', available_version: '1.1.1', recorded_at: '2026-11-28T02:00:00.000Z',
  items: [{ name: 'termous-files', state: 'current', version: '1.1.1' }],
}

beforeEach(() => {
  state.gateway = {
    selectDirectory: vi.fn().mockResolvedValue({ ok: true, value: plan }),
    install: vi.fn().mockResolvedValue({ ok: true, value: { target_directory: plan.target_directory, items: [{ name: 'termous-files', status: 'installed' }, { name: 'termous-remote-ops', status: 'skipped' }] } }),
  }
})

function renderInstallations() {
  return render(<McpSkillInstallations />, {
    wrapper: ({ children }) => <ConfigProvider theme={{ token: { motion: false } }}><AntdApp>{children}</AntdApp></ConfigProvider>,
  })
}

async function openDialog() {
  renderInstallations()
  fireEvent.click(screen.getByRole('button', { name: 'settings.mcp.skills.install' }))
  return within(await screen.findByRole('dialog'))
}

it('预览最终目录与冲突，默认跳过且安装完成后不可重放旧计划', async () => {
  const modal = await openDialog()
  expect(modal.getByRole('button', { name: 'settings.mcp.skills.install' })).toBeDisabled()
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  expect(await modal.findByText(plan.target_directory)).toBeInTheDocument()
  expect(state.gateway!.selectDirectory).toHaveBeenCalledWith('codex')
  expect(modal.getByRole('checkbox')).not.toBeChecked()
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.install' }))
  const notice = await screen.findByRole('status')
  expect(notice).toHaveTextContent('settings.mcp.skills.finished')
  expect(notice.closest('.ant-notification-topRight')).toBeInTheDocument()
  expect(modal.queryByText('settings.mcp.skills.finished')).not.toBeInTheDocument()
  const details = within(modal.getByRole('list', { name: 'settings.mcp.skills.resultDetails' }))
  expect(details.getByText('settings.mcp.skills.status.installed')).toBeInTheDocument()
  expect(details.getByText('settings.mcp.skills.status.skipped')).toBeInTheDocument()
  expect(state.gateway!.install).toHaveBeenCalledWith({ plan_id: plan.id, policy: 'skip' })
  expect(modal.getByRole('button', { name: 'settings.mcp.skills.install' })).toBeDisabled()
  fireEvent.click(modal.getByRole('button', { name: 'app.close' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(notice).toBeVisible()
})

it('显式替换才能覆盖，部分失败在安装明细中保留恢复路径', async () => {
  let resolve!: (result: SkillInstallResponse<SkillInstallResult>) => void
  state.gateway!.install = vi.fn(() => new Promise<SkillInstallResponse<SkillInstallResult>>((done) => { resolve = done }))
  const modal = await openDialog()
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  fireEvent.click(modal.getByRole('checkbox'))
  const button = modal.getByRole('button', { name: 'settings.mcp.skills.install' })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(state.gateway!.install).toHaveBeenCalledTimes(1)
  expect(state.gateway!.install).toHaveBeenCalledWith({ plan_id: plan.id, policy: 'replace' })
  expect(modal.getByRole('button', { name: 'app.cancel' })).toBeDisabled()
  await act(async () => resolve({ ok: true, value: { target_directory: plan.target_directory, items: [
    { name: 'termous-files', status: 'installed' },
    { name: 'termous-remote-ops', status: 'failed', error: 'permission_denied', recovery_path: 'D:\\recovery' },
  ] } }))
  const notice = await screen.findByRole('alert')
  expect(notice).toHaveTextContent('settings.mcp.skills.partial')
  const details = within(modal.getByRole('list', { name: 'settings.mcp.skills.resultDetails' }))
  expect(details.getByText('D:\\recovery')).toBeInTheDocument()
  expect(details.getByText('settings.mcp.skills.errors.permission_denied')).toBeInTheDocument()
  expect(details.getByText('settings.mcp.skills.status.failed')).toBeInTheDocument()
  expect(notice).not.toHaveTextContent('D:\\recovery')
  expect(modal.queryByRole('alert')).not.toBeInTheDocument()
})

it('切换客户端清除旧目录计划，取消选择不发起安装，异常允许重新选择', async () => {
  const modal = await openDialog()
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  fireEvent.mouseDown(modal.getByRole('combobox'))
  fireEvent.click(await screen.findByText('Claude Code', { selector: '.select-option-content > span' }))
  expect(modal.queryByText(plan.target_directory)).not.toBeInTheDocument()
  expect(modal.getByRole('button', { name: 'settings.mcp.skills.install' })).toBeDisabled()
  vi.mocked(state.gateway!.selectDirectory).mockResolvedValueOnce({ ok: true, value: null })
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await waitFor(() => expect(state.gateway!.selectDirectory).toHaveBeenLastCalledWith('claude-code'))
  expect(state.gateway!.install).not.toHaveBeenCalled()
  await act(async () => {})
  vi.mocked(state.gateway!.selectDirectory).mockRejectedValueOnce(new Error('ipc failure'))
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('settings.mcp.skills.errors.io_error')
  expect(modal.queryByRole('alert')).not.toBeInTheDocument()
  expect(modal.getByRole('button', { name: 'settings.mcp.skills.choose' })).toBeEnabled()
})

it('浏览器无桌面桥接时通过提示说明限制并禁用安装', async () => {
  state.gateway = null
  renderInstallations()
  const button = screen.getByRole('button', { name: 'settings.mcp.skills.install' })
  expect(button).toBeDisabled()
  expect(screen.getByText('settings.mcp.skills.desktopOnly')).toBeInTheDocument()
  fireEvent.mouseEnter(button.parentElement!)
  expect(await screen.findByRole('tooltip')).toHaveTextContent('settings.mcp.skills.desktopOnly')
})

it('安装请求失败后保留本次目标目录，旧计划不可重放', async () => {
  vi.mocked(state.gateway!.install).mockResolvedValueOnce({ ok: false, error: 'permission_denied' })
  const modal = await openDialog()
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.install' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('settings.mcp.skills.errors.permission_denied')
  expect(modal.queryByRole('alert')).not.toBeInTheDocument()
  expect(modal.getByText(plan.target_directory)).toBeInTheDocument()
  expect(modal.getByRole('button', { name: 'settings.mcp.skills.install' })).toBeDisabled()
})

it('安装回执丢失时提示失败并重新读取磁盘记录', async () => {
  const management = enableHistory([])
  vi.mocked(state.gateway!.install).mockRejectedValueOnce(new Error('测试回执丢失'))
  const modal = await openDialog()
  await waitFor(() => expect(management.history).toHaveBeenCalledTimes(1))
  management.history.mockResolvedValueOnce({ ok: true, value: [installed] })
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.install' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('settings.mcp.skills.errors.io_error')
  expect(await screen.findByRole('button', { name: /Codex/, expanded: false })).toBeInTheDocument()
  expect(modal.getByRole('button', { name: 'settings.mcp.skills.install' })).toBeDisabled()
})

it('安装项全部跳过时显示无变更通知', async () => {
  vi.mocked(state.gateway!.install).mockResolvedValueOnce({ ok: true, value: {
    target_directory: plan.target_directory, items: [{ name: 'termous-remote-ops', status: 'skipped' }],
  } })
  const modal = await openDialog()
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.install' }))

  expect(await screen.findByRole('status')).toHaveTextContent('settings.mcp.skills.manage.noChanges')
  expect(screen.queryByText('settings.mcp.skills.finished')).not.toBeInTheDocument()
  expect(modal.queryByRole('status')).not.toBeInTheDocument()
  expect(modal.getByRole('list', { name: 'settings.mcp.skills.resultDetails' })).toHaveTextContent('settings.mcp.skills.status.skipped')
})

it('重新选择目录失败时清除上一次的成功提示和目标路径', async () => {
  const modal = await openDialog()
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.install' }))
  await screen.findByText('settings.mcp.skills.finished')
  vi.mocked(state.gateway!.selectDirectory).mockResolvedValueOnce({ ok: false, error: 'unsafe_path' })
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('settings.mcp.skills.errors.unsafe_path')
  await waitFor(() => expect(screen.queryByText('settings.mcp.skills.finished')).not.toBeInTheDocument())
  expect(modal.queryByRole('alert')).not.toBeInTheDocument()
  expect(modal.queryByText(plan.target_directory)).not.toBeInTheDocument()
})

function enableHistory(rows: SkillInstallation[]) {
  const management = {
    inspectSession: vi.fn(),
    history: vi.fn<NonNullable<SkillInstallBridge['management']>['history']>().mockResolvedValue({ ok: true, value: rows }),
    prepare: vi.fn().mockResolvedValue({ ok: true, value: plan }),
    remember: vi.fn(),
    relocate: vi.fn(),
    remove: vi.fn<NonNullable<NonNullable<SkillInstallBridge['management']>['remove']>>(),
  }
  state.gateway!.management = management
  return management
}

const removalKeys = 'settings.mcp.skills.manage.removal'

it.each<SkillInstallRemovalRequest['mode']>(['keep_files', 'remove_files'])('明确选择 %s 后移除指定安装记录', async mode => {
  const management = enableHistory([installed])
  management.remove.mockResolvedValueOnce({
    ok: true, value: { record_removed: true, target_directory: installed.target_directory,
      items: mode === 'remove_files' ? [{ name: 'termous-files', status: 'removed' }] : [] },
  })
  renderInstallations()
  fireEvent.click(await screen.findByRole('button', { name: `${removalKeys}.title` }))
  const modal = within(await screen.findByRole('dialog'))
  const choices = modal.getAllByRole('radio')
  expect(choices[0]).toBeChecked()
  expect(modal.getByText(installed.target_directory)).toBeInTheDocument()
  expect(management.remove).not.toHaveBeenCalled()
  if (mode === 'remove_files') fireEvent.click(choices[1])

  management.history.mockResolvedValueOnce({ ok: true, value: [] })
  fireEvent.click(modal.getByRole('button', { name: `${removalKeys}.${mode === 'remove_files' ? 'confirmUninstall' : 'confirmKeep'}` }))
  const receipt = await screen.findByRole('status')
  expect(receipt).toHaveTextContent(`${removalKeys}.${mode === 'remove_files' ? 'uninstalled' : 'done'}`)
  expect(receipt.closest('.ant-notification-topRight')).toBeInTheDocument()
  expect(management.remove).toHaveBeenCalledExactlyOnceWith({
    installation_id: installed.id, recorded_at: installed.recorded_at, mode,
  })
  await screen.findByText('settings.mcp.skills.manage.empty')
  expect(screen.queryByRole('button', { name: `${removalKeys}.title` })).not.toBeInTheDocument()
})

it('暂存未收尾时提供重试卸载，继续失败仍保留记录和恢复路径', async () => {
  const pending = { ...installed, error: 'recovery_failed' as const, recovery_path: 'D:\\fixture-backup', removal_pending: true }
  const management = enableHistory([pending])
  management.remove.mockResolvedValueOnce({
    ok: true, value: { record_removed: false, target_directory: pending.target_directory,
      items: [{ name: 'termous-files', status: 'failed', error: 'recovery_failed', recovery_path: pending.recovery_path }] },
  })
  renderInstallations()
  fireEvent.click(await screen.findByRole('button', { name: `${removalKeys}.retry` }))
  expect(screen.getByText('settings.mcp.skills.manage.summaryUninstall')).toBeInTheDocument()
  const modal = within(await screen.findByRole('dialog'))
  expect(modal.getAllByRole('radio')[0]).toBeDisabled()
  expect(modal.getAllByRole('radio')[1]).toBeChecked()
  fireEvent.click(modal.getByRole('button', { name: `${removalKeys}.retry` }))

  const notice = await screen.findByRole('alert')
  expect(notice).toHaveTextContent(`${removalKeys}.incomplete`)
  expect(notice).toHaveTextContent(pending.recovery_path)
  expect(management.remove).toHaveBeenCalledExactlyOnceWith({
    installation_id: pending.id, recorded_at: pending.recorded_at, mode: 'remove_files',
  })
  expect(screen.getByRole('button', { name: `${removalKeys}.retry` })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'settings.mcp.skills.manage.recover' })).not.toBeInTheDocument()
})

it('首次安装后原入口移到标题栏，通知独立显示，关闭弹窗后交还焦点', async () => {
  const management = enableHistory([])
  const user = userEvent.setup()
  renderInstallations()
  await screen.findByText('settings.mcp.skills.manage.empty')
  const trigger = screen.getByRole('button', { name: 'settings.mcp.skills.install' })
  expect(trigger.closest('[data-tour="settings-skills-install"]')).toBeInTheDocument()
  await user.click(trigger)
  const modal = within(await screen.findByRole('dialog'))
  management.history.mockResolvedValueOnce({ ok: true, value: [installed] })
  await user.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  await user.click(modal.getByRole('button', { name: 'settings.mcp.skills.install' }))
  await screen.findByText('settings.mcp.skills.finished')
  await screen.findByRole('button', { name: /Codex/, expanded: false })
  expect(screen.queryByText('settings.mcp.skills.manage.empty')).not.toBeInTheDocument()
  await user.click(modal.getByRole('button', { name: 'app.close' }))
  await waitFor(() => expect(trigger).toHaveFocus())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByText('settings.mcp.skills.finished')).toBeVisible()
  expect(screen.getByRole('button', { name: 'settings.mcp.skills.install' })).toBe(trigger)
})

it('切换设置页时收起安装弹窗，迟到的写入结果仍刷新安装记录', async () => {
  const management = enableHistory([])
  let complete!: (response: SkillInstallResponse<SkillInstallResult>) => void
  state.gateway!.install = vi.fn(() => new Promise<SkillInstallResponse<SkillInstallResult>>(done => { complete = done }))
  const { rerender } = renderInstallations()
  await screen.findByText('settings.mcp.skills.manage.empty')
  fireEvent.click(screen.getByRole('button', { name: 'settings.mcp.skills.install' }))
  const modal = within(await screen.findByRole('dialog'))
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.choose' }))
  await modal.findByText(plan.target_directory)
  fireEvent.click(modal.getByRole('button', { name: 'settings.mcp.skills.install' }))

  rerender(<McpSkillInstallations active={false} />)
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  rerender(<McpSkillInstallations />)
  await waitFor(() => expect(management.history).toHaveBeenCalledTimes(2))
  management.history.mockResolvedValueOnce({ ok: true, value: [installed] })
  await act(async () => complete({ ok: true, value: {
    target_directory: plan.target_directory, items: [{ name: 'termous-files', status: 'installed' }],
  } }))
  expect(await screen.findByRole('button', { name: /Codex/, expanded: false })).toBeInTheDocument()
  expect(await screen.findByRole('status')).toHaveTextContent('settings.mcp.skills.finished')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('记录支持键盘展开，检查失败时保留已显示的记录和展开状态', async () => {
  const management = enableHistory([installed])
  const user = userEvent.setup()
  renderInstallations()
  const record = await screen.findByRole('button', { name: /Codex/, expanded: false })
  record.focus()
  await user.keyboard('{Enter}')
  expect(record).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByText('termous-files')).toBeVisible()
  expect(management.history).toHaveBeenCalledTimes(1)
  let resolve!: (response: SkillInstallResponse<SkillInstallation[]>) => void
  management.history.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  await user.click(screen.getByRole('button', { name: 'settings.mcp.skills.manage.check' }))
  expect(record.closest('ul')).toHaveAttribute('aria-busy', 'true')
  expect(screen.getByText('termous-files')).toBeVisible()
  await act(async () => resolve({ ok: false, error: 'io_error' }))
  expect(screen.getByRole('alert')).toHaveTextContent('settings.mcp.skills.manage.historyFailed')
  expect(screen.getByRole('alert').closest('.ant-notification-topRight')).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'settings.mcp.skills.manage.title' })).not.toContainElement(screen.getByRole('alert'))
  expect(record.closest('ul')).toHaveAttribute('aria-busy', 'false')
  expect(record).toHaveAttribute('aria-expanded', 'true')
})

it('直接更新使用安全策略，完成后回读记录且保持原展开状态', async () => {
  const outdated: SkillInstallation = { ...installed, installed_version: '1.1.0', items: [{ name: 'termous-files', state: 'update', version: '1.1.0' }] }
  const management = enableHistory([outdated])
  const { rerender } = renderInstallations()
  const update = await screen.findByRole('button', { name: 'settings.mcp.skills.manage.update' })
  const record = screen.getByRole('button', { name: /Codex/, expanded: false })
  management.history.mockResolvedValueOnce({ ok: true, value: [installed] })
  fireEvent.click(update)
  await screen.findByText('settings.mcp.skills.manage.state.current')
  const notice = await screen.findByRole('status')
  expect(notice).toHaveTextContent('settings.mcp.skills.manage.finished')
  expect(record.closest('section')).not.toContainElement(notice)
  expect(management.prepare).toHaveBeenCalledWith({ installation_id: installed.id })
  expect(state.gateway!.install).toHaveBeenCalledWith({ plan_id: plan.id, policy: 'safe' })
  expect(record).toHaveAttribute('aria-expanded', 'false')
  expect(record).toHaveFocus()
  expect(update).not.toBeInTheDocument()

  rerender(<McpSkillInstallations active={false} />)
  await waitFor(() => expect(notice).not.toBeInTheDocument())
  management.history.mockResolvedValueOnce({ ok: true, value: [installed] })
  rerender(<McpSkillInstallations />)
  await waitFor(() => expect(management.history).toHaveBeenCalledTimes(3))
  expect(screen.queryByText('settings.mcp.skills.manage.finished')).not.toBeInTheDocument()
})

it('离开面板后忽略旧检查失败，返回时读取新记录', async () => {
  const management = enableHistory([installed])
  let complete!: (value: SkillInstallResponse<SkillInstallation[]>) => void
  management.history.mockImplementationOnce(() => new Promise(done => { complete = done }))
  const { rerender } = renderInstallations()
  expect(management.history).toHaveBeenCalledTimes(1)
  rerender(<McpSkillInstallations active={false} />)
  rerender(<McpSkillInstallations />)
  await screen.findByRole('button', { name: /Codex/, expanded: false })

  await act(async () => complete({ ok: false, error: 'io_error' }))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

it('重新检查后区分部分缺失和未安装，可按原记录重新安装', async () => {
  const management = enableHistory([installed])
  const user = userEvent.setup()
  renderInstallations()
  const record = await screen.findByRole('button', { name: /Codex/, expanded: false })
  const check = screen.getByRole('button', { name: 'settings.mcp.skills.manage.check' })
  const remaining = installed.items[0]!
  const missing = { name: 'termous-remote-ops', state: 'missing' } as const
  management.history.mockResolvedValueOnce({ ok: true, value: [{
    ...installed, installed_version: undefined, items: [remaining, missing],
  }] })
  await waitFor(() => expect(check).toBeEnabled())
  await user.click(check)
  expect(await screen.findByRole('button', { name: 'settings.mcp.skills.manage.fillMissing' })).toBeEnabled()
  expect(record).toHaveTextContent('settings.mcp.skills.manage.summaryPartial')
  expect(record).not.toHaveTextContent('settings.mcp.skills.manage.state.update')

  await waitFor(() => expect(check).toBeEnabled())
  management.history.mockResolvedValueOnce({ ok: true, value: [{
    ...installed, installed_version: undefined, items: [{ name: remaining.name, state: 'missing' }, missing],
  }] })
  await user.click(check)
  const reinstall = await screen.findByRole('button', { name: 'settings.mcp.skills.manage.reinstall' })
  expect(record).toHaveTextContent('settings.mcp.skills.manage.state.missing')
  expect(record).toHaveTextContent('settings.mcp.skills.manage.availableVersion')
  expect(record).not.toHaveTextContent('settings.mcp.skills.manage.installedVersion')
  expect(screen.queryByRole('button', { name: 'settings.mcp.skills.manage.update' })).not.toBeInTheDocument()

  management.history.mockResolvedValueOnce({ ok: true, value: [installed] })
  fireEvent.click(reinstall)
  await screen.findByText('settings.mcp.skills.manage.state.current')
  expect(management.prepare).toHaveBeenCalledWith({ installation_id: installed.id })
  expect(state.gateway!.install).toHaveBeenCalledWith({ plan_id: plan.id, policy: 'safe' })
})

it('存在真实更新和缺失时提示补齐并更新', async () => {
  enableHistory([{ ...installed, installed_version: undefined, items: [
    { name: 'termous-files', state: 'update', version: '1.1.0' },
    { name: 'termous-remote-ops', state: 'missing' },
  ] }])
  renderInstallations()
  expect(await screen.findByRole('button', { name: 'settings.mcp.skills.manage.fillAndUpdate' })).toBeEnabled()
  expect(screen.getByRole('button', { name: /Codex/, expanded: false })).toHaveTextContent('settings.mcp.skills.manage.summaryPartial')
})
