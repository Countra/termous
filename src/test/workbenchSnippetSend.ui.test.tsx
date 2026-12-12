import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodeSnippet } from '#entities/snippet'
import type { Session } from '#entities/session'
import type { WorkbenchPageProps } from '#widgets/workbench'
import type { DockerPanelProps } from '#features/docker'

const workbenchMocks = vi.hoisted(() => ({
  modalConfirm: vi.fn(),
  notification: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
  sendTextToSession: vi.fn(),
  terminalSplitMounts: 0,
  terminalSplitUnmounts: 0,
  detailsTab: 'snippets',
  dockerProps: null as DockerPanelProps | null,
}))

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('antd', () => {
  const Button = ({
    children,
    disabled,
    icon,
    onClick,
    'aria-label': ariaLabel,
  }: {
    children?: ReactNode
    disabled?: boolean
    icon?: ReactNode
    onClick?: () => void
    'aria-label'?: string
  }) => (
    <button type="button" disabled={disabled} aria-label={ariaLabel} onClick={onClick}>
      {icon}
      {children}
    </button>
  )

  return {
    App: {
      useApp: () => ({
        modal: { confirm: workbenchMocks.modalConfirm },
        notification: workbenchMocks.notification,
      }),
    },
    Button,
    Dropdown: ({ children }: { children?: ReactNode }) => <>{children}</>,
    Input: () => null,
    Modal: () => null,
    Popover: ({ children }: { children?: ReactNode }) => <>{children}</>,
    Skeleton: () => null,
    Tooltip: ({ children }: { children?: ReactNode }) => <>{children}</>,
  }
})

