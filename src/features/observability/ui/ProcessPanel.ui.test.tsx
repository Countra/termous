import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { App } from 'antd'
import { beforeEach, expect, it, vi } from 'vitest'
import type { RemoteProcessSummary } from '#entities/observability'
import { i18n } from '#shared/i18n'
import type { ObservabilityGateway, ObservabilitySessionContext } from '../model/contracts'
import { ProcessPanel } from './ProcessPanel'

const session: ObservabilitySessionContext = {
  id: 'ssh-win', kind: 'ssh', status: 'connected',
  ssh_runtime: {
    status: 'ready', platform: 'windows', directory_follow: false, isolated_command: true, linux_tools: false,
    observability: {
      process: {
        default_sort: 'cpu', sort_options: ['cpu', 'memory', 'runtime', 'pid', 'name'],
        usage_percent: true, port_filter: true, context_details: false, terminate: false,
      },
    },
  },
}

const item: RemoteProcessSummary = {
  name: '测试.exe', pid: 42, ppid: 1, state: '', user: '', command_line: '',
  cpu_percent: 12.6, memory_percent: 2.4, rss_bytes: 786 * 1024 ** 2, runtime_seconds: 65, listening_ports: [8080],
}
const collected_at = '2026-01-01T00:00:01Z'

beforeEach(async () => { await i18n.changeLanguage('zh-CN') })

it('首轮及切换排序时不把等待显示成空列表，也不能点击上一轮的结果', async () => {
  const sessionProcesses = vi.fn()
    .mockResolvedValueOnce({ items: [item], total: 1, filtered: 1, collected_at })
    .mockResolvedValueOnce({ items: [], total: 0, filtered: 0, collected_at })
  const api = { sessionProcesses } as unknown as ObservabilityGateway
  render(<App><ProcessPanel enabled session={session} api={api} /></App>)
  expect(screen.getByText('正在读取进程')).toBeVisible()
  expect(await screen.findByRole('button', { name: /测试.exe/ })).toBeVisible()
  fireEvent.click(screen.getByRole('radio', { name: '内存' }))
  expect(screen.getByText('正在读取进程')).toBeVisible()
  expect(screen.queryByRole('button', { name: /测试.exe/ })).toBeNull()
  expect(screen.queryByText('没有匹配进程')).toBeNull()
  expect(await screen.findByText('没有匹配进程')).toBeVisible()
})

it('端口筛选命中多端口进程时优先显示匹配项，编辑未提交的条件不改变已有结果', async () => {
  const multi = { ...item, listening_ports: [80, 443, 65535] }
  const sessionProcesses = vi.fn().mockResolvedValue({ items: [multi], total: 1, filtered: 1, collected_at })
  const api = { sessionProcesses } as unknown as ObservabilityGateway
  render(<App><ProcessPanel enabled session={session} api={api} /></App>)
  expect(await screen.findByText('80 / 443')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '筛选' }))
  const input = await screen.findByPlaceholderText('端口')
  fireEvent.change(input, { target: { value: '65535' } })
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' })
  expect(await screen.findByText('65535')).toBeVisible()
  fireEvent.change(input, { target: { value: '443' } })
  expect(screen.getByText('65535')).toBeVisible()
  expect(sessionProcesses).toHaveBeenLastCalledWith(session.id, expect.objectContaining({ port: 65535 }), expect.anything())
})

it('按能力展示只读进程与双栈端口，详情刷新不触发列表请求', async () => {
  const sessionProcesses = vi.fn().mockResolvedValue({ items: [item], total: 1, filtered: 1, collected_at })
  const sessionProcessDetail = vi.fn().mockResolvedValue({
    summary: item, collected_at, ports_status: 'partial',
    ports: [
      { protocol: 'tcp', local_address: '::', local_port: 8080 },
      { protocol: 'udp', local_address: '0.0.0.0', local_port: 8080 },
    ],
  })
  const api = { sessionProcesses, sessionProcessDetail } as unknown as ObservabilityGateway
  render(<App><ProcessPanel enabled session={session} api={api} /></App>)
  const row = await screen.findByRole('button', { name: /测试.exe/ })
  expect(row).toHaveTextContent('2.4% · 786 MB')
  fireEvent.click(row)
  expect(sessionProcesses).toHaveBeenCalledWith(session.id, expect.objectContaining({ sort: 'cpu' }), expect.anything())
  expect(await screen.findByText('TCP [::]:8080')).toBeVisible()
  expect(screen.getByText('UDP 0.0.0.0:8080')).toBeVisible()
  expect(screen.getByText('12.6%')).toBeVisible()
  expect(screen.getByText('2.4%')).toBeVisible()
  expect(screen.getByText('786 MB')).toBeVisible()
  expect(screen.getByText(/端口信息不完整/)).toBeVisible()
  expect(screen.queryByRole('button', { name: '终止' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '刷新进程' }))
  await waitFor(() => expect(sessionProcessDetail).toHaveBeenCalledTimes(2))
  expect(sessionProcesses).toHaveBeenCalledOnce()
})

it('缺失占用率和端口时不误报为零或无监听端口', async () => {
  const summary = { ...item, cpu_percent: 0, cpu_unavailable: true, memory_unavailable: true, listening_ports: [] }
  const api = {
    sessionProcesses: async () => ({ items: [summary], total: 1, filtered: 1, collected_at, ports_status: 'unavailable' }),
    sessionProcessDetail: async () => ({ summary, ports: [], collected_at, ports_status: 'unavailable' }),
  } as unknown as ObservabilityGateway
  render(<App><ProcessPanel enabled session={session} api={api} /></App>)
  expect(await screen.findByText('CPU —')).toBeVisible()
  expect(screen.getByText(/暂时无法获取端口信息/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: /测试.exe/ }))
  expect(await screen.findByText('786 MB')).toBeVisible()
  expect(screen.getByText(/暂时无法获取端口信息/)).toBeVisible()
  expect(screen.queryByText(/暂无 TCP/)).toBeNull()
  expect(screen.queryByText('0%')).toBeNull()
})
