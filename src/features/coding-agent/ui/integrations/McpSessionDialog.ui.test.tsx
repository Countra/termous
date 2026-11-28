import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { CodexMcpConfiguration } from '#common/coding-agent'
import type { CodexMcpGateway } from '#entities/coding-agent'
import type { McpClientToken } from '#entities/mcp-access'
import { CodingAgentIntegrations } from './CodingAgentIntegrations'
import type { McpSessionAuthorization } from './McpSessionAuthorization'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const target = { engine_id: 'codex', source_id: 'local', generation: 'active', session_id: 'thread' }
const path = 'C:\\isolated\\config.toml'
const selection = { target_id: 'test-file', version: 'preview-v1', path, default_name: 'termous' }
const client = {
  id: 'client-shared', name: 'Codex Shared', revision: 3, enabled: true, approval_bypass: false, editable: true, scopes: ['hosts:read'],
}
const credential: McpClientToken = {
  client: {
    id: client.id, name: client.name, revision: client.revision, enabled: true, approval_bypass: false, scopes: ['hosts:read'],
    source: 'external', read_only: false, host_access_mode: 'all_saved', token_prefix: 'tmcp_fixture', created_at: '', updated_at: '',
  },
  token: 'synthetic-session-credential',
}

function setup(configuration: CodexMcpConfiguration, state: 'unauthorized' | 'available' = 'unauthorized') {
  const gateway = {
    integration: vi.fn().mockResolvedValue({ state, server_name: configuration.entries[0]?.name }),
    mcpConfiguration: vi.fn<CodexMcpGateway['mcpConfiguration']>().mockResolvedValue(configuration),
    mcpAction: vi.fn<CodexMcpGateway['mcpAction']>().mockResolvedValue({ state: 'applied', configuration }),
  }
  const authorization = {
    createClient: vi.fn().mockResolvedValue(credential),
    reloadClients: vi.fn().mockResolvedValue(undefined),
    validName: (name: string) => name.trim().length > 0,
    ScopeSelector: ({ onScopesChange }) => <button type="button" onClick={() => onScopesChange(['files:read'])}>fixture-permissions</button>,
  } satisfies McpSessionAuthorization
  const onOpenMCP = vi.fn()
  render(<CodingAgentIntegrations gateway={gateway} authorization={authorization} target={target} loaded active onOpenMCP={onOpenMCP} />)
  const entry = screen.getByRole('button', { name: 'codingAgent.integrations.entryTitle' })
  fireEvent.click(entry)
  const details = within(screen.getByRole('dialog', { name: 'codingAgent.integrations.entryTitle' }))
  expect(gateway.mcpConfiguration).not.toHaveBeenCalled()
  fireEvent.click(details.getByRole('button', { name: 'codingAgent.integrations.mcpManage' }))
  expect(entry).toHaveAttribute('aria-expanded', 'false')
  const dialog = within(screen.getByRole('dialog', { name: 'codingAgent.integrations.mcpTitle' }))
  return { dialog, gateway, authorization, onOpenMCP, entry }
}

it('未授权的会话打开管理面板，写入失败后复用本次签发的令牌', async () => {
  const { dialog, gateway, authorization, onOpenMCP } = setup({ ...selection, entries: [] })
  gateway.mcpAction.mockRejectedValueOnce(new Error('模拟写入回执丢失'))
  fireEvent.click(await dialog.findByRole('button', { name: 'codingAgent.integrations.mcpManagement.install' }))
  fireEvent.click(dialog.getByRole('button', { name: 'fixture-permissions' }))
  fireEvent.click(dialog.getByRole('button', { name: 'codingAgent.integrations.mcpManagement.install' }))
  expect(await dialog.findByText('codingAgent.integrations.mcpManagement.credentialReady')).toBeInTheDocument()
  expect(onOpenMCP).not.toHaveBeenCalled()
  await waitFor(() => expect(dialog.getByRole('button', { name: 'app.retry' })).toBeEnabled())
  fireEvent.click(dialog.getByRole('button', { name: 'app.retry' }))
  await waitFor(() => expect(gateway.mcpAction).toHaveBeenCalledTimes(2))
  expect(authorization.createClient).toHaveBeenCalledExactlyOnceWith({ name: 'Codex', scopes: ['files:read'], approval_bypass: false })
  expect(gateway.mcpAction).toHaveBeenLastCalledWith({
    ...target, target_id: selection.target_id, expected_config_version: selection.version, action: 'apply_configuration',
    name: 'termous', token: credential.token, client_id: credential.client.id, expected_client_revision: credential.client.revision,
  })
  expect(await dialog.findByText('settings.mcp.codexManagement.result.applied')).toBeInTheDocument()
  expect(dialog.queryByText(credential.token)).not.toBeInTheDocument()
})

it('复用权限选择器并提交实际客户端修订，旧连接收到重连提示', async () => {
  const configuration: CodexMcpConfiguration = {
    ...selection,
    entries: [{ name: 'custom', source: 'user', writable: true, enabled: true, reusable_credential: true, client }],
  }
  const { dialog, gateway, authorization, entry } = setup(configuration, 'available')
  gateway.mcpAction.mockResolvedValue({ state: 'reconnect_required', configuration })
  expect(await dialog.findByText(path)).toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: 'codingAgent.integrations.mcpManagement.editPermissions' }))
  expect(dialog.getByText('codingAgent.integrations.mcpManagement.sharedPermissions')).toBeInTheDocument()
  fireEvent.click(dialog.getByRole('button', { name: 'fixture-permissions' }))
  fireEvent.click(dialog.getByRole('button', { name: 'app.save' }))
  expect(gateway.mcpAction).toHaveBeenCalledExactlyOnceWith({
    ...target, name: 'custom', action: 'update_permissions', target_id: selection.target_id, expected_config_version: selection.version,
    client_id: client.id, expected_client_revision: client.revision, scopes: ['files:read'], approval_bypass: false,
  })
  expect(await dialog.findByText('codingAgent.integrations.mcpManagement.reconnectHint')).toBeInTheDocument()
  expect(authorization.reloadClients).toHaveBeenCalledTimes(1)
  fireEvent.click(dialog.getByRole('button', { name: 'Close' }))
  expect(entry).toHaveAttribute('aria-expanded', 'true')
  await waitFor(() => expect(screen.getByRole('dialog', { name: 'codingAgent.integrations.entryTitle' })).toHaveFocus())
})