vi.mock('#entities/host', () => ({ HostAvatar: () => null }))
vi.mock('#features/hosts', () => import('../features/hosts/model/hostDirectory'))
vi.mock('#shared/hooks', () => ({
  useElementWidth: () => 960,
  usePersistentBooleanState: () => [false, vi.fn()],
  usePersistentJsonState: (key: string, fallback: unknown) => [
    key.includes('detailsActiveTab') ? workbenchMocks.detailsTab : fallback,
    vi.fn(),
  ],
  useRafResizablePanelWidth: () => ({ width: 300, resizing: false, beginResize: vi.fn() }),
}))
vi.mock('#shared/path', () => ({ normalizeRemotePosixPath: (path: string) => path }))
vi.mock('#shared/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('#shared/ui')>(),
  termousNotificationClassName: 'termous-notification',
  ConnectionActionButton: ({
    children,
    disabled,
    onClick,
  }: {
    children?: ReactNode
    disabled?: boolean
    onClick?: () => void
  }) => <button type="button" disabled={disabled} onClick={onClick}>{children}</button>,
  FeatureSidePanel: ({
    tabs,
  }: {
    tabs: Array<{ key: string; children: ReactNode }>
  }) => <>{tabs.find((tab) => tab.key === workbenchMocks.detailsTab)?.children}</>,
  SessionTabButton: () => null,
  SessionTabStrip: () => null,
  StatusBadge: () => null,
  WorkspaceEmptyState: () => null,
}))
vi.mock('#features/terminal', () => ({
  ConnectionProgress: () => null,
  TerminalSearchPanel: () => null,
  TerminalSplitWorkspace: ({ workspaceActive, onResize }: {
    workspaceActive: boolean
    onResize: (cols: number, rows: number) => void
  }) => {
    useEffect(() => {
      workbenchMocks.terminalSplitMounts += 1
      return () => {
        workbenchMocks.terminalSplitUnmounts += 1
      }
    }, [])
    return (
      <div
        data-testid="terminal-split-workspace"
        data-workspace-active={String(workspaceActive)}
      >
        <button type="button" onClick={() => onResize(143, 48)}>resize-terminal</button>
      </div>
    )
  },
  createEmptyTerminalSearchResult: () => ({
    found: false,
    resultIndex: -1,
    resultCount: 0,
  }),
  useTerminalRuntime: () => ({
    clearActiveSearch: vi.fn(),
    focusSession: vi.fn(),
    searchActive: vi.fn(() => ({ current: 0, total: 0 })),
    sendTextToSession: workbenchMocks.sendTextToSession,
  }),
}))
vi.mock('#features/command-dispatch', () => ({
  CommandDispatchDock: () => null,
  isCommandDispatchTaskTerminal: () => true,
  useCommandDispatchRuntime: () => ({ tasks: [] }),
}))
vi.mock('#features/snippets', () => ({
  SnippetFilterBar: () => null,
  SnippetList: ({
    snippets,
    renderActions,
  }: {
    snippets: CodeSnippet[]
    renderActions?: (snippet: CodeSnippet) => ReactNode
  }) => (
    <>
      {snippets.map((snippet) => (
        <div key={snippet.id}>
          {renderActions?.(snippet)}
        </div>
      ))}
    </>
  ),
  buildSnippetTags: () => [],
  filterSnippets: (snippets: CodeSnippet[]) => snippets,
}))
vi.mock('#features/forwards', () => ({ ForwardSessionPanel: () => null }))
vi.mock('#features/observability', () => ({
  ProcessPanel: () => null,
  SystemInfoPanel: () => null,
  SystemMonitorPanel: () => null,
}))
vi.mock('#features/alias', () => ({ AliasPanel: () => null }))
vi.mock('#features/firewall', () => ({ FirewallPanel: () => null }))
vi.mock('../features/session-tabs/ui/SessionTabColorPanel', () => ({ SessionTabColorPanel: () => null }))
vi.mock('#features/docker', () => ({ DockerPanel: (props: DockerPanelProps) => {
  workbenchMocks.dockerProps = props
  return null
} }))
vi.mock('#features/service', () => ({ ServicePanel: () => null }))
vi.mock('#features/crontab', () => ({ CrontabPanel: () => null }))
vi.mock('#features/workbench-files', () => ({ WorkbenchFilesPanel: () => null }))
vi.mock('../widgets/workbench/ui/WorkbenchSessionTabs', () => ({
  WorkbenchSessionTabs: ({
    sessions,
    onMenuAction,
  }: {
    sessions: Session[]
    onMenuAction: (action: 'duplicate' | 'restart', session: Session) => void
  }) => (
    <>
      <button type="button" onClick={() => sessions[0] && onMenuAction('duplicate', sessions[0])}>
        duplicate-session
      </button>
      <button type="button" onClick={() => sessions[0] && onMenuAction('restart', sessions[0])}>
        restart-session
      </button>
    </>
  ),
}))

import { WorkbenchPage } from '#widgets/workbench'

const activeSession = {
  id: 'session-a',
  kind: 'ssh',
  status: 'connected',
  host_id: 'host-a',
  ssh_profile_id: 'ssh-profile-a',
  pty_cols: 120,
  pty_rows: 32,
} as Session

