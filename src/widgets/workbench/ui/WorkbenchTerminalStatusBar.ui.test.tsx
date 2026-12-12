import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '#entities/session'
import type { CommandDispatchTask } from '#entities/command-dispatch'
import { WorkbenchTerminalStatusBar } from './WorkbenchTerminalStatusBar'

const runtime = vi.hoisted(() => ({ width: 944, tasks: [] as Pick<CommandDispatchTask, 'status' | 'total_targets'>[] }))

vi.mock('#shared/hooks', async (importOriginal) => ({
  ...await importOriginal<typeof import('#shared/hooks')>(),
  useElementWidth: () => runtime.width,
}))
vi.mock('#features/command-dispatch', async (importOriginal) => ({
  ...await importOriginal<typeof import('#features/command-dispatch')>(),
  useCommandDispatchRuntime: () => runtime,
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, options?: { count: number }) => options ? `${key} ${options.count}` : key }),
}))

const session: Session = {
  id: 'first', kind: 'ssh', origin: 'app', status: 'connected',
  started_at: '2026-09-01T12:00:00Z', connected_at: '2026-09-01T12:00:08Z',
  pty_cols: 120, pty_rows: 32,
}
const props = {
  session, status: 'connected', stateLabel: 'ready', position: '2 / 5',
  connection: { hostName: 'Build server', profileName: 'Deploy', endpoint: 'user@host.example:2202' },
  commandDockOpen: false, onToggleCommandDock: vi.fn(),
} as const

afterEach(() => {
  runtime.tasks = []
  runtime.width = 944
  props.onToggleCommandDock.mockClear()
  vi.useRealTimers()
})

