import { useState } from 'react'
import { App as AntdApp } from 'antd'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { McpClientToken } from '#entities/mcp-access'
import type { CodexMcpGateway } from '#entities/coding-agent'
import { McpTokenDialog } from './McpTokenDialog'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}))

const endpoint = 'http://127.0.0.1:49217/mcp'
const token = 'tmcp_client-1.abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'
const result: McpClientToken = {
  client: {
    id: 'client-1',
    name: 'Codex',
    source: 'external',
    read_only: false,
    enabled: true,
    approval_bypass: false,
    scopes: ['hosts:read', 'sessions:read'],
    host_access_mode: 'all_saved',
    token_prefix: 'tmcp_client-1',
    revision: 1,
    created_at: '2026-08-13T00:00:00Z',
    updated_at: '2026-08-13T00:00:00Z',
  },
  token,
}
const expectedConfig = JSON.stringify({
  mcpServers: {
    termous: {
      type: 'http',
      url: endpoint,
      headers: { Authorization: `Bearer ${token}` },
    },
  },
}, null, 2)
const expectedCodexConfig = [
  '[mcp_servers.termous]',
  `url = "${endpoint}"`,
  'tool_timeout_sec = 180',
  '',
  '[mcp_servers.termous.http_headers]',
  `Authorization = "Bearer ${token}"`,
].join('\n')
const originalTermousDescriptor = Object.getOwnPropertyDescriptor(window, 'termous')
const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

afterEach(() => {
  restoreProperty(window, 'termous', originalTermousDescriptor)
  restoreProperty(navigator, 'clipboard', originalClipboardDescriptor)
  vi.restoreAllMocks()
})