function snippet(command: string): CodeSnippet {
  return {
    id: 'snippet-a',
    group_id: '',
    name: 'Dangerous command',
    description: '',
    command,
    tags: [],
    shell: 'bash',
    favorite: false,
    use_count: 0,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
}

type WorkbenchViewProps = Pick<
  WorkbenchPageProps,
  'hostView' | 'sessionView' | 'filesView' | 'forwards' | 'snippetView'
>

function workbenchViews(snippets: CodeSnippet[]): WorkbenchViewProps {
  return {
    hostView: {
      hosts: [],
      hostAssets: [],
      groups: [],
      proxies: [],
      credentials: [],
      hostReachability: {},
      sshAccessProfiles: [],
    },
    sessionView: {
      sessions: [activeSession],
      terminalSettings: {
        theme_mode: 'follow_app',
      } as WorkbenchPageProps['sessionView']['terminalSettings'],
    },
    filesView: {
      fileBookmarkGroups: [],
      fileBookmarks: [],
      fileSessions: [],
      fileAccessProfiles: [],
    },
    forwards: [],
    snippetView: {
      snippetGroups: [],
      snippets,
    },
  }
}

function renderWorkbench(
  snippets: CodeSnippet[],
  overrides: Partial<ComponentProps<typeof WorkbenchPage>> = {},
) {
  const props: ComponentProps<typeof WorkbenchPage> = {
    fileGateway: {} as never,
    observabilityGateway: {} as never,
    serviceGateway: {} as never,
    crontabGateway: {} as never,
    dockerGateway: {} as never,
    firewallGateway: {} as never,
    aliasGateway: {} as never,
    getHostIconUrl: vi.fn(() => ''),
    ...workbenchViews(snippets),
    fileSessionClosures: {},
    theme: 'dark',
    active: true,
    selectedHostId: '',
    activeSession,
    actionBusy: false,
    onOpenConnectionLauncher: vi.fn(),
    onQuickConnectSSHProfile: vi.fn(async () => undefined),
    onConnectSSHProfile: vi.fn(async () => undefined),
    onSelectSession: vi.fn(),
    onDisconnect: vi.fn(async () => true),
    onRefreshInventory: vi.fn(async () => activeSession),
    onOpenFiles: vi.fn(async () => undefined),
    onManageBookmarks: vi.fn(async () => undefined),
    onConnectFileSession: vi.fn(async () => ({} as never)),
    onReconnectFileSession: vi.fn(async () => ({} as never)),
    onUpdateFileSession: vi.fn(),
    onCreateFileBookmark: vi.fn(async () => ({} as never)),
    onUpdateFileBookmark: vi.fn(async () => ({} as never)),
    onSnippetUsed: vi.fn(async () => undefined),
    onToggleSnippetFavorite: vi.fn(async () => undefined),
    onStartForward: vi.fn(async () => ({} as never)),
    onRestartForward: vi.fn(async () => undefined),
    onStopForward: vi.fn(async () => undefined),
    ...overrides,
  }
  return { props, ...render(<WorkbenchPage {...props} />) }
}

function latestConfirmation() {
  const calls = workbenchMocks.modalConfirm.mock.calls
  const [config] = calls[calls.length - 1] ?? []
  return config as { onOk?: () => void; onCancel?: () => void }
}

describe('工作台命令片段发送门禁', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    workbenchMocks.terminalSplitMounts = 0
    workbenchMocks.terminalSplitUnmounts = 0
    workbenchMocks.sendTextToSession.mockReturnValue('sent')
    workbenchMocks.detailsTab = 'snippets'
  })

  it('按会话的 SSH 配置显示 IPv6 端点，迟到的 PTY 快照不覆盖本地尺寸', async () => {
    const { hostView } = workbenchViews([])
    const profile = {
      id: 'ssh-profile-a', host_id: 'host-a', name: 'Profile A',
      username: 'ops', address: '2001:db8::8', port: 2202,
    } as WorkbenchViewProps['hostView']['sshAccessProfiles'][number]
    hostView.sshAccessProfiles = [profile]
    const { props, rerender } = renderWorkbench([], { hostView })
    expect(screen.getByText('ops@[2001:db8::8]:2202')).toBeVisible()
    await userEvent.setup().click(screen.getByRole('button', { name: 'resize-terminal' }))
    rerender(<WorkbenchPage {...props} activeSession={{ ...activeSession, pty_cols: 90 }} />)
    expect(screen.getByText('143 × 48')).toBeVisible()
    const next = { ...activeSession, id: 'session-b', host_id: 'host-b', pty_cols: 90 }
    rerender(<WorkbenchPage {...props} activeSession={next} sessionView={{ ...props.sessionView, sessions: [next] }} />)
    expect(screen.queryByText('ops@[2001:db8::8]:2202')).toBeNull()
    expect(screen.getByText('workbench.connectionOverview.profileUnavailable')).toBeVisible()
    expect(screen.getByText('90 × 32')).toBeVisible()
  })

  it('复制和重连严格复用会话的 SSH Profile', async () => {
    const user = userEvent.setup()
    const onQuickConnectSSHProfile = vi.fn(async () => undefined)
    const onConnectSSHProfile = vi.fn(async () => undefined)
    const onDisconnect = vi.fn(async () => true)
    renderWorkbench([], { onQuickConnectSSHProfile, onConnectSSHProfile, onDisconnect })

    await user.click(screen.getByRole('button', { name: 'duplicate-session' }))
    await waitFor(() => expect(onConnectSSHProfile).toHaveBeenCalledWith('ssh-profile-a'))
    expect(onQuickConnectSSHProfile).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'restart-session' }))
    await waitFor(() => expect(onDisconnect).toHaveBeenCalledWith('session-a'))
    await waitFor(() => expect(onConnectSSHProfile).toHaveBeenCalledTimes(2))
    expect(onConnectSSHProfile).toHaveBeenLastCalledWith('ssh-profile-a')
    expect(onQuickConnectSSHProfile).not.toHaveBeenCalled()
  })

  it('插入高风险命令不会请求确认，并且不会执行命令', async () => {
    const user = userEvent.setup()
    const view = renderWorkbench([snippet('rm -rf /tmp/cache')])

    await user.click(screen.getByRole('button', { name: 'snippets.action.insert' }))

    await waitFor(() => {
      expect(workbenchMocks.sendTextToSession).toHaveBeenCalledWith(
        activeSession.id,
        'rm -rf /tmp/cache',
        { execute: false },
      )
    })
    expect(workbenchMocks.modalConfirm).not.toHaveBeenCalled()
    expect(view.props.onSnippetUsed).toHaveBeenCalledWith('snippet-a')
    expect(workbenchMocks.notification.success).toHaveBeenCalledWith(expect.objectContaining({
      title: 'snippets.inserted',
    }))
  })

  it('高风险直接执行在取消后不发送，确认后才发送并记录使用次数', async () => {
    const user = userEvent.setup()
    const view = renderWorkbench([snippet('rm -rf /tmp/cache')])

    await user.click(screen.getByRole('button', { name: 'snippets.action.send' }))
    await waitFor(() => expect(workbenchMocks.modalConfirm).toHaveBeenCalledTimes(1))
    await act(async () => {
      latestConfirmation().onCancel?.()
    })

    expect(workbenchMocks.sendTextToSession).not.toHaveBeenCalled()
    expect(view.props.onSnippetUsed).not.toHaveBeenCalled()
    expect(workbenchMocks.notification.success).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'snippets.action.send' }))
    await waitFor(() => expect(workbenchMocks.modalConfirm).toHaveBeenCalledTimes(2))
    await act(async () => {
      latestConfirmation().onOk?.()
    })

    await waitFor(() => {
      expect(workbenchMocks.sendTextToSession).toHaveBeenCalledWith(
        activeSession.id,
        'rm -rf /tmp/cache',
        { execute: true },
      )
      expect(view.props.onSnippetUsed).toHaveBeenCalledWith('snippet-a')
    })
    expect(workbenchMocks.notification.success).toHaveBeenCalledWith(expect.objectContaining({
      title: 'snippets.sent',
    }))
  })

  it('发送失败时不记录使用次数，也不显示发送成功', async () => {
    const user = userEvent.setup()
    workbenchMocks.sendTextToSession.mockReturnValue('not-connected')
    const view = renderWorkbench([snippet('echo test')])

    await user.click(screen.getByRole('button', { name: 'snippets.action.insert' }))

    await waitFor(() => {
      expect(workbenchMocks.notification.error).toHaveBeenCalledWith(expect.objectContaining({
        title: 'snippets.sendFailed',
      }))
    })
    expect(view.props.onSnippetUsed).not.toHaveBeenCalled()
    expect(workbenchMocks.notification.success).not.toHaveBeenCalled()
  })
})

