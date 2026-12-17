import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App, ConfigProvider } from 'antd'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentIntegrationSource, AgentIntegrationsGateway } from '#entities/agent-integrations'
import { AssistantExtensions } from './AssistantExtensions'
import { MCPSourceEditor } from './MCPSourceEditor'
import { MCPProvisionDialog } from './MCPProvisionDialog'

const translate = (key: string) => key
const native = vi.hoisted(() => ({ value: undefined as unknown }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: translate }) }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => native.value }))
afterEach(() => { native.value = undefined })

const oauth: AgentIntegrationSource = {
  id: 'ext_oauth', kind: 'mcp', revision: 1, secret_revision: 0, name: 'OAuth MCP', enabled: false, auth_state: 'required',
  mcp: { transport: 'http', url: 'https://example.test/mcp', auth: 'oauth' },
  secret_configured: false, created_at: '', updated_at: '',
}

function wrapper({ children }: { children: ReactNode }) {
  return <ConfigProvider theme={{ token: { motion: false } }}><App>{children}</App></ConfigProvider>
}

function gateway(overrides: Partial<AgentIntegrationsGateway> = {}): AgentIntegrationsGateway {
  return {
    sources: vi.fn(async () => [oauth]), saveMCP: vi.fn(async () => oauth), previewMCP: vi.fn(async () => []),
    enabled: vi.fn(async (source, enabled) => ({ ...source, enabled, revision: source.revision + 1 })),
    remove: vi.fn(), confirmLaunch: vi.fn(async () => oauth),
    repairDependency: vi.fn(), dependency: vi.fn(), previewDependency: vi.fn(), confirmDependency: vi.fn(),
    cancelDependency: vi.fn(), dependencyOutput: vi.fn(), previewSkill: vi.fn(), publishSkill: vi.fn(),
    skillFile: vi.fn(), skillDependencies: vi.fn(), tools: vi.fn(), permissions: vi.fn(), setPermission: vi.fn(),
    policies: vi.fn(), setPolicy: vi.fn(), ...overrides,
  }
}

async function selectOption(label: string, option: string) {
  const user = userEvent.setup()
  const select = screen.getByRole('combobox', { name: label })
  await waitFor(() => expect(select).toBeEnabled())
  await user.click(select)
  await user.click(await screen.findByText(option, { selector: '.ant-select-item-option-content' }))
}

it('新增 OAuth 的保存和列表入口均等待明确授权，验证失败后沿用已授权的修订重试', async () => {
  let saved: AgentIntegrationSource | undefined
  const api = gateway({
    sources: vi.fn(async () => saved ? [saved] : []),
    saveMCP: vi.fn(async () => { saved = oauth; return saved }),
    enabled: vi.fn(async (source: AgentIntegrationSource) => {
      const enabledSource = { ...source, revision: source.revision + 1, enabled: true }
      saved = enabledSource
      return enabledSource
    }),
  })
  const login = vi.fn(async () => {
    saved = { ...oauth, revision: 2, auth_state: 'authorized', secret_configured: true }
    return { revision: 2 }
  })
  const testConnection = vi.fn()
    .mockResolvedValueOnce({ failure: { code: 'INTEGRATION_CONNECT_TIMEOUT', phase: 'handshaking', message: 'fixture' } })
    .mockResolvedValueOnce({ tools: [], generation: 'fixture' })
  native.value = { agentIntegrations: { login, test: testConnection, cancel: vi.fn(), status: vi.fn(async () => []) } }
  render(<AssistantExtensions gateway={api} />, { wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'extensions.addMCP' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'extensions.name' }), { target: { value: oauth.name } })
  await selectOption('extensions.transport', 'extensions.remoteTransport')
  fireEvent.change(await screen.findByRole('textbox', { name: 'extensions.url' }), { target: { value: oauth.mcp!.url } })
  await selectOption('extensions.authentication.method', 'extensions.authentication.oauth')
  expect(await screen.findByText('extensions.authentication.authorizeAfterSave')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
  const later = await screen.findByRole('button', { name: 'extensions.authentication.later' })
  expect(login).not.toHaveBeenCalled()
  expect(testConnection).not.toHaveBeenCalled()
  fireEvent.click(later)
  fireEvent.click(await screen.findByRole('button', { name: 'extensions.authentication.authorize' }))
  fireEvent.click(await screen.findByRole('button', { name: 'extensions.authentication.authorizeAndEnable' }))
  const retry = await screen.findByRole('button', { name: 'extensions.authentication.retryVerification' })
  expect(api.enabled).not.toHaveBeenCalled()
  expect(api.confirmLaunch).toHaveBeenCalledWith(oauth.id, 2, expect.any(AbortSignal))
  fireEvent.click(retry)
  expect(await screen.findByRole('button', { name: 'mcpPreparation.finish' })).toBeInTheDocument()
  expect(login).toHaveBeenCalledOnce()
  expect(testConnection).toHaveBeenCalledTimes(2)
  expect(testConnection).toHaveBeenLastCalledWith(expect.objectContaining({ source: oauth.id, revision: 2 }))
  expect(api.enabled).toHaveBeenCalledWith(expect.objectContaining({ revision: 2, auth_state: 'authorized' }), true, expect.any(AbortSignal))
})

