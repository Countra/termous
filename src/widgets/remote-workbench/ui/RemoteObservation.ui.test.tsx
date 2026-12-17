import { act, render, screen, waitFor } from '@testing-library/react'
import { App } from 'antd'
import { expect, test, vi } from 'vitest'
import type { RemoteConnection, RemoteWindowBridge } from '#common/contracts'
import { RemoteClient, RemoteError, type Inventory, type Session } from '#entities/remote-control'
import { remoteCopy } from '#features/remote-control'
import { describeObservation, observationCapability, observationReader } from '../model/observation'
import { useRemoteObservation } from './useRemoteObservation'

const ssh = { id: 'ssh-session', kind: 'ssh', state: 'connected' } as Session
const inventory = { sessions: [ssh], revision: 2n } as Inventory

function Pane({ client, selected, ready = true, current = inventory }: {
  client: RemoteClient; selected?: 'system' | 'monitor' | 'processes'; ready?: boolean; current?: Inventory
}) {
  const { observers, tools } = useRemoteObservation(client, [ssh], current, ready, 'dark', remoteCopy('zh-CN'))
  return <App>{observers}{selected && tools?.[ssh.id]?.[selected]}</App>
}

test('双端协商后按需加载，进程只读，切换工具保留监控，恢复时重新核验', async () => {
  const calls: string[] = []
  const view = { id: ssh.id, status: 'connected', kind: 'ssh', inventory_status: 'ready', ssh_runtime: {
    status: 'ready', platform: 'windows', tools: { inventory: true },
    observability: { monitor: { shared_control: true, minimum_interval_seconds: 5 }, process: {
      terminate: true, usage_percent: true, default_sort: 'cpu', sort_options: ['cpu', 'name'], port_filter: true,
    } },
  } }
  const bridge = {
    async request({ observation: q }: { observation: { action: string; monitor?: { subscriptionId: string; revision: string } } }) {
      calls.push(q.action)
      const data = q.action === 'ACTION_DESCRIBE' ? view :
        q.action === 'ACTION_INVENTORY' ? { ...view, windows_system_info: { hostname: 'win-dev', os_name: 'Windows', network: { status: 'ready', interfaces: [] } } } :
        q.action === 'ACTION_PROCESS_LIST' ? { filtered: 1, total: 1, items: [{ pid: 25, name: 'worker-app', user: 'operator', cpu_percent: 0, rss_bytes: 0, memory_percent: 0, runtime_seconds: 12 }], ports: [] } :
        { type: 'status', control: { paused: false, interval_seconds: 5 }, sequence: 0, revision: Number(q.monitor?.revision), subscription_id: q.monitor?.subscriptionId, status: 'warming' }
      return { ok: true, value: { observation: { target: 'scope', data: btoa(JSON.stringify(data)) } } }
    },
  } as unknown as RemoteWindowBridge
  const connection = { id: 'connection', scope: { generation: '1' }, capabilities: [] } as unknown as RemoteConnection
  const client = new RemoteClient(bridge, connection)
  const page = render(<Pane client={client} selected="system" />)
  expect(calls).toEqual([])
  const enabled = new RemoteClient(bridge, { ...connection, capabilities: [observationCapability] })
  page.rerender(<Pane client={enabled} selected="system" />)
  await screen.findByText('win-dev')
  expect(calls).toEqual(['ACTION_DESCRIBE', 'ACTION_INVENTORY'])
  page.rerender(<Pane client={enabled} selected="monitor" />)
  await waitFor(() => expect(calls).toContain('ACTION_MONITOR_SUBSCRIBE'))
  page.rerender(<Pane client={enabled} selected="processes" />)
  await screen.findByText('worker-app')
  expect(screen.queryByRole('button', { name: /终止|terminate/i })).toBeNull()
  expect(calls).not.toContain('ACTION_PROCESS_DETAIL')
  expect(calls).not.toContain('ACTION_MONITOR_UNSUBSCRIBE')
  page.rerender(<Pane client={enabled} ready={false} />)
  await waitFor(() => expect(calls[calls.length - 1]).toBe('ACTION_MONITOR_UNSUBSCRIBE'))
  await act(async () => page.rerender(<Pane client={enabled} />))
  expect(calls.slice(-2)).toEqual(['ACTION_DESCRIBE', 'ACTION_MONITOR_SUBSCRIBE'])
  page.rerender(<Pane client={enabled} current={{ ...inventory, sessions: [{ ...ssh, generation: 2n }] }} />)
  expect(calls[calls.length - 1]).toBe('ACTION_MONITOR_UNSUBSCRIBE')
  page.rerender(<Pane client={enabled} current={{ ...inventory, sessions: [] }} />)
  expect(calls.filter(action => action === 'ACTION_MONITOR_UNSUBSCRIBE')).toHaveLength(2)
  page.unmount()
  client.dispose()
  enabled.dispose()
})

test('被控端已采集不代表本地已收到系统信息', async () => {
  const data = { id: ssh.id, status: 'connected', kind: 'ssh', inventory_status: 'ready',
    ssh_runtime: { status: 'ready', tools: { inventory: true } } }
  const bridge = { request: async () => ({ ok: true, value: {
    observation: { target: 'scope', data: btoa(JSON.stringify(data)) },
  } }) } as unknown as RemoteWindowBridge
  const client = new RemoteClient(bridge, { id: 'connection' } as RemoteConnection)
  const view = await describeObservation(client, ssh.id, new AbortController().signal)
  expect(view.data.inventory_status).toBe('idle')
  client.dispose()
})

test('已关闭订阅的迟到错误不影响新订阅，当前订阅撤权才重新校验', async () => {
  const client = new RemoteClient({} as RemoteWindowBridge, { id: 'connection' } as RemoteConnection)
  const request = vi.spyOn(client, 'request')
  const invalidate = vi.fn()
  const { reader } = observationReader(client, ssh.id, 'scope', invalidate, String)
  const listener = { open: vi.fn(), message: vi.fn(), close: vi.fn() }
  request.mockRejectedValueOnce(new RemoteError('remote_resource_changed'))
  await act(async () => { reader.subscribeMonitor(ssh.id, listener).close() })
  expect(invalidate).not.toHaveBeenCalled()
  expect(listener.close).not.toHaveBeenCalled()
  request.mockRejectedValueOnce(new RemoteError('remote_policy_changed'))
  reader.subscribeMonitor(ssh.id, listener)
  await waitFor(() => expect(listener.close).toHaveBeenCalledOnce())
  expect(invalidate).toHaveBeenCalledOnce()
  client.dispose()
})