describe('工作台终端常驻合同', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    workbenchMocks.terminalSplitMounts = 0
    workbenchMocks.terminalSplitUnmounts = 0
    workbenchMocks.detailsTab = 'snippets'
  })

  it('隐藏的工作台不触发系统信息请求，重新显示时才加载', async () => {
    workbenchMocks.detailsTab = 'monitor'
    vi.useFakeTimers()
    try {
      const view = renderWorkbench([], { active: false })
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(view.props.onRefreshInventory).not.toHaveBeenCalled()
      view.rerender(<WorkbenchPage {...view.props} active />)
      await act(async () => { await vi.advanceTimersByTimeAsync(1) })
      expect(view.props.onRefreshInventory).toHaveBeenCalledExactlyOnceWith(activeSession.id, false, expect.any(AbortSignal))
      view.unmount()
    } finally {
      vi.useRealTimers()
    }
  })

  it('切换工作台激活状态时只更新 workspaceActive，不卸载终端工作区', () => {
    const view = renderWorkbench([])
    const workspace = screen.getByTestId('terminal-split-workspace')

    expect(workspace).toHaveAttribute('data-workspace-active', 'true')
    expect(workbenchMocks.terminalSplitMounts).toBe(1)
    expect(workbenchMocks.terminalSplitUnmounts).toBe(0)

    view.rerender(<WorkbenchPage {...view.props} active={false} />)
    expect(screen.getByTestId('terminal-split-workspace')).toBe(workspace)
    expect(workspace).toHaveAttribute('data-workspace-active', 'false')
    expect(workbenchMocks.terminalSplitMounts).toBe(1)
    expect(workbenchMocks.terminalSplitUnmounts).toBe(0)

    view.rerender(<WorkbenchPage {...view.props} active />)
    expect(screen.getByTestId('terminal-split-workspace')).toBe(workspace)
    expect(workspace).toHaveAttribute('data-workspace-active', 'true')
    expect(workbenchMocks.terminalSplitMounts).toBe(1)
    expect(workbenchMocks.terminalSplitUnmounts).toBe(0)

    view.unmount()
    expect(workbenchMocks.terminalSplitUnmounts).toBe(1)
  })
})

