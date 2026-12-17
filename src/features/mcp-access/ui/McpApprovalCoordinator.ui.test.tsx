import type { ReactNode } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpApproval, McpApprovalOperation, McpClient } from '#entities/mcp-access'
import { decodeMcpApproval } from '../model/mcpAccessProtocol'

const testState = vi.hoisted(() => ({
  clients: [] as McpClient[],
  approvals: [] as McpApproval[],
  mutationKey: '',
  decideApproval: vi.fn(async () => undefined),
  reload: vi.fn(async () => undefined),
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { time?: string; count?: number; source?: string; target?: string }) => {
      if (values?.time) return `${key}:${values.time}`
      if (values?.count !== undefined) return `${key}:${values.count}`
      if (values?.source !== undefined && values.target !== undefined) {
        return `${key}:${values.source}->${values.target}`
      }
      return key
    },
  }),
}))

vi.mock('antd', async (importOriginal) => ({
  ...await importOriginal<typeof import('antd')>(),
  App: { useApp: () => ({ notification: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }) },
  Modal: ({ children, open, title }: { children?: ReactNode; open?: boolean; title?: ReactNode }) => open ? <div role="dialog">{title}{children}</div> : null,
  Button: ({ children, disabled, onClick }: { children?: ReactNode; disabled?: boolean; onClick?: () => void }) => (
    <button type="button" disabled={disabled} onClick={onClick}>{children}</button>
  ),
  Tag: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}))

vi.mock('../runtime/mcpAccessContext', () => ({
  useMcpAccessRuntime: () => ({
    clients: testState.clients,
    approvals: testState.approvals,
    mutationKey: testState.mutationKey,
    decideApproval: testState.decideApproval,
    reload: testState.reload,
  }),
}))

import { McpApprovalCoordinator } from './McpApprovalCoordinator'

