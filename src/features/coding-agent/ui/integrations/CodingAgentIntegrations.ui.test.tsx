import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { CodingAgentIntegration } from '#common/coding-agent'
import type { SkillInstallBridge, SkillInstallation, SkillSessionTarget } from '#common/contracts'
import { CodingAgentIntegrations } from './CodingAgentIntegrations'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const target: SkillSessionTarget = { session_id: 'thread', engine_id: 'codex', source_id: 'local', generation: 'active' }
const root = 'D:\\project'
const directory = `${root}\\.agents\\skills`
const missing: SkillInstallation = { id: 'project', client: 'codex', base_directory: root, target_directory: directory,
  available_version: '1.1.1', items: [{ name: 'termous-files', state: 'missing' }] }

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

it('MCP 异常可独立跳转设置，离开会话时取消两个原生查询', async () => {
  const data = fixture()
  data.inspectSession.mockReturnValue(new Promise(() => undefined))
  const signals: AbortSignal[] = []
  const inspect = vi.fn((_scope, _id, kind, _reload, signal?: AbortSignal): Promise<CodingAgentIntegration> => {
    if (signal) signals.push(signal)
    return kind === 'mcp' ? Promise.resolve({ state: 'unauthorized' }) : new Promise(() => undefined)
  })
  const open = vi.fn()
  const view = render(<CodingAgentIntegrations target={target} inspect={inspect} bridge={data.bridge} loaded active onOpenMCP={open} />)
  const status = screen.getByRole('button', { name: 'codingAgent.integrations.mcpLabel' })
  await waitFor(() => expect(status).toHaveAttribute('data-tone', 'attention'))
  fireEvent.click(status)
  expect(open).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: 'codingAgent.integrations.skills.checking' })).toBeInTheDocument()
  view.unmount()
  expect(signals).toHaveLength(2)
  expect(signals.every(signal => signal.aborted)).toBe(true)
})

it('没有 Skills 桥接时仍可检查 MCP，未加载的会话不发起请求', async () => {
  const inspect = vi.fn().mockResolvedValue({ state: 'available', server_name: 'termous' })
  const view = render(<CodingAgentIntegrations target={target} inspect={inspect} loaded={false} active onOpenMCP={vi.fn()} />)
  const status = screen.getByRole('button', { name: 'codingAgent.integrations.mcpLabel' })
  expect(inspect).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'codingAgent.integrations.skills.checking' })).not.toBeInTheDocument()

  view.rerender(<CodingAgentIntegrations target={target} inspect={inspect} loaded active onOpenMCP={vi.fn()} />)
  await waitFor(() => expect(status).toHaveAttribute('data-tone', 'positive'))
  expect(inspect).toHaveBeenCalledTimes(1)
})

it('一键安装提交当前会话身份并强制重读引擎发现，Esc 关闭详情并回焦', async () => {
  const data = fixture()
  data.inspectSession.mockResolvedValueOnce({ ok: true, value: missing }).mockResolvedValue({ ok: true, value: {
    ...missing, installed_version: '1.1.1', items: [{ name: 'termous-files', state: 'current' }],
  } })
  const inspect = vi.fn((_scope, _id, kind, reload): Promise<CodingAgentIntegration> => Promise.resolve(kind === 'skills' && reload
    ? { state: 'available', skills: [{ id: 'files', name: 'termous-files', description: 'Files', enabled: true, path: `${directory}\\termous-files\\SKILL.md` }] }
    : { state: kind === 'mcp' ? 'disabled' : 'available' }))
  render(<CodingAgentIntegrations target={target} inspect={inspect} bridge={data.bridge} loaded active onOpenMCP={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'settings.mcp.skills.install' }))
  await waitFor(() => expect(data.install).toHaveBeenCalledWith({ plan_id: 'plan', policy: 'safe' }))
  expect(data.prepare).toHaveBeenCalledWith({ session: target })
  await waitFor(() => expect(inspect).toHaveBeenCalledWith(target, target.session_id, 'skills', true, expect.any(AbortSignal)))
  expect(await screen.findByText('codingAgent.integrations.discovery.discovered')).toBeInTheDocument()
  const details = screen.getByRole('button', { name: 'codingAgent.integrations.skills.ready' })
  fireEvent.keyDown(details, { key: 'Escape' })
  expect(details).toHaveAttribute('aria-expanded', 'false')
  expect(details).toHaveFocus()
})