describe('工作台容器 Shell 发送', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    workbenchMocks.detailsTab = 'docker'
    workbenchMocks.dockerProps = null
    workbenchMocks.sendTextToSession.mockReturnValue('sent')
  })

  it('复用终端发送与自动执行，不进入后台任务或误报 Shell 已启动', () => {
    renderWorkbench([])
    act(() => workbenchMocks.dockerProps!.onOpenShell(activeSession.id, 'docker exec -it fixture sh'))
    expect(workbenchMocks.sendTextToSession).toHaveBeenCalledExactlyOnceWith(activeSession.id, 'docker exec -it fixture sh', { execute: true })
    expect(workbenchMocks.modalConfirm).not.toHaveBeenCalled()
    expect(workbenchMocks.notification.success).not.toHaveBeenCalled()
  })

  it.each(['missing_session', 'not_ready', 'failed'])('发送结果为 %s 时展示错误且不重发', (result) => {
    workbenchMocks.sendTextToSession.mockReturnValue(result)
    renderWorkbench([])
    act(() => workbenchMocks.dockerProps!.onOpenShell(activeSession.id, 'docker exec -it fixture sh'))
    expect(workbenchMocks.notification.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'workbench.docker.shellSendFailed' }))
    expect(workbenchMocks.sendTextToSession).toHaveBeenCalledOnce()
  })

  it('拒绝其他会话、已断开会话及隐藏工作台的发送请求', () => {
    const view = renderWorkbench([])
    act(() => workbenchMocks.dockerProps!.onOpenShell('session-b', 'ignored'))
    view.rerender(<WorkbenchPage {...view.props} active={false} />)
    act(() => workbenchMocks.dockerProps!.onOpenShell(activeSession.id, 'ignored'))
    view.rerender(<WorkbenchPage {...view.props} activeSession={{ ...activeSession, status: 'disconnected' }} />)
    act(() => workbenchMocks.dockerProps!.onOpenShell(activeSession.id, 'ignored'))
    expect(workbenchMocks.sendTextToSession).not.toHaveBeenCalled()
  })
})
