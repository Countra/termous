import { App as AntdApp } from 'antd'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { approvalRequiredScopes, mcpScopes, type McpClient } from '#entities/mcp-access'
import { McpClientEditor } from './McpClientEditor'
import { mcpScopeCatalog } from '../model/mcpScopeCatalog'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { resolvedLanguage: 'zh-CN' },
    t: (key: string, values?: { count?: number; total?: number; group?: string }) => {
      if (values?.count !== undefined && values.total !== undefined) {
        return `${key}:${values.count}/${values.total}`
      }
      if (values?.group !== undefined) {
        return `${key}:${values.group}`
      }
      return key
    },
  }),
}))

const client: McpClient = {
  id: 'client-1',
  name: 'Codex',
  source: 'external',
  read_only: false,
  enabled: true,
  approval_bypass: false,
  scopes: ['hosts:probe', 'commands:interrupt'],
  host_access_mode: 'all_saved',
  token_prefix: 'tmcp_abcd',
  revision: 1,
  created_at: '2026-08-13T00:00:00Z',
  updated_at: '2026-08-13T00:00:00Z',
}

function renderEditor({
  editingClient = null,
  busy = false,
  disabled = false,
  onCancel = vi.fn(),
  onSubmit = vi.fn(async () => undefined),
}: {
  editingClient?: McpClient | null
  busy?: boolean
  disabled?: boolean
  onCancel?: () => void
  onSubmit?: (value: {
    name: string
    approval_bypass: boolean
    scopes: McpClient['scopes']
  }) => Promise<void>
} = {}) {
  return {
    onCancel,
    onSubmit,
    ...render(
      <AntdApp>
        <McpClientEditor
          open
          client={editingClient}
          busy={busy}
          disabled={disabled}
          onCancel={onCancel}
          onSubmit={onSubmit}
        />
      </AntdApp>,
    ),
  }
}

