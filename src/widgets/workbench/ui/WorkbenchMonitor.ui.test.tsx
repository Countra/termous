import { act, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { subscribeMonitorSocket } from '#entities/observability'
import { SystemMonitorPanel, type ObservabilityGateway, type ObservabilitySessionContext } from '#features/observability'
import { i18n } from '#shared/i18n'
import type { DetailsTabKey } from '../model/workbenchDetails'
import { WorkbenchDetailsPanel } from './WorkbenchDetailsPanel'

class MonitorTestSocket extends EventTarget {
  static readonly OPEN = 1
  static sockets: MonitorTestSocket[] = []
  url: string
  readyState = 0
  send = vi.fn()
  close = vi.fn()

  constructor(url: string) {
    super()
    this.url = url
    MonitorTestSocket.sockets.push(this)
  }

  open() {
    this.readyState = MonitorTestSocket.OPEN
    this.dispatchEvent(new Event('open'))
  }

  emitSample(sample: object, control?: { paused: boolean; interval_seconds: number }) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'sample', sample, control }) }))
  }
}

function monitorSample(memoryPercent: number, writeRate: number, second = 0) {
  const disk = (name: string, rate: number) => ({
    name, read_bytes_per_sec: 0, write_bytes_per_sec: rate, read_iops: 0, write_iops: 0,
    read_latency_ms: 0, write_latency_ms: 0, busy_percent: 0, in_flight: 0,
  })
  return {
    status: 'ready',
    collected_at: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
    interval_seconds: 5,
    cpu: { usage_percent: 0, cores: [] },
    memory: { used_percent: memoryPercent, total_bytes: 1024, used_bytes: 256, available_bytes: 768, swap_total_bytes: 0 },
    disk_io: { status: 'ready', devices: [disk('sda', 1024), disk('sdb', writeRate)] },
  }
}

afterEach(() => {
  MonitorTestSocket.sockets = []
  vi.unstubAllGlobals()
})

it('首次进入监控页前已采样，切换会话和折叠面板不重启采样', async () => {
  await i18n.changeLanguage('zh-CN')
  vi.stubGlobal('WebSocket', MonitorTestSocket)
  const api = {
    subscribeMonitor: (id, listener) => subscribeMonitorSocket(`ws://core.test/${id}/monitor`, listener),
  } satisfies Pick<ObservabilityGateway, 'subscribeMonitor'>
  const monitor = { minimum_interval_seconds: 2, cpu_cores: true, load_average: true, swap: true, disk_io: true }
  const runtime = { status: 'ready' as const, platform: 'linux', linux_tools: true, directory_follow: true, isolated_command: false }
  const sessions: ObservabilitySessionContext[] = [
    {
      id: 'ssh-a', kind: 'ssh', status: 'connected',
      ssh_runtime: {
        ...runtime, observability: { monitor },
        tools: { inventory: true, aliases: true, crontab: true, services: true, docker: true, firewall: true, command_mode: 'interactive' },
      },
    },
    {
      id: 'ssh-b', kind: 'ssh', status: 'connected',
      ssh_runtime: { ...runtime, observability: { monitor: { ...monitor, shared_control: true } } },
    },
    { id: 'ssh-connecting', kind: 'ssh', status: 'connecting' },
    { id: 'local', kind: 'local', status: 'connected' },
    { id: 'unknown', kind: 'ssh', status: 'connected',
      ssh_runtime: { status: 'unknown', linux_tools: false, directory_follow: false, isolated_command: false } },
  ]
  function details(activeKey: DetailsTabKey, sessionId: string, collapsed = false, currentSessions = sessions) {
    return (
      <WorkbenchDetailsPanel
        activeKey={activeKey}
        runtime={currentSessions.find((session) => session.id === sessionId)?.ssh_runtime}
        collapsed={collapsed}
        resizing={false}
        onActiveKeyChange={() => undefined}
        onCollapsedChange={() => undefined}
        onResizePointerDown={() => undefined}
        panels={{
          overview: null, files: null, notes: null, system: null, processes: null, services: null, crontab: null,
          docker: null, firewall: null, forwards: null, aliases: null, snippets: null,
          monitor: (slot) => (
            <SystemMonitorPanel
              slot={slot}
              api={api as ObservabilityGateway}
              sessions={currentSessions}
              activeSessionId={sessionId}
              visible={activeKey === 'monitor' && !collapsed}
              theme="dark"
              inventoryRequesting={false}
              inventoryRequestError=""
              onRetryInventory={() => undefined}
            />
          ),
        }}
      />
    )
  }
  const view = render(details('overview', 'ssh-a'))
  const [first, second] = MonitorTestSocket.sockets
  expect(MonitorTestSocket.sockets.map((socket) => socket.url)).toEqual([
    'ws://core.test/ssh-a/monitor',
    'ws://core.test/ssh-b/monitor',
  ])
  expect(screen.queryByRole('heading', { name: '性能监控' })).toBeNull()
  act(() => {
    first.open()
    first.emitSample(monitorSample(25, 2048))
    second.open()
    second.emitSample(monitorSample(60, 2048), { paused: false, interval_seconds: 10 })
  })
  // 旧监控合同即使带工具清单也沿用旧配置，新合同即便没有工具清单也不能回写。
  expect(first.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'configure', interval_seconds: 5 }))
  expect(second.send).not.toHaveBeenCalled()
  view.rerender(details('monitor', 'ssh-a'))
  expect(within(screen.getByRole('region', { name: '内存使用' })).getByText('25')).toBeVisible()
  expect(within(screen.getByRole('region', { name: '磁盘 I/O' })).getByText('sdb')).toBeVisible()
  act(() => first.emitSample(monitorSample(25, 0, 5)))
  expect(within(screen.getByRole('region', { name: '磁盘 I/O' })).getByText('sdb')).toBeVisible()
  view.rerender(details('monitor', 'ssh-b', true))
  view.rerender(details('overview', 'unknown'))
  expect(screen.queryByRole('tab', { name: '性能监控' })).toBeNull()
  expect(screen.queryByRole('heading', { name: '性能监控' })).toBeNull()
  view.rerender(details('monitor', 'ssh-b'))
  expect(within(screen.getByRole('region', { name: '内存使用' })).getByText('60')).toBeVisible()
  expect(screen.getByRole('button', { name: '暂停采样' })).toBeEnabled()
  expect(screen.getByText('10 秒')).toBeVisible()
  expect(MonitorTestSocket.sockets).toHaveLength(2)
  expect(first.close).not.toHaveBeenCalled()
  expect(second.close).not.toHaveBeenCalled()
  view.rerender(details('monitor', 'ssh-b', false, sessions.slice(1)))
  expect(first.close).toHaveBeenCalledOnce()
  expect(second.close).not.toHaveBeenCalled()
  view.rerender(details('monitor', 'ssh-b', false, [{ ...sessions[1], started_at: '2026-01-02T00:00:00Z' }]))
  expect(second.close).toHaveBeenCalledOnce()
  expect(MonitorTestSocket.sockets).toHaveLength(3)
  expect(screen.queryByRole('region', { name: '内存使用' })).toBeNull()
})
