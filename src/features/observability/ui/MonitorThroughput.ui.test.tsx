import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { LinuxMonitorNetwork } from '#entities/observability'
import { i18n } from '#shared/i18n'
import { MonitorDiskIO, MonitorNetwork } from './MonitorThroughput'

function network(name: string, loopback = false): LinuxMonitorNetwork {
  return {
    name,
    is_loopback: loopback,
    rx_bytes: 4096,
    tx_bytes: 2048,
    rx_bytes_per_sec: 1024,
    tx_bytes_per_sec: 512,
  }
}

const interfaces = [network('lo', true), network('docker0'), network('eth0'), network('bond0')]

it('只提供吞吐量时保留读写速率并隐藏未采集的磁盘指标', async () => {
  await i18n.changeLanguage('zh-CN')
  const devices = [{
    name: '0 C:', read_bytes_per_sec: 1024, write_bytes_per_sec: 0, read_iops: 0, write_iops: 0,
    read_latency_ms: 0, write_latency_ms: 0, busy_percent: 0, in_flight: 0,
  }]
  const props = { history: [], theme: 'dark' as const, preferredName: undefined, onSelect: vi.fn() }
  const view = render(<MonitorDiskIO {...props} diskIO={{ status: 'ready', devices, throughput_only: true }} />)
  expect(screen.getByText('0 C:')).toBeVisible()
  expect(screen.getByText(/0 B\/s/)).toBeVisible()
  expect(screen.queryByText(i18n.t('workbench.systemMonitor.diskLatency'))).toBeNull()
  const mixed = [...devices, { ...devices[0], name: '1 D:', warming: true }]
  view.rerender(<MonitorDiskIO {...props} preferredName="1 D:" diskIO={{ status: 'ready', devices: mixed, throughput_only: true }} />)
  expect(screen.getByText('1 D:')).toBeVisible()
  expect(screen.getByText(i18n.t('workbench.systemMonitor.baseline'))).toBeVisible()
  expect(screen.queryByText(/0 B\/s/)).toBeNull()
  view.rerender(<MonitorDiskIO {...props} diskIO={{ status: 'ready', devices }} />)
  expect(screen.getByText(i18n.t('workbench.systemMonitor.diskLatency'))).toBeVisible()
})

it('采用默认路由网卡，路由信息缺失时优先常见对外网卡', async () => {
  await i18n.changeLanguage('zh-CN')
  const props = { networks: interfaces, history: [], theme: 'dark' as const, warming: false, totals: new Map(), onSelect: vi.fn() }
  const view = render(<MonitorNetwork {...props} defaultRouteInterface="bond0" preferredName={undefined} />)
  expect(screen.getByText('bond0')).toBeVisible()

  view.rerender(<MonitorNetwork {...props} preferredName={undefined} />)
  expect(screen.getByText('eth0')).toBeVisible()

  view.rerender(<MonitorNetwork {...props} defaultRouteInterface="bond0" preferredName="lo" />)
  expect(screen.getByText('lo')).toBeVisible()
})

it('仅有 lo 时保留手动入口并等待选择', async () => {
  await i18n.changeLanguage('zh-CN')
  const onSelect = vi.fn()
  const user = userEvent.setup()
  render(
    <MonitorNetwork
      networks={[network('lo')]} defaultRouteInterface="lo" preferredName={undefined}
      history={[]} theme="dark" warming={false} totals={new Map()} onSelect={onSelect}
    />,
  )
  expect(screen.getByText('仅检测到回环网卡，选择后可查看流量。')).toBeVisible()
  expect(screen.queryByText('下载')).toBeNull()
  await user.click(screen.getByRole('combobox', { name: '网卡' }))
  await user.click(await screen.findByRole('option', { name: 'lo' }))
  expect(onSelect).toHaveBeenCalledExactlyOnceWith('lo', expect.anything())
})