describe('McpClientEditor', () => {
  it('新建客户端保持精简信息层级，并按领域展示权限组', () => {
    renderEditor()

    expect(screen.queryByText('settings.mcp.editorCreateHint')).not.toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.clientIdentity')).not.toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.clientIdentityHint')).not.toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.permissionsHint')).not.toBeInTheDocument()
    expect(scopeCheckbox('hosts_read')).toBeChecked()
    expect(scopeCheckbox('sessions_read')).toBeChecked()
    expect(scopeCheckbox('hosts_probe')).not.toBeChecked()
    expect(scopeCheckbox('sessions_connect')).not.toBeChecked()
    expect(scopeCheckbox('sessions_close')).not.toBeChecked()
    expect(scopeCheckbox('commands_execute')).not.toBeChecked()
    expect(scopeCheckbox('commands_read')).not.toBeChecked()
    expect(scopeCheckbox('commands_interrupt')).not.toBeChecked()
    expect(scopeCheckbox('environments_use')).not.toBeChecked()
    expect(scopeCheckbox('environments_read')).not.toBeChecked()
    expect(scopeCheckbox('environments_manage')).not.toBeChecked()
    expect(scopeCheckbox('files_read')).not.toBeChecked()
    expect(scopeCheckbox('files_connect')).not.toBeChecked()
    expect(scopeCheckbox('files_close')).not.toBeChecked()
    expect(scopeCheckbox('files_write')).not.toBeChecked()
    expect(scopeCheckbox('files_delete')).not.toBeChecked()
    expect(scopeCheckbox('files_search')).not.toBeChecked()
    expect(scopeCheckbox('files_transfer')).not.toBeChecked()
    expect(scopeCheckbox('files_cancel')).not.toBeChecked()
    expect(scopeCheckbox('system_read')).not.toBeChecked()
    expect(scopeCheckbox('processes_read')).not.toBeChecked()
    expect(scopeCheckbox('processes_terminate')).not.toBeChecked()
    expect(scopeCheckbox('services_read')).not.toBeChecked()
    expect(scopeCheckbox('services_manage')).not.toBeChecked()
    expect(scopeCheckbox('docker_read')).not.toBeChecked()
    expect(scopeCheckbox('docker_manage')).not.toBeChecked()
    for (const kind of ['images', 'volumes', 'networks']) {
      expect(scopeCheckbox(`docker_${kind}_read`)).not.toBeChecked()
      expect(scopeCheckbox(`docker_${kind}_manage`)).not.toBeChecked()
    }
    expect(scopeCheckbox('crontab_read')).not.toBeChecked()
    expect(scopeCheckbox('crontab_write')).not.toBeChecked()
    expect(scopeCheckbox('forwarding_read')).not.toBeChecked()
    expect(scopeCheckbox('forwarding_manage')).not.toBeChecked()
    expect(scopeCheckbox('snippets_read')).not.toBeChecked()
    expect(scopeCheckbox('snippets_write')).not.toBeChecked()
    expect(scopeCheckbox('files_batch_rename')).not.toBeChecked()
    expect(approvalBypassSwitch()).not.toBeChecked()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.hosts/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.sessions/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.commands/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.environments/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.files/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.system/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.processes/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.services/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.docker/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.crontab/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.forwarding/ })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /settings\.mcp\.permissionGroup\.snippets/ })).toBeInTheDocument()
    expect(screen.getAllByText('settings.mcp.approvalRequired')).toHaveLength(approvalRequiredScopes.filter(scope => scope !== 'environments:read').length)
    expect(screen.getByText('settings.mcp.approvalForOtherValues')).toBeInTheDocument()
    expect(screen.getByText(`settings.mcp.selectedPermissions:2/${mcpScopes.length}`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'settings.mcp.restoreReadOnly' })).toBeEnabled()
  })

  it('悬停权限说明时展示权限名称与完整说明', async () => {
    const user = userEvent.setup()
    renderEditor()

    const trigger = screen.getByText('settings.mcp.scopeDescription.files_transfer')
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    await user.hover(trigger)

    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip).toHaveTextContent('settings.mcp.scope.files_transfer')
    expect(tooltip).toHaveTextContent('settings.mcp.scopeDescription.files_transfer')
    expect(trigger).toHaveAttribute('aria-describedby', tooltip.id)
  })

  it('分组选择支持半选补齐和全部清空，且不影响其他权限组', async () => {
    const user = userEvent.setup()
    renderEditor()

    const hosts = permissionGroup('hosts')
    expect(hosts).toHaveAccessibleName('settings.mcp.permissionGroup.hosts')
    expect(hosts).toHaveAccessibleDescription('settings.mcp.permissionGroupHint.hosts')

    const selectHosts = groupToggle('hosts')
    expect(selectHosts).toHaveAttribute('aria-pressed', 'mixed')
    await user.click(selectHosts)

    expect(scopeCheckbox('hosts_read')).toBeChecked()
    expect(scopeCheckbox('hosts_probe')).toBeChecked()
    expect(scopeCheckbox('sessions_read')).toBeChecked()
    expect(screen.getByText(`settings.mcp.selectedPermissions:3/${mcpScopes.length}`)).toBeInTheDocument()

    const clearHosts = groupToggle('hosts')
    expect(clearHosts).toHaveAccessibleName(
      'settings.mcp.groupPermissionsToggleLabel:settings.mcp.permissionGroup.hosts',
    )
    expect(clearHosts).toHaveAttribute('aria-pressed', 'true')
    await user.click(clearHosts)

    expect(scopeCheckbox('hosts_read')).not.toBeChecked()
    expect(scopeCheckbox('hosts_probe')).not.toBeChecked()
    expect(scopeCheckbox('sessions_read')).toBeChecked()
    expect(screen.getByText(`settings.mcp.selectedPermissions:1/${mcpScopes.length}`)).toBeInTheDocument()
    expect(groupToggle('hosts')).toHaveAttribute('aria-pressed', 'false')
  })

  it('会话分组批量选择和清空同步高风险提示', async () => {
    const user = userEvent.setup()
    renderEditor()

    expect(groupToggle('sessions')).toHaveAttribute('aria-pressed', 'mixed')
    await user.click(groupToggle('sessions'))

    expect(scopeCheckbox('sessions_read')).toBeChecked()
    expect(scopeCheckbox('sessions_connect')).toBeChecked()
    expect(scopeCheckbox('sessions_close')).toBeChecked()
    expect(screen.getByRole('alert')).toHaveTextContent('settings.mcp.closeScopeDescription')

    await user.click(groupToggle('sessions'))

    expect(scopeCheckbox('sessions_read')).not.toBeChecked()
    expect(scopeCheckbox('sessions_connect')).not.toBeChecked()
    expect(scopeCheckbox('sessions_close')).not.toBeChecked()
    expect(screen.queryByText('settings.mcp.closeScopeDescription')).not.toBeInTheDocument()
  })

  it('分组全选保持权限规范顺序且不联动无需审批', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => undefined)
    renderEditor({
      editingClient: { ...client, approval_bypass: true },
      onSubmit,
    })

    await user.click(groupToggle('files'))

    expect(approvalBypassSwitch()).toBeChecked()
    for (const scope of [
      'read',
      'connect',
      'close',
      'write',
      'delete',
      'batch_rename',
      'search',
      'transfer',
      'cancel',
    ]) {
      expect(scopeCheckbox(`files_${scope}`)).toBeChecked()
    }
    await user.click(screen.getByRole('button', { name: 'app.save' }))

    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Codex',
      approval_bypass: true,
      scopes: [
        'hosts:probe',
        'commands:interrupt',
        'files:read',
        'files:connect',
        'files:close',
        'files:write',
        'files:delete',
        'files:batch_rename',
        'files:search',
        'files:transfer',
        'files:cancel',
      ],
    })
  })

  it.each([false, true])('全局选择、取消和重新选择保留审批设置（无需审批：%s）', async (approvalBypass) => {
    const user = userEvent.setup()
    const { onSubmit } = renderEditor({ editingClient: { ...client, approval_bypass: approvalBypass } })

    await user.click(screen.getByRole('button', { name: 'settings.mcp.selectAllPermissions' }))

    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).toBeChecked()
    expect(approvalBypassSwitch()).toHaveProperty('ariaChecked', String(approvalBypass))
    expect(screen.getByText(`settings.mcp.selectedPermissions:${mcpScopes.length}/${mcpScopes.length}`)).toBeInTheDocument()

    await user.click(scopeCheckbox('desktops_control'))
    expect(screen.getByRole('button', { name: 'settings.mcp.selectAllPermissions' })).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'settings.mcp.selectAllPermissions' }))
    expect(scopeCheckbox('desktops_control')).toBeChecked()

    await user.click(screen.getByRole('button', { name: 'settings.mcp.clearAllPermissions' }))

    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked()
    expect(approvalBypassSwitch()).toHaveProperty('ariaChecked', String(approvalBypass))
    expect(screen.getByRole('status')).toHaveTextContent('settings.mcp.permissionsEmpty')
    expect(screen.getByRole('button', { name: 'app.save' })).toBeDisabled()
    expect(onSubmit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'settings.mcp.selectAllPermissions' }))
    await user.click(screen.getByRole('button', { name: 'app.save' }))

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      name: 'Codex',
      approval_bypass: approvalBypass,
      scopes: [...mcpScopes],
    })
  })

  it('文件管理写入权限不会隐式授权删除，删除默认保持审批', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderEditor({ editingClient: { ...client, scopes: ['files:write'] } })
    expect(scopeCheckbox('files_write')).toBeChecked()
    expect(scopeCheckbox('files_delete')).not.toBeChecked()
    await user.click(scopeCheckbox('files_delete'))
    expect(approvalBypassSwitch()).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'app.save' }))
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Codex', approval_bypass: false, scopes: ['files:write', 'files:delete'] })
  })

  it('导入导出权限提交 exchange 标识，不隐式授予写入、执行或免审批', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderEditor({ editingClient: { ...client, scopes: ['desktop_workflows:read'] } })

    expect(scopeCheckbox('desktop_workflows_exchange')).not.toBeChecked()
    await user.click(scopeCheckbox('desktop_workflows_exchange'))
    expect(scopeCheckbox('desktop_workflows_write')).not.toBeChecked()
    expect(scopeCheckbox('desktop_workflows_run')).not.toBeChecked()
    expect(approvalBypassSwitch()).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'app.save' }))

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      name: 'Codex',
      approval_bypass: false,
      scopes: ['desktop_workflows:read', 'desktop_workflows:exchange'],
    })
  })

  it('编辑时回填权限，提交名称与规范顺序的精确权限集合', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn(async () => undefined)
    renderEditor({ editingClient: client, onSubmit })

    expect(screen.getByRole('textbox', { name: 'settings.mcp.clientName' })).toHaveValue('Codex')
    expect(scopeCheckbox('hosts_probe')).toBeChecked()
    expect(scopeCheckbox('commands_interrupt')).toBeChecked()
    await user.clear(screen.getByRole('textbox', { name: 'settings.mcp.clientName' }))
    await user.type(screen.getByRole('textbox', { name: 'settings.mcp.clientName' }), '  Codex Desktop  ')
    await user.click(scopeCheckbox('sessions_read'))
    await user.click(scopeCheckbox('files_transfer'))
    await user.click(scopeCheckbox('docker_manage'))
    await user.click(approvalBypassSwitch())
    await user.click(screen.getByRole('button', { name: 'app.save' }))

    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Codex Desktop',
      approval_bypass: true,
      scopes: ['hosts:probe', 'sessions:read', 'commands:interrupt', 'files:transfer', 'docker:manage'],
    })
  })

  it('无需审批默认关闭，开启后更新敏感权限提示并显示高风险警告', async () => {
    const user = userEvent.setup()
    renderEditor()

    expect(approvalBypassSwitch()).not.toBeChecked()
    expect(screen.getAllByText('settings.mcp.approvalRequired')).toHaveLength(approvalRequiredScopes.filter(scope => scope !== 'environments:read').length)
    expect(screen.getByText('settings.mcp.approvalForOtherValues')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approvalBypassDescription')).not.toBeInTheDocument()

    await user.click(approvalBypassSwitch())

    expect(approvalBypassSwitch()).toBeChecked()
    expect(screen.queryByText('settings.mcp.approvalRequired')).not.toBeInTheDocument()
    expect(screen.getAllByText('settings.mcp.approvalBypassed')).toHaveLength(approvalRequiredScopes.length)
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('settings.mcp.approvalBypassTitle')
    expect(alert).toHaveTextContent('settings.mcp.approvalBypassDescription')
    expect(alert).not.toHaveTextContent('settings.mcp.environmentBypassHint')
    await user.click(scopeCheckbox('environments_manage'))
    expect(scopeCheckbox('environments_read')).toBeChecked()
    expect(scopeCheckbox('environments_use')).not.toBeChecked()
    expect(alert).toHaveTextContent('settings.mcp.environmentBypassHint')
    await user.click(scopeCheckbox('environments_read'))
    expect(scopeCheckbox('environments_manage')).not.toBeChecked()
  })

  it('权限可以独立移除，空权限时显示校验并禁止保存', async () => {
    const user = userEvent.setup()
    renderEditor({ editingClient: client })

    await user.click(scopeCheckbox('hosts_probe'))
    await user.click(scopeCheckbox('commands_interrupt'))

    expect(screen.getByRole('status')).toHaveTextContent('settings.mcp.permissionsEmpty')
    expect(screen.getByRole('button', { name: /app\.save$/ })).toBeDisabled()
  })

  it('高风险权限始终带风险标识，选中时追加核心警告', async () => {
    const user = userEvent.setup()
    renderEditor()

    expect(screen.getAllByText('settings.mcp.highRisk')).toHaveLength(mcpScopeCatalog.filter((entry) => entry.destructive).length + 1)
    expect(screen.queryByText('settings.mcp.closeScopeDescription')).not.toBeInTheDocument()
    await user.click(scopeCheckbox('sessions_close'))
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('settings.mcp.closeScopeTitle')
    expect(alert).toHaveTextContent('settings.mcp.closeScopeDescription')
    await user.click(scopeCheckbox('sessions_close'))
    expect(screen.queryByText('settings.mcp.closeScopeDescription')).not.toBeInTheDocument()
  })

  it('Docker 资源权限可单独授予，不隐含容器或其他资源权限', async () => {
    const user = userEvent.setup()
    const { onSubmit } = renderEditor({ editingClient: client })
    await user.click(scopeCheckbox('docker_images_read'))
    await user.click(scopeCheckbox('docker_networks_manage'))
    expect(groupToggle('docker')).toHaveAttribute('aria-pressed', 'mixed')
    expect(scopeCheckbox('docker_manage')).not.toBeChecked()
    expect(scopeCheckbox('docker_networks_read')).not.toBeChecked()
    expect(scopeCheckbox('docker_volumes_manage')).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'app.save' }))
    expect(onSubmit).toHaveBeenCalledWith({
      name: 'Codex', approval_bypass: false,
      scopes: ['hosts:probe', 'commands:interrupt', 'docker:images:read', 'docker:networks:manage'],
    })
  })

  it('恢复默认只读不会自动保留其他授权', async () => {
    const user = userEvent.setup()
    renderEditor({
      editingClient: { ...client, approval_bypass: true },
    })

    expect(approvalBypassSwitch()).toBeChecked()

    await user.click(screen.getByRole('button', { name: 'settings.mcp.restoreReadOnly' }))

    expect(scopeCheckbox('hosts_read')).toBeChecked()
    expect(scopeCheckbox('sessions_read')).toBeChecked()
    expect(scopeCheckbox('hosts_probe')).not.toBeChecked()
    expect(scopeCheckbox('commands_interrupt')).not.toBeChecked()
    expect(approvalBypassSwitch()).not.toBeChecked()
  })

  it('保存期间锁定字段、权限与退出操作', () => {
    renderEditor({ editingClient: client, busy: true })

    expect(screen.getByRole('textbox', { name: 'settings.mcp.clientName' })).toBeDisabled()
    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).toBeDisabled()
    expect(groupToggle('hosts')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'settings.mcp.selectAllPermissions' })).toBeDisabled()
    expect(approvalBypassSwitch()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'app.cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /app\.save$/ })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
  })

  it('其他 MCP 操作进行时锁定编辑器但不显示提交 loading', () => {
    renderEditor({ editingClient: client, disabled: true })

    expect(screen.getByRole('textbox', { name: 'settings.mcp.clientName' })).toBeDisabled()
    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).toBeDisabled()
    expect(groupToggle('hosts')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'settings.mcp.selectAllPermissions' })).toBeDisabled()
    expect(approvalBypassSwitch()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'settings.mcp.restoreReadOnly' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'app.cancel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'app.save' })).toBeDisabled()
    expect(screen.queryByRole('img', { name: 'loading' })).not.toBeInTheDocument()
  })
})

function scopeCheckbox(scopeKey: string) {
  return screen.getByLabelText(new RegExp(`settings\\.mcp\\.scope\\.${scopeKey}`), { selector: 'input[type="checkbox"]' })
}

function permissionGroup(groupKey: string) {
  return screen.getByRole('group', { name: `settings.mcp.permissionGroup.${groupKey}` })
}

function groupToggle(groupKey: string) {
  return within(permissionGroup(groupKey)).getByRole('button', {
    name: `settings.mcp.groupPermissionsToggleLabel:settings.mcp.permissionGroup.${groupKey}`,
  })
}

function approvalBypassSwitch() {
  return screen.getByRole('switch', { name: 'settings.mcp.approvalBypass' })
}