it('编辑旧请求头来源时保留加密值，切换为无需认证时明确清除', async () => {
  const legacy: AgentIntegrationSource = {
    ...oauth, mcp: { transport: 'http', url: oauth.mcp!.url, auth: 'none', header_keys: ['Authorization'] }, auth_state: '',
  }
  const api = gateway()
  render(<MCPSourceEditor source={legacy} gateway={api} onClose={() => {}} onSaved={() => {}} />, { wrapper })
  expect(screen.getByText('Authorization', { exact: true })).toBeVisible()
  expect(screen.queryByLabelText('extensions.authentication.headerValue')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox', { name: 'extensions.name' }), { target: { value: 'Renamed' } })
  fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
  await waitFor(() => expect(api.saveMCP).toHaveBeenCalledOnce())
  expect(vi.mocked(api.saveMCP).mock.calls[0][0]).toEqual({ name: 'Renamed', expected_revision: 1, mcp: { transport: 'http', url: oauth.mcp!.url, auth: 'headers' } })
  await selectOption('extensions.authentication.method', 'extensions.noAuth')
  fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
  await waitFor(() => expect(api.saveMCP).toHaveBeenCalledTimes(2))
  expect(vi.mocked(api.saveMCP).mock.calls[1][0]).toMatchObject({ mcp: { auth: 'none' }, secret: { headers: {} } })
})

it('OAuth 保留附加请求头，并在保存时显示折叠区域内冲突的请求头', async () => {
  const api = gateway()
  const existing: AgentIntegrationSource = {
    ...oauth, auth_state: 'authorized', mcp: { ...oauth.mcp!, header_keys: ['X-Tenant'] },
  }
  render(<MCPSourceEditor source={existing} gateway={api} onClose={() => {}} onSaved={() => {}} />, { wrapper })
  expect(screen.getByText('extensions.authentication.authorized')).toBeVisible()
  const details = screen.getByText('extensions.authentication.extraHeaders').closest('details')!
  act(() => { details.open = true })
  fireEvent.click(screen.getByRole('button', { name: 'extensions.authentication.replaceHeaders' }))
  fireEvent.change(await screen.findByRole('textbox', { name: 'extensions.authentication.headerName' }), { target: { value: 'aUthorization' } })
  act(() => { details.open = false })
  fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
  await waitFor(() => expect(details).toHaveAttribute('open'))
  expect(await within(details).findByText('extensions.authentication.reservedHeader')).toBeVisible()
  fireEvent.change(within(details).getByRole('textbox', { name: 'extensions.authentication.headerName' }), { target: { value: 'X-Tenant' } })
  fireEvent.change(within(details).getByLabelText('extensions.authentication.headerValue'), { target: { value: '中文' } })
  fireEvent.click(screen.getByRole('button', { name: 'app.save' }))
  expect(await within(details).findByText('extensions.authentication.invalidHeaderValue')).toBeVisible()
  expect(api.saveMCP).not.toHaveBeenCalled()
})

it('取消后使用 Core 返回的新修订，迟到的授权回执不会继续验证或启用', async () => {
  let current = oauth
  let finish!: (result: { revision: number }) => void
  const login = vi.fn()
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    .mockImplementationOnce(async () => {
      current = { ...current, revision: 3, auth_state: 'authorized' }
      return { revision: 3 }
    })
  const cancel = vi.fn(async () => { current = { ...current, revision: 2 } })
  const testConnection = vi.fn(async () => ({ tools: [], generation: 'fixture' }))
  native.value = { agentIntegrations: { login, test: testConnection, cancel } }
  const api = gateway({ sources: vi.fn(async () => [current]) })
  render(<MCPProvisionDialog sources={[oauth]} gateway={api} onClose={() => {}} onChanged={() => {}} />, { wrapper })
  const activate = screen.getByRole('button', { name: 'extensions.authentication.authorizeAndEnable' })
  fireEvent.click(activate)
  fireEvent.click(await screen.findByRole('button', { name: 'extensions.authentication.cancelAuthorization' }))
  await waitFor(() => expect(activate).toBeEnabled())
  await act(async () => { finish({ revision: 2 }) })
  expect(cancel).toHaveBeenCalledWith(login.mock.calls[0][0].request_id)
  expect(testConnection).not.toHaveBeenCalled()
  expect(api.enabled).not.toHaveBeenCalled()
  fireEvent.click(activate)
  expect(await screen.findByRole('button', { name: 'mcpPreparation.finish' })).toBeInTheDocument()
  expect(login).toHaveBeenLastCalledWith(expect.objectContaining({ source: oauth.id, revision: 2 }))
  expect(testConnection).toHaveBeenCalledWith(expect.objectContaining({ source: oauth.id, revision: 3 }))
})

it.each([false, true])('重新授权仅恢复原本启用的来源（原启用状态 %s）', async enabled => {
  const original = { ...oauth, enabled, auth_state: 'authorized' as const }
  let current = original
  const login = vi.fn(async () => {
    current = { ...original, enabled: false, revision: 2 }
    return { revision: 2 }
  })
  const testConnection = vi.fn(async () => ({ tools: [], generation: 'fixture' }))
  native.value = { agentIntegrations: { login, test: testConnection, cancel: vi.fn() } }
  const api = gateway({ sources: vi.fn(async () => [current]) })
  render(<MCPProvisionDialog sources={[original]} gateway={api} oauthIntent="reauthorize" onClose={() => {}} onChanged={() => {}} />, { wrapper })
  expect(Boolean(screen.queryByText('extensions.authentication.pauseHint'))).toBe(enabled)
  fireEvent.click(screen.getByRole('button', { name: enabled ? 'extensions.authentication.reauthorizeAndResume' : 'extensions.authentication.reauthorize' }))
  expect(await screen.findByRole('button', { name: 'mcpPreparation.finish' })).toBeInTheDocument()
  expect(login).toHaveBeenCalledOnce()
  expect(testConnection).toHaveBeenCalledTimes(Number(enabled))
  expect(api.enabled).toHaveBeenCalledTimes(Number(enabled))
})

it('浏览器授权期间修改来源后，旧回执不能验证或启用新配置', async () => {
  let current = oauth
  const login = vi.fn(async () => {
    current = { ...oauth, revision: 3, mcp: { ...oauth.mcp!, url: 'https://updated.example.test' } }
    return { revision: 2 }
  })
  const testConnection = vi.fn()
  native.value = { agentIntegrations: { login, test: testConnection, cancel: vi.fn() } }
  const api = gateway({ sources: vi.fn(async () => [current]) })
  render(<MCPProvisionDialog sources={[oauth]} gateway={api} onClose={() => {}} onChanged={() => {}} />, { wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'extensions.authentication.authorizeAndEnable' }))
  expect(await screen.findByText('mcpPreparation.configChanged')).toBeInTheDocument()
  expect(api.confirmLaunch).not.toHaveBeenCalled()
  expect(testConnection).not.toHaveBeenCalled()
  expect(api.enabled).not.toHaveBeenCalled()
})