describe('McpApprovalCoordinator', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-13T00:00:00Z'))
    testState.clients = [externalClient()]
    testState.approvals = [approvalFixture('2026-08-13T00:00:02Z')]
    testState.mutationKey = ''
    testState.decideApproval.mockClear()
    testState.reload.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('变量读值只显示所选键与目标，并按看到的审批版本作出决定', () => {
    const request = { ...approvalFixture('2026-08-13T00:02:00Z'), kind: 'environment', agent_session_id: 'conversation-1',
      operation: { domain: 'environments', action: 'values.read', environment: {
        action: 'values.read', kind: 'template', name: 'Build', id: 'e', revision: 4, source: 'user',
        ssh_profile_ids: ['profile-one', 'profile-two'], names: ['MODE'], env: { MODE: 'private-value' },
      } } }
    testState.approvals = [decodeMcpApproval(request)]
    const view = render(<McpApprovalCoordinator />)
    expect(screen.getByText('conversation-1')).toBeInTheDocument()
    expect(screen.getByText('MODE')).toBeInTheDocument()
    expect(screen.getByText('profile-one')).toBeInTheDocument()
    expect(screen.getByText('profile-two')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.environment.disclosure')).toBeInTheDocument()
    expect(screen.queryByText('private-value')).toBeNull()
    fireEvent.click(screen.getByText('settings.mcp.approval.allowOnce'))
    expect(testState.decideApproval).toHaveBeenCalledWith(request.id, 'approve', false, request.revision)
    testState.approvals = [decodeMcpApproval({ ...request, operation: {} })]
    view.rerender(<McpApprovalCoordinator />)
    expect(screen.getByText('settings.mcp.approval.allowOnce')).toBeDisabled()
    expect(screen.getByText('settings.mcp.approval.reject')).toBeEnabled()
    expect(screen.getByText('settings.mcp.approval.environment.invalid')).toBeInTheDocument()
  })

  it('重新确认预设的 SSH 连接目标时明确展示变更与影响范围', () => {
    testState.approvals = [decodeMcpApproval({ ...approvalFixture('2026-08-13T00:02:00Z'), kind: 'environment',
      operation: { domain: 'environments', action: 'presets.update', environment: {
        action: 'presets.update', kind: 'preset', name: 'Build', id: 'e', revision: 4, source: 'external',
        ssh_profile_ids: ['profile-one'], fields: ['ssh_route'],
      } } })]
    render(<McpApprovalCoordinator />)
    expect(screen.getByText('settings.mcp.approval.environment.field.ssh_route')).toBeInTheDocument()
    expect(screen.getByText('profile-one')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.allowOnce')).toBeEnabled()
  })

  it('显示真实倒计时，过期后禁用决定并只触发一次权威刷新', () => {
    const { container } = render(<McpApprovalCoordinator />)
    expect(screen.getByText('settings.mcp.approval.expiresIn:00:02')).toBeInTheDocument()
    expect(container.querySelector('[aria-live]')).toBeNull()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    act(() => vi.advanceTimersByTime(2_000))

    expect(screen.getByText('settings.mcp.approval.expired')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('settings.mcp.approval.expired')
    expect(testState.reload).toHaveBeenCalledTimes(1)
    const approve = screen.getByRole('button', { name: 'settings.mcp.approval.allowOnce' })
    expect(approve).toBeDisabled()
    fireEvent.click(approve)
    expect(testState.decideApproval).not.toHaveBeenCalled()

    act(() => vi.advanceTimersByTime(3_000))
    expect(testState.reload).toHaveBeenCalledTimes(1)
  })

  it('主机密钥确认阻塞期间不展示 MCP 审批', () => {
    render(<McpApprovalCoordinator blocked />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('文件审批先展示真实差异，查看不派发，切换审批重置视图后仅批准当前操作', () => {
    const file = { session_id: 'session-1', tool: 'termous.local.files.edit', directory: 'C:/workspace',
      path: 'C:/workspace/test.txt', create: false, before: 'original\n', after: 'changed\n',
      before_bytes: 9, after_bytes: 8, remember_allowed: false }
    testState.approvals = [{ ...approvalFixture('2026-08-13T00:02:00Z'), kind: 'local_tool',
      operation: { action: 'local_tool', remote_paths: [], local_paths: [], rename_mappings: [], local: file } }]
    const view = render(<McpApprovalCoordinator />)
    expect(screen.getByText('original')).toBeInTheDocument()
    expect(screen.getByText('changed')).toBeInTheDocument()
    fireEvent.click(screen.getByText('fileReview.before'))
    expect(screen.queryByText('changed')).not.toBeInTheDocument()
    expect(testState.decideApproval).not.toHaveBeenCalled()
    expect(screen.queryByText('localTools.rememberCommand')).not.toBeInTheDocument()
    testState.approvals = [{ ...testState.approvals[0]!, id: 'new-file-approval' }]
    view.rerender(<McpApprovalCoordinator />)
    expect(screen.getByText('changed')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'settings.mcp.approval.allowOnce' }))
    expect(testState.decideApproval).toHaveBeenCalledExactlyOnceWith('new-file-approval', 'approve', false)
  })

  it('两分钟审批隐藏并恢复十秒后仍可决定，不因界面卸载取消', () => {
    testState.approvals = [approvalFixture('2026-08-13T00:02:00Z')]
    const view = render(<McpApprovalCoordinator />)
    view.unmount()
    act(() => vi.advanceTimersByTime(10_000))
    render(<McpApprovalCoordinator />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.expiresIn:01:50')).toBeInTheDocument()
    expect(testState.decideApproval).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'settings.mcp.approval.allowOnce' }))
    expect(testState.decideApproval).toHaveBeenCalledWith(testState.approvals[0]!.id, 'approve', false)
  })

  it('系统通知选择指定审批，审批消失后恢复既有队列顺序', () => {
    const first = approvalFixture('2026-08-13T00:00:30Z')
    const second = { ...first, id: 'second', command: 'pwd' }
    testState.approvals = [first, second]
    const view = render(<McpApprovalCoordinator preferredApprovalId="second" />)
    fireEvent.click(screen.getByRole('button', { name: 'settings.mcp.approval.allowOnce' }))
    expect(testState.decideApproval).toHaveBeenLastCalledWith('second', 'approve', false)
    testState.approvals = [first]
    view.rerender(<McpApprovalCoordinator preferredApprovalId="second" />)
    fireEvent.click(screen.getByRole('button', { name: 'settings.mcp.approval.allowOnce' }))
    expect(testState.decideApproval).toHaveBeenLastCalledWith(first.id, 'approve', false)
  })

  it('系统消息先于审批订阅到达时对账一次，不自动决定审批', () => {
    testState.approvals = []
    const view = render(<McpApprovalCoordinator preferredApprovalId="requested" />)
    expect(testState.reload).toHaveBeenCalledTimes(1)
    testState.approvals = []
    view.rerender(<McpApprovalCoordinator preferredApprovalId="requested" />)
    expect(testState.reload).toHaveBeenCalledTimes(1)
    testState.approvals = [{ ...approvalFixture('2026-08-13T00:00:30Z'), id: 'requested' }]
    view.rerender(<McpApprovalCoordinator preferredApprovalId="requested" />)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(testState.decideApproval).not.toHaveBeenCalled()
  })

  it('审批先于客户端目录到达时先对账并隐藏持久化技术名称', () => {
    testState.clients = []
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      client_name: 'Termous Agent',
    }]
    const view = render(<McpApprovalCoordinator />)

    expect(screen.getByText('client-1')).toBeInTheDocument()
    expect(screen.queryByText('Termous Agent')).not.toBeInTheDocument()
    expect(testState.reload).toHaveBeenCalledTimes(1)

    testState.clients = [builtinAgentClient()]
    view.rerender(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.builtinAgentName')).toBeInTheDocument()
    expect(testState.reload).toHaveBeenCalledTimes(1)
  })

  it('AI 助手托管客户端的审批使用本地化产品名称', () => {
    testState.clients = [builtinAgentClient()]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.builtinAgentName')).toBeInTheDocument()
    expect(screen.queryByText('Termous Agent')).not.toBeInTheDocument()
  })

  it('其他 MCP 管理操作进行时禁用审批决定', () => {
    testState.mutationKey = 'client:client-2'
    render(<McpApprovalCoordinator />)

    expect(screen.getByRole('button', { name: 'settings.mcp.approval.reject' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'settings.mcp.approval.allowOnce' })).toBeDisabled()
  })

  it('在现有审批弹窗中展示文件管理上传路径、目标和冲突策略', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'files',
      command: '',
      session_ids: [],
      operation: {
        action: 'upload',
        file_session_id: 'file-session-1',
        host_name: '测试主机',
        remote_paths: [],
        remote_target: '/srv/releases',
        local_paths: ['C:\\work\\release.zip'],
        rename_mappings: [],
        overwrite_policy: 'rename',
        item_count: 1,
        total_bytes: 2048,
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.filesAction.upload')).toBeInTheDocument()
    expect(screen.getByText('测试主机')).toBeInTheDocument()
    expect(screen.getByText('C:\\work\\release.zip')).toBeInTheDocument()
    expect(screen.getByText('/srv/releases')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.overwrite.rename')).toBeInTheDocument()
    expect(screen.getByText('2.0 KB')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.command')).not.toBeInTheDocument()
  })

  it.each(['approve', 'reject'] as const)('删除审批完整展示范围与分类，%s 复用单次决定', (decision) => {
    const remotePaths = ['/srv/旧版本', '/srv/a\nb.txt', `/srv/${'long-name-'.repeat(20)}.log`]
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'files', command: '', session_ids: [],
      operation: {
        action: 'delete', file_session_id: 'file-session-1', host_name: '生产主机',
        remote_paths: remotePaths, local_paths: [], rename_mappings: [], recursive: true,
        top_level_count: 3, file_count: 7, directory_count: 2, symlink_count: 1,
        item_count: 10, total_bytes: 4096,
      },
    }]
    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.filesAction.delete')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.deleteWarning')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.deleteRecursive.enabled')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.deleteCounts.top_level_count')).toHaveTextContent('3')
    expect(screen.getByText('settings.mcp.approval.deleteCounts.file_count')).toHaveTextContent('7')
    expect(screen.getByText('settings.mcp.approval.deleteCounts.directory_count')).toHaveTextContent('2')
    expect(screen.getByText('settings.mcp.approval.deleteCounts.symlink_count')).toHaveTextContent('1')
    expect(screen.getByText('settings.mcp.approval.deleteTotalCount')).toHaveTextContent('10')
    expect(screen.getByText('4.0 KB')).toBeInTheDocument()
    const paths = screen.getByRole('region', { name: 'settings.mcp.approval.deletePaths' })
    expect(Array.from(paths.querySelectorAll('code'), (node) => node.textContent)).toEqual(remotePaths)
    paths.focus()
    expect(paths).toHaveFocus()

    fireEvent.click(screen.getByRole('button', { name: `settings.mcp.approval.${decision === 'approve' ? 'allowOnce' : 'reject'}` }))
    expect(testState.decideApproval).toHaveBeenCalledExactlyOnceWith('approval-1', decision, false)
  })

  it('非递归删除明确显示仅删除所选项目', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'), kind: 'files', command: '', session_ids: [],
      operation: {
        action: 'delete', file_session_id: 'file-session-1',
        remote_paths: ['/srv/link'], local_paths: [], rename_mappings: [], recursive: false,
        top_level_count: 1, file_count: 0, directory_count: 0, symlink_count: 1,
        item_count: 1, total_bytes: 0,
      },
    }]
    render(<McpApprovalCoordinator />)
    expect(screen.getByText('settings.mcp.approval.deleteRecursive.disabled')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.deleteRecursive.enabled')).not.toBeInTheDocument()
  })

  it('将文件管理文本保存目标标记为远程路径而不是源路径', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'files',
      command: '',
      session_ids: [],
      operation: {
        action: 'save_text',
        file_session_id: 'file-session-1',
        remote_paths: ['/srv/config.ini'],
        local_paths: [],
        rename_mappings: [],
        item_count: 1,
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.remotePath')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.remotePaths')).not.toBeInTheDocument()
  })

  it('在现有审批弹窗中逐项展示文件管理批量重命名映射', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'files',
      command: '',
      session_ids: [],
      operation: {
        action: 'batch_rename',
        file_session_id: 'file-session-1',
        host_name: '测试主机',
        remote_target: '/work',
        remote_paths: [],
        local_paths: [],
        item_count: 2,
        rule_count: 3,
        rename_mappings: [
          { source_name: 'a.txt', target_name: 'release-a.txt' },
          { source_name: 'b.txt', target_name: 'release-b.txt' },
        ],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.filesAction.batchRename')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.renameMappings')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.remoteDirectory')).toBeInTheDocument()
    expect(screen.getByText('/work')).toBeInTheDocument()
    expect(screen.getByText('a.txt')).toBeInTheDocument()
    expect(screen.getByText('release-a.txt')).toBeInTheDocument()
    expect(screen.getByText('b.txt')).toBeInTheDocument()
    expect(screen.getByText('release-b.txt')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.ruleCount')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('批量重命名未携带规则数时展示零条规则', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'files',
      command: '',
      session_ids: [],
      operation: {
        action: 'batch_rename',
        file_session_id: 'file-session-1',
        remote_target: '/work',
        remote_paths: [],
        local_paths: [],
        item_count: 1,
        rename_mappings: [{ source_name: 'a.txt', target_name: 'manual-a.txt' }],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.ruleCount')).toBeInTheDocument()
    expect(screen.getByText('0')).toBeInTheDocument()
  })

  it('完整展示并支持键盘浏览 500 项批量重命名映射', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'files',
      command: '',
      session_ids: [],
      operation: {
        action: 'batch_rename',
        file_session_id: 'file-session-1',
        remote_target: '/work',
        remote_paths: [],
        local_paths: [],
        item_count: 500,
        rule_count: 1,
        rename_mappings: Array.from({ length: 500 }, (_, index) => ({
          source_name: `source-${index}.txt`,
          target_name: `target-${index}.txt`,
        })),
      },
    }]

    render(<McpApprovalCoordinator />)

    const mappingList = screen.getByRole('list', { name: 'settings.mcp.approval.renameMappings' })
    expect(mappingList).toHaveAttribute('tabindex', '0')
    expect(screen.getAllByRole('listitem')).toHaveLength(500)
    expect(screen.getByRole('listitem', {
      name: 'settings.mcp.approval.renameMapping:source-499.txt->target-499.txt',
    })).toBeInTheDocument()
    mappingList.focus()
    expect(mappingList).toHaveFocus()
  })

  it('在同一审批弹窗中展示远程运维资源、参数和显式停用状态', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'remoteops',
      command: '',
      operation: {
        domain: 'crontab',
        action: 'update',
        resource_id: 'job-1',
        resource_name: '备份任务',
        schedule: '0 2 * * *',
        command: '/usr/local/bin/backup --daily',
        enabled: false,
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText(/settings\.mcp\.approval\.remoteOpsDomain\.crontab/)).toHaveTextContent(
      'settings.mcp.approval.remoteOpsAction.update',
    )
    expect(screen.getByText('备份任务 · job-1')).toBeInTheDocument()
    expect(screen.getByText('0 2 * * *')).toBeInTheDocument()
    expect(screen.getByText('/usr/local/bin/backup --daily')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.disabled')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.command')).not.toBeInTheDocument()
  })

  it('在同一审批弹窗中展示端口转发模式、运行方式和路由', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'forwarding',
      command: '',
      session_ids: [],
      operation: {
        action: 'start',
        resource_id: 'profile-1',
        resource_name: '数据库隧道',
        host_name: '测试2',
        mode: 'local',
        lifecycle: 'background_profile',
        bind_address: '127.0.0.1:15432',
        target_address: 'db.internal:5432',
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.forwardingAction.start')).toBeInTheDocument()
    expect(screen.getByText('数据库隧道')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.host')).toBeInTheDocument()
    expect(screen.getByText('测试2')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.forwardingModeValue.local')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.forwardingLifecycleValue.backgroundProfile')).toBeInTheDocument()
    expect(screen.getByText('127.0.0.1:15432')).toBeInTheDocument()
    expect(screen.getByText('db.internal:5432')).toBeInTheDocument()
  })

  it('停止端口转发时将操作对象标记为运行实例而不是转发配置', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'forwarding',
      command: '',
      session_ids: [],
      operation: {
        action: 'stop',
        resource_id: 'forward-1',
        resource_name: '临时转发',
        mode: 'local',
        lifecycle: 'background_once',
        bind_address: '127.0.0.1:18080',
        target_address: '127.0.0.1:8080',
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.forwardingAction.stop')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.resource')).toBeInTheDocument()
    expect(screen.getByText('临时转发')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.forwardingProfile')).not.toBeInTheDocument()
  })

  it.each([
    {
      mode: 'remote',
      direction: 'settings.mcp.approval.forwardingDirectionValue.remote',
      bindAddress: '0.0.0.0:18081',
      targetAddress: '127.0.0.1:8081',
    },
    {
      mode: 'dynamic',
      direction: 'settings.mcp.approval.forwardingDirectionValue.dynamic',
      bindAddress: '127.0.0.1:1080',
      targetAddress: '',
    },
  ])('展示 $mode 端口转发的网络方向', ({ mode, direction, bindAddress, targetAddress }) => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'forwarding',
      command: '',
      session_ids: [],
      operation: {
        action: 'start',
        mode,
        lifecycle: 'session',
        bind_address: bindAddress,
        target_address: targetAddress,
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText(`settings.mcp.approval.forwardingModeValue.${mode}`)).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.forwardingDirection')).toBeInTheDocument()
    expect(screen.getByText(direction)).toBeInTheDocument()
    expect(screen.getByText(bindAddress)).toBeInTheDocument()
    if (targetAddress) {
      expect(screen.getByText(targetAddress)).toBeInTheDocument()
    } else {
      expect(screen.queryByText('settings.mcp.approval.targetAddress')).not.toBeInTheDocument()
    }
  })

  it('在同一审批弹窗中展示代码片段内容和归属信息', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'snippet',
      command: '',
      session_ids: [],
      operation: {
        action: 'update',
        resource_id: 'snippet-1',
        resource_name: '查看端口',
        group_name: '诊断',
        shell: 'bash',
        description: '查看监听端口',
        tags: ['network', 'diagnostics'],
        command: 'ss -lntp',
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.snippetAction.update')).toBeInTheDocument()
    expect(screen.getByText('查看端口')).toBeInTheDocument()
    expect(screen.getByText('诊断')).toBeInTheDocument()
    expect(screen.getByText('bash')).toBeInTheDocument()
    expect(screen.getByText('network, diagnostics')).toBeInTheDocument()
    expect(screen.getByText('查看监听端口')).toBeInTheDocument()
    expect(screen.getByText('ss -lntp')).toBeInTheDocument()
  })

  it('删除代码片段分组时展示分组标签和保留片段的影响说明', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'snippet',
      command: '',
      session_ids: [],
      operation: {
        action: 'group_delete',
        resource_id: 'group-1',
        group_name: '临时诊断',
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.snippetAction.groupDelete')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.snippetGroup')).toBeInTheDocument()
    expect(screen.getByText('临时诊断')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.impact')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.snippetGroupDeleteImpact')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.snippet')).not.toBeInTheDocument()
  })

  it('修改代码片段分组名称时同时展示当前名称和新名称', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'snippet',
      command: '',
      session_ids: [],
      operation: {
        action: 'group_update',
        resource_id: 'group-1',
        resource_name: '旧分组',
        group_name: '新分组',
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.currentSnippetGroup')).toBeInTheDocument()
    expect(screen.getByText('旧分组')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.newSnippetGroupName')).toBeInTheDocument()
    expect(screen.getByText('新分组')).toBeInTheDocument()
  })

  it('分组名称未变化时只展示一次分组信息', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'snippet',
      command: '',
      session_ids: [],
      operation: {
        action: 'group_update',
        resource_id: 'group-1',
        resource_name: '诊断',
        group_name: '诊断',
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.snippetGroup')).toBeInTheDocument()
    expect(screen.getByText('诊断')).toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.currentSnippetGroup')).not.toBeInTheDocument()
    expect(screen.queryByText('settings.mcp.approval.newSnippetGroupName')).not.toBeInTheDocument()
  })

  it('调整代码片段分组顺序时展示完整项目数量', () => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'snippet',
      command: '',
      session_ids: [],
      operation: {
        action: 'groups_reorder',
        item_count: 4,
        remote_paths: [],
        local_paths: [],
        rename_mappings: [],
      },
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText('settings.mcp.approval.snippetAction.groupsReorder')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.itemCount')).toBeInTheDocument()
    expect(screen.getByText('settings.mcp.approval.itemCountValue:4')).toBeInTheDocument()
  })

  it.each<{
    name: string
    operation: McpApprovalOperation
    headline: RegExp
    details: string[]
  }>([
    {
      name: '进程终止',
      operation: {
        domain: 'processes', action: 'terminate', resource_id: '1234', resource_name: 'nginx',
        signal: 'kill', remote_paths: [], local_paths: [], rename_mappings: [],
      },
      headline: /remoteOpsDomain\.processes.*remoteOpsAction\.terminate/,
      details: ['nginx · 1234', 'kill'],
    },
    {
      name: 'Docker 重启',
      operation: {
        domain: 'docker', action: 'restart', resource_id: 'container-123', resource_name: 'api',
        timeout_seconds: 1, remote_paths: [], local_paths: [], rename_mappings: [],
      },
      headline: /remoteOpsDomain\.docker.*remoteOpsAction\.restart/,
      details: ['api · container-123', 'settings.mcp.approval.timeoutSeconds:1'],
    },
    {
      name: 'systemd 屏蔽',
      operation: {
        domain: 'services', action: 'mask', resource_id: 'nginx.service',
        remote_paths: [], local_paths: [], rename_mappings: [],
      },
      headline: /remoteOpsDomain\.services.*remoteOpsAction\.mask/,
      details: ['nginx.service'],
    },
    {
      name: 'Docker 镜像标签',
      operation: {
        domain: 'docker', resource_kind: 'images', action: 'tag', resource_id: 'sha256:image', image_tag: 'app:v2',
        remote_paths: [], local_paths: [], rename_mappings: [],
      },
      headline: /dockerResource\.images.*remoteOpsAction\.tag/,
      details: ['sha256:image', 'app:v2', 'settings.mcp.approval.dockerTagImpact'],
    },
    {
      name: 'Docker 数据卷删除',
      operation: {
        domain: 'docker', resource_kind: 'volumes', action: 'remove', resource_id: 'data',
        remote_paths: [], local_paths: [], rename_mappings: [],
      },
      headline: /dockerResource\.volumes.*remoteOpsAction\.delete/,
      details: ['data', 'settings.mcp.approval.dockerVolumeRemoval'],
    },
    {
      name: 'Docker 网络连接',
      operation: {
        domain: 'docker', resource_kind: 'networks', action: 'connect', resource_id: 'network-id',
        target_resource_id: 'container-id', target_resource_name: 'web',
        remote_paths: [], local_paths: [], rename_mappings: [],
      },
      headline: /dockerResource\.networks.*remoteOpsAction\.connect/,
      details: ['network-id', 'web · container-id'],
    },
    {
      name: 'Docker 非内部网络创建',
      operation: {
        domain: 'docker', resource_kind: 'networks', action: 'create', resource_name: 'app', internal: false,
        remote_paths: [], local_paths: [], rename_mappings: [],
      },
      headline: /dockerResource\.networks.*remoteOpsAction\.create/,
      details: ['app', 'settings.mcp.approval.disabled'],
    },
  ])('展示$name审批摘要', ({ operation, headline, details }) => {
    testState.approvals = [{
      ...approvalFixture('2026-08-13T00:00:30Z'),
      kind: 'remoteops',
      command: '',
      operation,
    }]

    render(<McpApprovalCoordinator />)

    expect(screen.getByText(headline)).toBeInTheDocument()
    for (const detail of details) {
      expect(screen.getByText(detail)).toBeInTheDocument()
    }
  })
})