describe('McpTokenDialog', () => {
  it('精确复制令牌与完整配置，并分别显示成功反馈', async () => {
    const user = userEvent.setup()
    const bridgeWriteText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined)
    const navigatorWriteText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined)
    installClipboard(bridgeWriteText, navigatorWriteText)
    renderDialog()

    const copyToken = screen.getByRole('button', { name: 'settings.mcp.copyTokenLabel' })
    const copyConfig = screen.getByRole('button', { name: 'settings.mcp.copyConfigLabel' })
    await user.click(copyToken)
    await waitFor(() => expect(bridgeWriteText).toHaveBeenNthCalledWith(1, token))
    await waitFor(() => expect(copyToken).toHaveTextContent('settings.mcp.copied'))

    await user.click(copyConfig)
    await waitFor(() => expect(bridgeWriteText).toHaveBeenNthCalledWith(2, expectedConfig))
    expect(JSON.parse(bridgeWriteText.mock.calls[1]?.[0] ?? '{}')).toEqual(JSON.parse(expectedConfig))
    await waitFor(() => expect(copyConfig).toHaveTextContent('settings.mcp.copied'))
    expect(navigatorWriteText).not.toHaveBeenCalled()
  })

  it('保留手动 TOML，并通过所选安装的预览使用本次令牌导入', async () => {
    const user = userEvent.setup()
    const bridgeWriteText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined)
    const navigatorWriteText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined)
    installClipboard(bridgeWriteText, navigatorWriteText)
    const configuration = {
      target_id: 'local-config', path: 'C:/isolated/config.toml', version: 'preview-1', default_name: 'termous-local', entries: [],
    }
    const gateway: CodexMcpGateway = {
      mcpTargets: vi.fn().mockResolvedValue([
        { id: 'native', available: true, connected: false, path: 'C:/tools/codex.exe', version: '1.0', kind: 'path' },
        { id: 'active', available: true, connected: true, path: 'C:/apps/codex.exe', version: '1.1', kind: 'windows-app' },
      ]),
      mcpConfiguration: vi.fn().mockResolvedValue(configuration),
      mcpAction: vi.fn().mockResolvedValue({ state: 'pending_verification', configuration }),
    }
    renderDialog(vi.fn(), gateway)

    const tablist = within(screen.getByRole('tablist'))
    const configTab = tablist.getByRole('tab', { name: 'settings.mcp.configFileTab' })
    const codexTab = tablist.getByRole('tab', { name: 'settings.mcp.codexTab' })
    const importTab = tablist.getByRole('tab', { name: 'settings.mcp.codexImportTab' })
    const savedButton = screen.getByRole('button', { name: 'settings.mcp.tokenSaved' })
    expect(configTab).toHaveAttribute('aria-selected', 'true')
    expect(savedButton).toHaveClass('ant-btn-default')

    await user.click(codexTab)
    expect(codexTab).toHaveAttribute('aria-selected', 'true')
    expect(savedButton).toHaveClass('ant-btn-default')
    const codexPanel = within(screen.getByRole('tabpanel', { name: 'settings.mcp.codexTab' }))
    expect(codexPanel.getByText('settings.mcp.codexManualHint')).toBeInTheDocument()
    expect(codexPanel.getByLabelText('settings.mcp.codexTab').textContent).toBe(expectedCodexConfig)
    const copyCodexConfig = screen.getByRole('button', { name: 'settings.mcp.copyCodexConfigLabel' })
    await user.click(copyCodexConfig)
    await waitFor(() => expect(bridgeWriteText).toHaveBeenNthCalledWith(1, expectedCodexConfig))
    await waitFor(() => expect(copyCodexConfig).toHaveTextContent('settings.mcp.copied'))

    await user.click(importTab)
    expect(importTab).toHaveAttribute('aria-selected', 'true')
    expect(codexTab).toHaveAttribute('aria-selected', 'false')
    expect(savedButton).toHaveClass('ant-btn-default')
    const importPanel = within(screen.getByRole('tabpanel', { name: 'settings.mcp.codexImportTab' }))
    expect(await importPanel.findByText(configuration.path)).toBeInTheDocument()
    expect(importPanel.getByRole('heading', { name: 'settings.mcp.codexManagement.importTarget' })).toBeInTheDocument()
    expect(importPanel.getByText('termous-local')).toBeInTheDocument()
    expect(importPanel.getByText('settings.mcp.codexManagement.currentConnection')).toBeInTheDocument()
    expect(importPanel.getByRole('radio', { checked: true })).toHaveAttribute('value', 'active')
    expect(gateway.mcpConfiguration).toHaveBeenCalledWith({ engine_id: 'codex', installation_id: 'active' }, expect.any(AbortSignal))
    const scopeCount = importPanel.getByText('settings.mcp.codexManagement.scopeCount')
    await user.hover(scopeCount)
    const scopeTooltip = within(await screen.findByRole('tooltip'))
    expect(scopeTooltip.getByText('settings.mcp.scope.hosts_read')).toBeInTheDocument()
    expect(scopeTooltip.getByText('settings.mcp.scope.sessions_read')).toBeInTheDocument()
    await user.unhover(scopeCount)
    await user.click(importPanel.getByRole('button', { name: 'settings.mcp.codexManagement.import' }))
    expect(gateway.mcpAction).toHaveBeenCalledWith({
      action: 'apply_configuration', engine_id: 'codex', installation_id: 'active', name: 'termous-local',
      target_id: configuration.target_id, expected_config_version: configuration.version,
      token, client_id: result.client.id, expected_client_revision: result.client.revision,
    })
    const notice = await screen.findByText('settings.mcp.codexManagement.importReceipt.success')
    expect(screen.getByRole('dialog')).not.toContainElement(notice)
    const receipt = within(screen.getByRole('status'))
    expect(receipt.getByText('settings.mcp.codexManagement.importReceipt.pending_verification')).toBeInTheDocument()
    expect(bridgeWriteText).toHaveBeenCalledTimes(1)
  })

  it('无法确认写入时显示待确认，收到成功回执后更新导入状态', async () => {
    const user = userEvent.setup()
    const configuration = {
      target_id: 'local-config', path: 'C:/isolated/config.toml', version: 'preview-1', default_name: 'termous', entries: [],
    }
    const mcpAction = vi.fn<CodexMcpGateway['mcpAction']>()
      .mockResolvedValueOnce({ state: 'uncertain', configuration })
      .mockResolvedValueOnce({ state: 'pending_verification', configuration })
    renderDialog(vi.fn(), {
      mcpTargets: vi.fn().mockResolvedValue([
        { id: 'native', available: true, connected: false, path: 'C:/tools/codex.exe', version: '1.0', kind: 'path' },
      ]),
      mcpConfiguration: vi.fn().mockResolvedValue(configuration),
      mcpAction,
    })

    await user.click(screen.getByRole('tab', { name: 'settings.mcp.codexImportTab' }))
    const importPanel = within(screen.getByRole('tabpanel', { name: 'settings.mcp.codexImportTab' }))
    const write = await importPanel.findByRole('button', { name: 'settings.mcp.codexManagement.import' })
    await user.click(write)
    expect(await importPanel.findByText('settings.mcp.codexManagement.importReceipt.unconfirmed')).toBeInTheDocument()
    expect(importPanel.queryByText('settings.mcp.codexManagement.importReceipt.success')).not.toBeInTheDocument()

    await user.click(write)
    const notice = await screen.findByText('settings.mcp.codexManagement.importReceipt.success')
    expect(screen.getByRole('dialog')).not.toContainElement(notice)
    expect(importPanel.queryByText('settings.mcp.codexManagement.importReceipt.unconfirmed')).not.toBeInTheDocument()
  })

  it('从安装卡片选择另一份 Codex 配置，并把写入绑定到当前目标', async () => {
    const user = userEvent.setup()
    const mcpConfiguration = vi.fn<CodexMcpGateway['mcpConfiguration']>().mockImplementation(async selection => {
      const id = 'installation_id' in selection ? selection.installation_id : ''
      return { target_id: id, version: `preview-${id}`, path: `C:/isolated/${id}/config.toml`, default_name: 'termous', entries: [] }
    })
    const mcpAction = vi.fn<CodexMcpGateway['mcpAction']>().mockResolvedValue({ state: 'pending_verification' })
    renderDialog(vi.fn(), {
      mcpTargets: vi.fn().mockResolvedValue([
        { id: 'cli', available: true, connected: false, path: 'C:/tools/codex.exe', version: 'codex-cli 2.0', kind: 'path' },
        { id: 'active', available: true, connected: true, path: 'C:/apps/codex.exe', version: '1.1', kind: 'windows-app' },
        { id: 'unavailable', available: false, connected: false, path: 'C:/old/codex.exe', version: '', kind: 'selected' },
      ]),
      mcpConfiguration,
      mcpAction,
    })

    await user.click(screen.getByRole('tab', { name: 'settings.mcp.codexImportTab' }))
    const panel = within(screen.getByRole('tabpanel', { name: 'settings.mcp.codexImportTab' }))
    expect(await panel.findByText('C:/isolated/active/config.toml')).toBeInTheDocument()
    expect(panel.getByRole('radio', { name: /installationUnavailable/ })).toBeDisabled()
    await user.click(panel.getByText('C:/tools/codex.exe'))
    expect(await panel.findByText('C:/isolated/cli/config.toml')).toBeInTheDocument()
    expect(panel.getByRole('radio', { checked: true })).toHaveAttribute('value', 'cli')
    await user.click(panel.getByRole('button', { name: 'settings.mcp.codexManagement.import' }))
    expect(mcpAction).toHaveBeenCalledWith(expect.objectContaining({
      installation_id: 'cli', target_id: 'cli', expected_config_version: 'preview-cli', name: 'termous',
    }))
  })

  it('禁止通过关闭按钮、Escape 或遮罩绕过保存确认', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    renderDialog(onClose)
    const dialog = screen.getByRole('dialog', { name: /settings\.mcp\.tokenTitle/ })

    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(dialog).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    const wrap = dialog.closest('.ant-modal-wrap')
    expect(wrap).not.toBeNull()
    fireEvent.mouseDown(wrap as Element)
    fireEvent.mouseUp(wrap as Element)
    fireEvent.click(wrap as Element)
    expect(screen.getByText(token)).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('确认保存时先同步清除 DOM 中的令牌，再于下一帧关闭', () => {
    const onClose = vi.fn()
    renderDialog(onClose)
    let closeFrame: FrameRequestCallback | undefined
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      closeFrame = callback
      return 1
    })

    expect(document.body.textContent).toContain(token)
    expect(document.body.textContent).toContain(`Bearer ${token}`)
    fireEvent.click(screen.getByRole('tab', { name: 'settings.mcp.codexTab' }))
    expect(screen.getByRole('tabpanel', { name: 'settings.mcp.codexTab' }))
      .toHaveTextContent('http_headers')
    fireEvent.click(screen.getByRole('tab', { name: 'settings.mcp.codexImportTab' }))
    expect(screen.getByRole('tabpanel', { name: 'settings.mcp.codexImportTab' })).toHaveTextContent('settings.mcp.codexManagement.unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'settings.mcp.tokenSaved' }))

    expect(document.body.textContent).not.toContain(token)
    expect(document.body.textContent).not.toContain(`Bearer ${token}`)
    expect(onClose).not.toHaveBeenCalled()
    act(() => closeFrame?.(performance.now()))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('复制失败时保留令牌并允许重试，且不展示内部错误', async () => {
    const user = userEvent.setup()
    const bridgeWriteText = vi.fn<(value: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('CLIPBOARD_INTERNAL_SENTINEL'))
      .mockResolvedValueOnce(undefined)
    const navigatorWriteText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined)
    installClipboard(bridgeWriteText, navigatorWriteText)
    renderDialog()
    const copyToken = screen.getByRole('button', { name: 'settings.mcp.copyTokenLabel' })

    await user.click(copyToken)
    expect(await screen.findByText('settings.mcp.operationFailed')).toBeInTheDocument()
    expect(screen.getByText(token)).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('CLIPBOARD_INTERNAL_SENTINEL')

    await user.click(copyToken)
    await waitFor(() => expect(bridgeWriteText).toHaveBeenNthCalledWith(2, token))
    await waitFor(() => expect(copyToken).toHaveTextContent('settings.mcp.copied'))
    expect(screen.getByText(token)).toBeInTheDocument()
  })
})

function renderDialog(onClose = vi.fn(), codexMcp?: CodexMcpGateway) {
  function Harness() {
    const [value, setValue] = useState<McpClientToken | null>(result)
    return (
      <AntdApp>
        <McpTokenDialog
          result={value}
          endpoint={endpoint}
          codexMcp={codexMcp}
          onClose={() => {
            onClose()
            setValue(null)
          }}
        />
      </AntdApp>
    )
  }
  return render(<Harness />)
}

function installClipboard(
  bridgeWriteText: (value: string) => Promise<void>,
  navigatorWriteText: (value: string) => Promise<void>,
) {
  Object.defineProperty(window, 'termous', {
    configurable: true,
    value: { clipboard: { writeText: bridgeWriteText } },
  })
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: navigatorWriteText },
  })
}

function restoreProperty(
  target: object,
  key: PropertyKey,
  descriptor: PropertyDescriptor | undefined,
) {
  if (descriptor) {
    Object.defineProperty(target, key, descriptor)
    return
  }
  Reflect.deleteProperty(target, key)
}