it('已授权来源的测试只确认并验证连接', async () => {
  const authenticated: AgentIntegrationSource = { ...oauth, auth_state: 'authorized' }
  const login = vi.fn()
  const testConnection = vi.fn(async () => ({ tools: [], generation: 'fixture' }))
  native.value = { agentIntegrations: { login, test: testConnection, cancel: vi.fn() } }
  const api = gateway({ sources: vi.fn(async () => [authenticated]) })
  render(<MCPProvisionDialog sources={[authenticated]} gateway={api} oauthIntent="test" onClose={() => {}} onChanged={() => {}} />, { wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'extensions.test' }))
  expect(await screen.findByText('extensions.authentication.verified')).toBeInTheDocument()
  expect(api.confirmLaunch).toHaveBeenCalledWith(oauth.id, 1, expect.any(AbortSignal))
  expect(testConnection).toHaveBeenCalledOnce()
  expect(login).not.toHaveBeenCalled()
  expect(api.enabled).not.toHaveBeenCalled()
})

it('启用响应丢失时按同一修订的提交状态确认结果', async () => {
  const source: AgentIntegrationSource = { ...oauth, auth_state: 'authorized', startup_confirmed: true }
  let current = source
  let rejectEnable!: (error: Error) => void
  const enable = vi.fn(() => new Promise<AgentIntegrationSource>((_resolve, reject) => { rejectEnable = reject }))
  const testConnection = vi.fn(async () => ({ tools: [], generation: 'fixture' }))
  const login = vi.fn()
  native.value = { agentIntegrations: { login, test: testConnection, cancel: vi.fn() } }
  const api = gateway({ sources: vi.fn(async () => [current]), enabled: enable })

  render(<MCPProvisionDialog sources={[source]} gateway={api} onClose={() => {}} onChanged={() => {}} />, { wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'mcpPreparation.activate' }))
  expect(await screen.findByText('extensions.authentication.phase.enabling')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'extensions.cancel' })).not.toBeInTheDocument()
  await act(async () => {
    current = { ...source, enabled: true, revision: source.revision + 1 }
    rejectEnable(new TypeError('fixture response lost'))
  })
  expect(await screen.findByRole('button', { name: 'mcpPreparation.finish' })).toBeInTheDocument()
  expect(testConnection).toHaveBeenCalledOnce()
  expect(enable).toHaveBeenCalledOnce()
  expect(login).not.toHaveBeenCalled()
})

