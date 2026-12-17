import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Session } from '#entities/session'
import { SystemInfoPanel as WorkbenchSystemInfoPanel } from '#features/observability'

const windows = {
  hostname: 'example', os_name: 'Windows', os_version: '10', build: '1', logical_processors: 8,
  architecture: 'x64', memory_total_bytes: 2 ** 30, collected_at: '2026-07-22T00:01:00Z',
}

const session: Session = {
  id: 'ssh-1', kind: 'ssh', origin: 'app', status: 'connected', inventory_status: 'ready',
  started_at: '2026-07-22T00:00:00Z', pty_cols: 100, pty_rows: 24,
  system_info: windows, windows_system_info: windows,
}

const t = (key: string) => key

it('Windows 在同一网络树中显示地址与网卡详情，基础清单可手动刷新', () => {
  const onRetry = vi.fn()
  const props = {
    t, requesting: false, requestError: '', onRetry,
    session: {
      ...session,
      windows_system_info: {
        ...windows,
        cpu_model: 'Example CPU',
        network: {
          status: 'partial' as const,
          interfaces: [{
            index: 5, name: '虚拟网卡', oper_state: 'up', mac_address: '02:00:00:00:00:05', mtu: 1500,
            addresses: [
              { family: 'ipv4' as const, address: '192.0.2.5', prefix_length: 24 },
              { family: 'ipv6' as const, address: '2001:db8::5', prefix_length: 64 },
            ],
          }],
        },
      },
    },
  }
  const view = render(<WorkbenchSystemInfoPanel {...props} />)
  fireEvent.click(screen.getByText('Example CPU'))
  expect(screen.getByText('8')).toBeVisible()
  fireEvent.click(screen.getByText('workbench.systemInfo.networkSummaryPartial'))
  fireEvent.click(screen.getByText('虚拟网卡'))
  for (const value of ['192.0.2.5/24', '2001:db8::5/64', '02:00:00:00:00:05', '1500', 'workbench.systemInfo.networkUp']) {
    expect(screen.getByText(value)).toBeVisible()
  }
  expect(onRetry).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'workbench.systemInfo.refresh' }))
  expect(onRetry).toHaveBeenCalledTimes(1)
  view.rerender(<WorkbenchSystemInfoPanel {...props} requesting />)
  expect(screen.getByRole('button', { name: 'workbench.systemInfo.refresh' })).toBeDisabled()
})

it('旧 Windows 快照缺省网络和型号时仍展示逻辑处理器，刷新请求失败可重试', () => {
  render(<WorkbenchSystemInfoPanel session={session} t={t} requesting={false} requestError="刷新失败" onRetry={vi.fn()} />)
  expect(screen.queryByText('workbench.systemInfo.network')).not.toBeInTheDocument()
  expect(screen.getByText('workbench.systemInfo.logicalProcessors')).toBeVisible()
  expect(screen.getByRole('alert')).toHaveTextContent('刷新失败')
  expect(screen.getByRole('button', { name: 'workbench.systemInfo.refresh' })).toBeEnabled()
})

it('网络分项失败不会误报无地址，也不会隐藏系统信息', () => {
  const snapshot: Session = {
    ...session,
    windows_system_info: {
      ...windows, network: { status: 'partial', interfaces: [{ index: 2, name: 'LAN', addresses: [] }] },
    },
  }
  render(<WorkbenchSystemInfoPanel session={snapshot} t={t} requesting={false} requestError="" onRetry={vi.fn()} />)
  fireEvent.click(screen.getByText('workbench.systemInfo.network'))
  expect(screen.getByText('LAN')).toBeVisible()
  expect(screen.queryByText('workbench.systemInfo.noAssignedAddress')).not.toBeInTheDocument()
  expect(screen.getByText('example')).toBeVisible()
})

it('刷新后网卡顺序改变时保留已展开的接口并显示新地址', () => {
  const nic = { index: 8, name: 'vEthernet (Default Switch)', addresses: [{ family: 'ipv4' as const, address: '192.0.2.8', prefix_length: 24 }] }
  const props = { t, requesting: false, requestError: '', onRetry: vi.fn() }
  const snapshot = (interfaces: typeof nic[]): Session => ({
    ...session, windows_system_info: { ...windows, network: { status: 'ready', interfaces } },
  })
  const view = render(<WorkbenchSystemInfoPanel {...props} session={snapshot([nic])} />)
  fireEvent.click(screen.getByText('workbench.systemInfo.network'))
  fireEvent.click(screen.getByText(nic.name))
  expect(screen.getByText('192.0.2.8/24')).toBeVisible()
  view.rerender(<WorkbenchSystemInfoPanel {...props} session={snapshot([
    { index: 4, name: 'LAN', addresses: [] },
    { ...nic, addresses: [{ ...nic.addresses[0], address: '192.0.2.9' }] },
  ])} />)
  expect(screen.getByText('192.0.2.9/24')).toBeVisible()
  expect(screen.queryByText('192.0.2.8/24')).toBeNull()
})

it('Linux 低频处理器按 MHz 展示时保留整数末尾的零', () => {
  const snapshot: Session = {
    ...session, system_info: undefined, windows_system_info: undefined,
    linux_system_info: { cpu_model: 'Sample CPU', cpu_frequency_mhz: 800 },
  }
  render(<WorkbenchSystemInfoPanel session={snapshot} t={t} requesting={false} requestError="" onRetry={vi.fn()} />)
  fireEvent.click(screen.getByText('Sample CPU'))
  expect(screen.getByText('800 MHz')).toBeVisible()
})
