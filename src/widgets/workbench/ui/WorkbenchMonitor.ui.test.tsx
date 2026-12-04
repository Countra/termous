import { act, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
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

  emitSample(sample: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'sample', sample }) }))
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
  const api = { sessionMonitorUrl: (id) => `ws://core.test/${id}/monitor` } satisfies Pick<ObservabilityGateway, 'sessionMonitorUrl'>
  const sessions: ObservabilitySessionContext[] = [
    { id: 'ssh-a', kind: 'ssh', status: 'connected' },
    { id: 'ssh-b', kind: 'ssh', status: 'connected' },
    { id: 'ssh-connecting', kind: 'ssh', status: 'connecting' },
    { id: 'local', kind: 'local', status: 'connected' },
  ]
  function details(activeKey: DetailsTabKey, sessionId: string, collapsed = false, currentSessions = sessions) {
    return (
      <WorkbenchDetailsPanel
        activeKey={activeKey}
        collapsed={collapsed}
        resizing={false}
        onActiveKeyChange={() => undefined}
        onCollapsedChange={() => undefined}
        onResizePointerDown={() => undefined}
        panels={{
          overview: null, files: null, notes: null, system: null, processes: null, services: null, crontab: null,
          docker: null, firewall: null, forwards: null, aliases: null, snippets: null,
          monitor: (
            <SystemMonitorPanel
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
    for (const [socket, memoryPercent] of [[first, 25], [second, 60]] as const) {
      socket.open()
      socket.emitSample(monitorSample(memoryPercent, 2048))
    }
  })
  view.rerender(details('monitor', 'ssh-a'))
  expect(within(screen.getByRole('region', { name: '内存使用' })).getByText('25')).toBeVisible()
  expect(within(screen.getByRole('region', { name: '磁盘 I/O' })).getByText('sdb')).toBeVisible()
  act(() => first.emitSample(monitorSample(25, 0, 5)))
  expect(within(screen.getByRole('region', { name: '磁盘 I/O' })).getByText('sdb')).toBeVisible()
  view.rerender(details('monitor', 'ssh-b', true))
  expect(screen.queryByRole('heading', { name: '性能监控' })).toBeNull()
  view.rerender(details('monitor', 'ssh-b'))
  expect(within(screen.getByRole('region', { name: '内存使用' })).getByText('60')).toBeVisible()
  expect(MonitorTestSocket.sockets).toHaveLength(2)
  expect(first.close).not.toHaveBeenCalled()
  expect(second.close).not.toHaveBeenCalled()
  view.rerender(details('monitor', 'ssh-b', false, sessions.slice(1)))
  expect(first.close).toHaveBeenCalledOnce()
  expect(second.close).not.toHaveBeenCalled()
})