it('验证前发现授权已失效时，等待用户点选授权操作', async () => {
  const shown: AgentIntegrationSource = { ...oauth, auth_state: 'authorized' }
  const login = vi.fn()
  const testConnection = vi.fn()
  native.value = { agentIntegrations: { login, test: testConnection, cancel: vi.fn() } }
  const api = gateway({ sources: vi.fn(async () => [oauth]) })

  render(<MCPProvisionDialog sources={[shown]} gateway={api} onClose={() => {}} onChanged={() => {}} />, { wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'mcpPreparation.activate' }))
  expect(await screen.findByRole('button', { name: 'extensions.authentication.authorizeAndEnable' })).toBeInTheDocument()
  expect(login).not.toHaveBeenCalled()
  expect(testConnection).not.toHaveBeenCalled()
  expect(api.enabled).not.toHaveBeenCalled()
})

it('仅重新授权完成后，回读恢复直接显示授权结果', async () => {
  const source: AgentIntegrationSource = { ...oauth, auth_state: 'authorized' }
  const updated = { ...source, revision: 2 }
  const login = vi.fn(async () => ({ revision: 2 }))
  const testConnection = vi.fn()
  native.value = { agentIntegrations: { login, test: testConnection, cancel: vi.fn() } }
  const api = gateway({ sources: vi.fn()
    .mockResolvedValueOnce([source])
    .mockRejectedValueOnce(new TypeError('fixture source query lost'))
    .mockResolvedValueOnce([updated]) })

  render(<MCPProvisionDialog sources={[source]} gateway={api} oauthIntent="reauthorize" onClose={() => {}} onChanged={() => {}} />, { wrapper })
  fireEvent.click(screen.getByRole('button', { name: 'extensions.authentication.reauthorize' }))
  expect(await screen.findByRole('button', { name: 'mcpPreparation.finish' })).toBeInTheDocument()
  expect(login).toHaveBeenCalledOnce()
  expect(testConnection).not.toHaveBeenCalled()
  expect(api.enabled).not.toHaveBeenCalled()
})