function approvalFixture(expiresAt: string): McpApproval {
  return {
    id: 'approval-1',
    revision: 3,
    client_id: 'client-1',
    client_name: 'Codex',
    client_request_id: 'request-1',
    kind: 'command',
    command: 'uname -s',
    session_ids: ['session-1'],
    targets: [],
    state: 'pending',
    created_at: '2026-08-13T00:00:00Z',
    updated_at: '2026-08-13T00:00:00Z',
    expires_at: expiresAt,
  }
}

function builtinAgentClient(): McpClient {
  return {
    id: 'client-1',
    name: 'Termous Agent',
    source: 'builtin_agent',
    read_only: true,
    enabled: true,
    approval_bypass: false,
    scopes: ['hosts:read'],
    host_access_mode: 'all_saved',
    token_prefix: '',
    revision: 1,
    created_at: '2026-08-13T00:00:00Z',
    updated_at: '2026-08-13T00:00:00Z',
  }
}

function externalClient(): McpClient {
  return {
    id: 'client-1',
    name: 'Codex',
    source: 'external',
    read_only: false,
    enabled: true,
    approval_bypass: false,
    scopes: ['hosts:read'],
    host_access_mode: 'all_saved',
    token_prefix: 'tmcp_abcd',
    revision: 1,
    created_at: '2026-08-13T00:00:00Z',
    updated_at: '2026-08-13T00:00:00Z',
  }
}
