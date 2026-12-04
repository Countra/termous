import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { LinuxMonitorNetwork } from '#entities/observability'
import { i18n } from '#shared/i18n'
import { MonitorNetwork } from './MonitorThroughput'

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