describe('终端状态栏', () => {
  it('无会话时不显示上个目标、连接状态及默认终端尺寸，命令台仍可展开', () => {
    render(<WorkbenchTerminalStatusBar {...props} session={null} />)
    expect(screen.getByText('workbench.noSession')).toBeVisible()
    expect(screen.queryByText(props.connection.endpoint)).toBeNull()
    expect(screen.queryByText('ready')).toBeNull()
    expect(screen.queryByText('120 × 32')).toBeNull()
    const toggle = screen.getByRole('button', { name: 'commandDispatch.title' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAttribute('aria-controls', 'command-dispatch-drawer')
    fireEvent.click(toggle)
    expect(props.onToggleCommandDock).toHaveBeenCalledOnce()
  })

  it('键盘打开详情只补充会话信息，切换到本地会话后不残留 SSH 信息', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<WorkbenchTerminalStatusBar {...props} size={{ cols: 143, rows: 48 }} />)
    const toggle = screen.getByRole('button', { name: /workbench.connectionDetails/ })
    toggle.focus()
    await user.keyboard('{Enter}')
    const details = await screen.findByRole('region', { name: 'workbench.connectionDetails' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(toggle).toHaveAttribute('aria-controls', details.id)
    expect(details).toHaveTextContent('Build server')
    expect(details).toHaveTextContent('Deploy')
    expect(details).toHaveTextContent('sessionOrigin.app')
    expect(details).toHaveTextContent(session.id)
    expect(details).not.toHaveTextContent(props.connection.endpoint)
    expect(details).not.toHaveTextContent('ready')
    expect(details).not.toHaveTextContent('143 × 48')
    expect(details).not.toHaveTextContent('2 / 5')
    expect(details).not.toHaveTextContent('workbench.duration')
    expect(details).toHaveTextContent(new Date(session.started_at).toLocaleString())
    await user.keyboard('{Escape}')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    rerender(<WorkbenchTerminalStatusBar {...props} session={{ ...session, kind: 'local', id: 'second' }} />)
    expect(screen.queryByRole('region')).toBeNull()
    expect(screen.queryByText(props.connection.endpoint)).toBeNull()
    expect(screen.getByText('workbench.localTerminal')).toBeVisible()
    expect(screen.getByText('120 × 32')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /workbench.connectionDetails/ }))
    expect(await screen.findByRole('region')).not.toHaveTextContent('Build server')
    expect(screen.queryByText('Deploy')).toBeNull()
  })

  it('调整宽度时指标在状态栏和详情之间移动，同一项只显示一次', async () => {
    const ended = { ...session, status: 'disconnected' as const, ended_at: '2026-09-01T12:01:09Z' }
    const barView = () => <WorkbenchTerminalStatusBar {...props} session={ended} status="disconnected" stateLabel="closed" />
    runtime.width = 240
    const { rerender } = render(barView())
    const bar = screen.getByRole('contentinfo')
    fireEvent.click(within(bar).getByRole('button', { name: /workbench.connectionDetails/ }))
    const details = await screen.findByRole('region')
    expect(bar).toHaveTextContent('closed')
    expect(bar).not.toHaveTextContent(props.connection.endpoint)
    expect(details).toHaveTextContent(props.connection.endpoint)
    expect(details).toHaveTextContent('workbench.endedAt')
    runtime.width = 390
    rerender(barView())
    expect(bar).toHaveTextContent(props.connection.endpoint)
    expect(details).not.toHaveTextContent(props.connection.endpoint)
    expect(details).toHaveTextContent('2 / 5')
    expect(details).toHaveTextContent('workbench.duration')
    expect(details).toHaveTextContent('120 × 32')
    expect(bar).not.toHaveTextContent('120 × 32')
    runtime.width = 580
    rerender(barView())
    expect(details).toHaveTextContent('2 / 5')
    expect(details).not.toHaveTextContent('workbench.duration')
    expect(details).not.toHaveTextContent('120 × 32')
    expect(bar).toHaveTextContent('120 × 32')
    runtime.width = 944
    rerender(barView())
    expect(details).not.toHaveTextContent('2 / 5')
    expect(bar).toHaveTextContent('2 / 5')
  })

  it('按实际连通时间计时，跨天后保留天数，断开时冻结在结束时间', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-02T12:00:07Z'))
    const { rerender } = render(<WorkbenchTerminalStatusBar {...props} />)
    expect(screen.getByText('23:59:59')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.getByText('1d 00:00:00')).toBeInTheDocument()
    rerender(<WorkbenchTerminalStatusBar {...props} status="disconnected" stateLabel="closed"
      session={{ ...session, status: 'disconnected', ended_at: '2026-09-01T12:01:09Z' }} />)
    act(() => vi.advanceTimersByTime(3000))
    expect(screen.getByText('00:01:01')).toBeInTheDocument()
  })

  it('建连失败和配置缺失时不虚构时长或目标', () => {
    render(<WorkbenchTerminalStatusBar {...props} status="failed" stateLabel="failed" connection={undefined}
      session={{ ...session, status: 'failed', connected_at: undefined, ended_at: '2026-09-01T12:00:03Z' }} />)
    expect(screen.getByText('failed')).toBeVisible()
    expect(screen.getByText('workbench.connectionOverview.profileUnavailable')).toBeVisible()
    expect(screen.queryByText(/\d+:\d+:\d+/)).toBeNull()
  })

  it('按进行中的任务计数，单个任务提示其目标数，历史记录不保留活动角标', () => {
    runtime.tasks = [
      { status: 'completed', total_targets: 5 },
      { status: 'running', total_targets: 3 },
      { status: 'queued', total_targets: 2 },
    ]
    const { rerender } = render(<WorkbenchTerminalStatusBar {...props} />)
    const toggle = screen.getByRole('button', { name: 'commandDispatch.title' })
    expect(within(toggle).getByText('2')).toBeVisible()
    expect(toggle).toHaveAttribute('aria-description', 'commandDispatch.activeTasks 2')
    runtime.tasks.pop()
    rerender(<WorkbenchTerminalStatusBar {...props} commandDockOpen />)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(within(toggle).getByText('1')).toBeVisible()
    expect(toggle).toHaveAttribute('aria-description', 'commandDispatch.status.running · commandDispatch.targetCount 3')
    runtime.tasks.pop()
    rerender(<WorkbenchTerminalStatusBar {...props} />)
    expect(toggle).not.toHaveAttribute('aria-description')
    expect(within(toggle).queryByText('1')).toBeNull()
  })
})
