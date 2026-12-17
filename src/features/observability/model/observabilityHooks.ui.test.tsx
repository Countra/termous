import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { subscribeMonitorSocket } from '#entities/observability'
import type {
  MonitorSnapshot,
  RemoteProcessListResult,
  RemoteProcessTerminateResult,
} from '#entities/observability'
import type {
  ObservabilityGateway,
  ObservabilitySessionContext,
} from './contracts'
import { useSessionMonitor } from './useSessionMonitor'
import {
  defaultProcessQuery,
  useSessionProcesses,
} from './useSessionProcesses'

class FakeWebSocket extends EventTarget {
  static readonly OPEN = 1
  static instances: FakeWebSocket[] = []

  readonly url: string
  readyState = 0
  closeCalls = 0
  sent: string[] = []

  constructor(url: string | URL) {
    super()
    this.url = String(url)
    FakeWebSocket.instances.push(this)
  }

  open() {
    this.readyState = FakeWebSocket.OPEN
    this.dispatchEvent(new Event('open'))
  }

  emit(data: unknown) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.closeCalls += 1
    this.readyState = 3
    this.dispatchEvent(new Event('close'))
  }
}

const connectedSession = {
  id: 'session-a',
  kind: 'ssh',
  status: 'connected',
  started_at: '2026-01-01T00:00:00Z',
  pty_cols: 120,
  pty_rows: 32,
} as ObservabilitySessionContext

function monitorSample(index: number): MonitorSnapshot {
  return {
    status: 'ready',
    collected_at: new Date(Date.UTC(2026, 0, 1, 0, 0, index * 5)).toISOString(),
    interval_seconds: 5,
    cpu: {
      usage_percent: index,
      total_delta: index + 1,
      idle_delta: 1,
      cores: [{ name: 'cpu0', usage_percent: index }],
    },
    memory: {
      total_bytes: 1024,
      available_bytes: 512,
      used_bytes: 512,
      used_percent: 50,
      swap_total_bytes: 0,
      swap_used_bytes: 0,
    },
    networks: [],
    disk_io: { status: 'ready', devices: [] },
    disks: [],
  }
}

function processList(pid: number): RemoteProcessListResult {
  return {
    items: [{
      pid,
      ppid: 1,
      user: 'root',
      state: 'S',
      cpu_percent: 1,
      memory_percent: 1,
      rss_bytes: 1024,
      runtime_seconds: 10,
      name: `process-${pid}`,
      command_line: `process-${pid}`,
    }],
    ports: [],
    total: 1,
    filtered: 1,
    collected_at: `2026-01-01T00:00:${String(pid % 60).padStart(2, '0')}Z`,
  }
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve
  })
  return { promise, resolve }
}

describe('会话监控运行时合同', () => {
  const api = {
    subscribeMonitor: (id, listener) => subscribeMonitorSocket(`ws://core.test/${id}/monitor`, listener),
  } as ObservabilityGateway

  beforeEach(() => {
    FakeWebSocket.instances = []
    vi.stubGlobal('WebSocket', FakeWebSocket)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('新订阅和重连只接收组控制状态，不回写旧窗口偏好', () => {
    vi.useFakeTimers()
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5, true))
    const first = FakeWebSocket.instances[0]
    act(() => {
      first.open()
      first.emit({ type: 'status', status: 'paused', control: { paused: true, interval_seconds: 10 } })
    })
    expect(view.result.current.paused).toBe(true)
    expect(view.result.current.control?.interval_seconds).toBe(10)
    expect(first.sent).toEqual([])
    act(() => {
      view.result.current.setSamplingPaused(false)
      view.result.current.setSamplingInterval(5)
    })
    expect(first.sent.map((message) => JSON.parse(message))).toEqual([
      { type: 'resume' }, { type: 'configure', interval_seconds: 5 },
    ])
    act(() => {
      first.close()
      vi.advanceTimersByTime(1000)
    })
    const next = FakeWebSocket.instances[1]
    act(() => {
      next.open()
      next.emit({ type: 'sample', sample: monitorSample(1), control: { paused: false, interval_seconds: 30 } })
    })
    expect(view.result.current.paused).toBe(false)
    expect(view.result.current.control?.interval_seconds).toBe(30)
    expect(next.sent).toEqual([])
  })

  it('其他窗口暂停、调整间隔与恢复仅更新本窗口状态，恢复后的预热不计入暂停期间流量', () => {
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5, true))
    const socket = FakeWebSocket.instances[0]
    const sample = (index: number, counter: number, warming = false) => ({
      type: 'sample', control: { paused: false, interval_seconds: 10 },
      sample: {
        ...monitorSample(index), status: warming ? 'warming' : 'ready',
        networks: [{ name: 'eth0', rx_bytes: counter, tx_bytes: counter }],
      },
    })
    act(() => {
      socket.open()
      socket.emit(sample(1, 10))
      socket.emit(sample(2, 15))
      socket.emit({ type: 'status', status: 'paused', control: { paused: true, interval_seconds: 10 } })
      socket.emit({ type: 'status', status: 'paused', control: { paused: true, interval_seconds: 30 } })
    })
    expect(view.result.current.control).toEqual({ paused: true, interval_seconds: 30 })
    expect(view.result.current.history).toHaveLength(2)
    act(() => {
      socket.emit({ type: 'status', status: 'warming', control: { paused: false, interval_seconds: 10 } })
      socket.emit(sample(3, 100, true))
      socket.emit(sample(4, 110))
    })
    expect(view.result.current.paused).toBe(false)
    expect(view.result.current.networkTotals.get('eth0')).toEqual({ rxBytes: 15, txBytes: 15 })
    expect(socket.sent).toEqual([])
  })

  it('网卡和磁盘重建基准时仅对应设备趋势断开，其他设备保留真实零值', () => {
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5, true))
    const socket = FakeWebSocket.instances[0]
    const sample = (index: number) => ({
      type: 'sample',
      sample: {
        ...monitorSample(index),
        disk_io: {
          status: 'ready', throughput_only: true,
          devices: ['c', 'd'].map((name) => ({
            name, read_bytes_per_sec: 0, write_bytes_per_sec: 5, warming: index === 2 && name === 'd',
          })),
        },
        networks: ['a', 'b'].map((name) => ({
          name, rx_bytes: index * 20, tx_bytes: index * 10, rx_bytes_per_sec: 0, tx_bytes_per_sec: 2,
          warming: index === 2 && name === 'b',
        })),
      },
    })
    act(() => {
      socket.open()
      socket.emit(sample(1))
      socket.emit(sample(2))
      socket.emit(sample(3))
    })
    expect(view.result.current.history[1].networks).toEqual([{ name: 'a', rxRate: 0, txRate: 2 }])
    expect(view.result.current.history[1].devices).toEqual([{ name: 'c', readRate: 0, writeRate: 5 }])
    expect(view.result.current.history[2].devices).toHaveLength(2)
    expect(view.result.current.networkTotals.get('a')?.rxBytes).toBe(40)
    expect(view.result.current.networkTotals.get('b')?.rxBytes).toBe(20)
    expect(view.result.current.sample?.disk_io.throughput_only).toBe(true)
  })

  it('主动退订立即移除监听，迟到的建连、采样和关闭事件不能触发回调', () => {
    const listener = { open: vi.fn(), message: vi.fn(), close: vi.fn() }
    const subscription = api.subscribeMonitor('session-a', listener)
    const socket = FakeWebSocket.instances[0]
    subscription.close()
    subscription.close()
    socket.open()
    socket.emit({ type: 'sample', sample: monitorSample(1) })
    expect(socket.closeCalls).toBe(1)
    expect(listener.open).not.toHaveBeenCalled()
    expect(listener.message).not.toHaveBeenCalled()
    expect(listener.close).not.toHaveBeenCalled()
  })

  it('连接尚未建立时切换会话，旧连接一旦就绪就关闭且不写入采样配置', () => {
    const view = renderHook(({ id }) => useSessionMonitor(api, id, 5), { initialProps: { id: 'session-a' } })
    const first = FakeWebSocket.instances[0]
    view.rerender({ id: 'session-b' })
    act(() => {
      first.open()
      first.emit({ type: 'sample', sample: monitorSample(1) })
    })
    expect(first.closeCalls).toBe(1)
    expect(first.sent).toEqual([])
    expect(view.result.current.sample).toBeNull()
  })

  it('归一化可选集合，并仅在最新快照保留逐核心数据', () => {
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5))
    const socket = FakeWebSocket.instances[0]

    act(() => {
      socket.open()
      const incomplete = monitorSample(0) as unknown as {
        cpu: { cores?: unknown }
        networks?: unknown
        disks?: unknown
        disk_io?: unknown
      }
      incomplete.cpu.cores = undefined
      incomplete.networks = undefined
      incomplete.disks = null
      incomplete.disk_io = undefined
      socket.emit({ type: 'sample', sample: incomplete })
    })

    expect(view.result.current.sample?.cpu.cores).toEqual([])
    expect(view.result.current.sample?.networks).toEqual([])
    expect(view.result.current.sample?.disks).toEqual([])
    expect(view.result.current.sample?.disk_io).toEqual({ status: 'unsupported', devices: [] })

    act(() => {
      for (let index = 1; index <= 121; index += 1) {
        socket.emit({ type: 'sample', sample: monitorSample(index) })
      }
    })

    expect(view.result.current.history).toHaveLength(120)
    expect(view.result.current.history[0].cpuPercent).toBe(2)
    expect(view.result.current.history[0]).not.toHaveProperty('cpu')
    expect(view.result.current.sample?.cpu.cores).toEqual([{ name: 'cpu0', usage_percent: 121 }])
  })

  it('切换采集源时清除快照、历史和暂停状态', () => {
    const view = renderHook(({ id }) => useSessionMonitor(api, id, 5), { initialProps: { id: 'session-a' } })
    const first = FakeWebSocket.instances[0]
    act(() => {
      first.open()
      first.emit({ type: 'sample', sample: monitorSample(1) })
      view.result.current.setSamplingPaused(true)
    })
    expect(view.result.current.history).toHaveLength(1)
    expect(view.result.current.paused).toBe(true)

    view.rerender({ id: 'session-b' })
    expect(first.closeCalls).toBe(1)
    expect(view.result.current.sample).toBeNull()
    expect(view.result.current.history).toEqual([])
    expect(view.result.current.paused).toBe(false)

    const second = FakeWebSocket.instances[1]
    act(() => {
      second.open()
      first.emit({ type: 'sample', sample: monitorSample(2) })
      const sample = monitorSample(1)
      sample.cpu.usage_percent = 37
      second.emit({ type: 'sample', sample })
    })
    expect(view.result.current.history.map((point) => point.cpuPercent)).toEqual([37])
  })

  it('更改间隔复用通道，监控通道重连时保留暂停与快照', () => {
    vi.useFakeTimers()
    const view = renderHook(({ interval }) => useSessionMonitor(api, 'session-a', interval), { initialProps: { interval: 5 } })
    const firstSocket = FakeWebSocket.instances[0]

    act(() => {
      firstSocket.open()
      firstSocket.emit({ type: 'sample', sample: monitorSample(3) })
      view.result.current.setSamplingPaused(true)
    })
    view.rerender({ interval: 10 })
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(firstSocket.sent.map((message) => JSON.parse(message))).toEqual([
      { type: 'configure', interval_seconds: 5 },
      { type: 'pause' },
      { type: 'configure', interval_seconds: 10 },
    ])

    act(() => firstSocket.close())
    expect(view.result.current.connection).toBe('reconnecting')
    expect(view.result.current.sample?.cpu.usage_percent).toBe(3)

    act(() => vi.advanceTimersByTime(1000))
    const secondSocket = FakeWebSocket.instances[1]
    act(() => {
      secondSocket.open()
      secondSocket.emit({ type: 'sample', sample: monitorSample(4) })
    })

    expect(view.result.current.sample?.cpu.usage_percent).toBe(3)
    expect(secondSocket.sent.map((message) => JSON.parse(message))).toEqual([
      { type: 'configure', interval_seconds: 10 },
      { type: 'pause' },
    ])
    act(() => {
      view.result.current.setSamplingPaused(false)
      secondSocket.emit({ type: 'sample', sample: monitorSample(3) })
      secondSocket.emit({ type: 'sample', sample: monitorSample(4) })
    })
    expect(secondSocket.sent[secondSocket.sent.length - 1]).toBe('{"type":"resume"}')
    expect(view.result.current.history.map((point) => point.cpuPercent)).toEqual([3, 4])
    view.unmount()
    expect(secondSocket.closeCalls).toBe(1)
  })

  it('在 Core 判定不支持后停止监控重连', () => {
    vi.useFakeTimers()
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5))
    act(() => {
      const socket = FakeWebSocket.instances[0]
      socket.open()
      socket.emit({ type: 'error', status: 'unsupported' })
      vi.advanceTimersByTime(60_000)
    })
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(view.result.current.connection).toBe('closed')
    expect(view.result.current.status).toBe('unsupported')
    expect(FakeWebSocket.instances[0].closeCalls).toBe(1)
  })

  it('暂停确认前保留快照，其他观察者恢复采样后同步监控状态', () => {
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5))
    const socket = FakeWebSocket.instances[0]
    act(() => {
      socket.open()
      socket.emit({ type: 'sample', sample: monitorSample(1) })
      view.result.current.setSamplingPaused(true)
      socket.emit({ type: 'sample', sample: monitorSample(2) })
      socket.emit({ type: 'status', status: 'paused' })
    })
    expect(view.result.current.paused).toBe(true)
    expect(view.result.current.history.map((point) => point.cpuPercent)).toEqual([1])

    act(() => socket.emit({ type: 'status', status: 'warming' }))
    expect(view.result.current.paused).toBe(false)
    expect(view.result.current.status).toBe('warming')
    act(() => socket.emit({ type: 'sample', sample: monitorSample(3) }))
    expect(view.result.current.history.map((point) => point.cpuPercent)).toEqual([1, 3])
  })

  it('收到终止通知后即使对端未关闭也释放监控通道', () => {
    vi.useFakeTimers()
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5))
    const socket = FakeWebSocket.instances[0]
    act(() => {
      socket.open()
      socket.emit({ type: 'error', status: 'failed', code: 'SSH_CONNECT_FAILED' })
      vi.advanceTimersByTime(60_000)
    })
    expect(socket.closeCalls).toBe(1)
    expect(FakeWebSocket.instances).toHaveLength(1)
    expect(view.result.current.connection).toBe('closed')
  })

  it('重放同一快照仍按退避上限停止自动重连', () => {
    vi.useFakeTimers()
    const view = renderHook(() => useSessionMonitor(api, 'session-a', 5))
    const snapshot = monitorSample(1)
    const connectAndDrop = (socket: FakeWebSocket) => {
      socket.open()
      socket.emit({ type: 'sample', sample: snapshot })
      socket.close()
    }

    act(() => connectAndDrop(FakeWebSocket.instances[0]))
    for (const [index, delay] of [1_000, 2_000, 4_000, 8_000, 15_000].entries()) {
      act(() => vi.advanceTimersByTime(delay - 1))
      expect(FakeWebSocket.instances).toHaveLength(index + 1)
      act(() => {
        vi.advanceTimersByTime(1)
        connectAndDrop(FakeWebSocket.instances[index + 1])
      })
    }
    act(() => vi.advanceTimersByTime(60_000))
    expect(FakeWebSocket.instances).toHaveLength(6)
    expect(view.result.current.history).toHaveLength(1)
    expect(view.result.current.connection).toBe('closed')
  })
})

describe('远端进程运行时合同', () => {
  it('同一会话 ID 更换实例后，旧详情和操作回调不能影响新实例', async () => {
    const pending = deferred<unknown>()
    const sessionProcessDetail = vi.fn().mockReturnValueOnce(pending.promise)
    const terminateSessionProcess = vi.fn()
    const sessionProcesses = vi.fn().mockResolvedValueOnce(processList(11)).mockResolvedValueOnce(processList(22))
    const api = { sessionProcesses, sessionProcessDetail, terminateSessionProcess } as unknown as ObservabilityGateway
    const view = renderHook(({ session }) => useSessionProcesses({ api, session, enabled: true }), {
      initialProps: { session: connectedSession },
    })
    await waitFor(() => expect(view.result.current.list?.items[0].pid).toBe(11))
    act(() => { void view.result.current.selectProcess(11) })
    const previous = view.result.current
    view.rerender({ session: { ...connectedSession, started_at: '2026-01-02T00:00:00Z' } })
    expect(sessionProcessDetail.mock.calls[0][2].signal.aborted).toBe(true)
    await act(async () => {
      pending.resolve({ summary: processList(11).items[0] })
      await previous.refresh()
      await previous.terminateProcess(11)
    })
    expect(sessionProcesses).toHaveBeenCalledTimes(2)
    expect(terminateSessionProcess).not.toHaveBeenCalled()
    expect(sessionProcessDetail).toHaveBeenCalledOnce()
    expect(view.result.current.detail).toBeNull()
    expect(view.result.current.list?.items[0].pid).toBe(22)
  })

  it('进入详情取消列表更新，手动与定时刷新只请求当前 PID，返回后恢复列表刷新', async () => {
    vi.useFakeTimers()
    try {
      const late = deferred<RemoteProcessListResult>()
      const sessionProcesses = vi.fn().mockResolvedValue(processList(42))
      const sessionProcessDetail = vi.fn().mockResolvedValue({ summary: processList(42).items[0] })
      const api = { sessionProcesses, sessionProcessDetail } as unknown as ObservabilityGateway
      const view = renderHook(() => useSessionProcesses({ api, session: connectedSession, enabled: true }))
      await act(async () => view.result.current.updateQuery({ autoRefreshSeconds: 5 }))
      sessionProcesses.mockReturnValueOnce(late.promise)
      act(() => { void view.result.current.refresh() })
      await act(async () => view.result.current.selectProcess(42))
      expect(sessionProcesses.mock.calls[1][2].signal.aborted).toBe(true)
      await act(async () => {
        late.resolve(processList(99))
        await late.promise
      })
      await act(async () => view.result.current.refresh())
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(sessionProcesses).toHaveBeenCalledTimes(2)
      expect(sessionProcessDetail).toHaveBeenCalledTimes(3)
      expect(view.result.current.list?.items[0].pid).toBe(42)
      act(() => view.result.current.clearSelection())
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
      expect(sessionProcesses).toHaveBeenCalledTimes(3)
      expect(sessionProcessDetail).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('重复下发等价能力快照不会推迟自动刷新，切换后旧会话不能再终止进程', async () => {
    vi.useFakeTimers()
    try {
      const sessionProcesses = vi.fn(async () => processList(42))
      const terminateSessionProcess = vi.fn()
      const api = { sessionProcesses, terminateSessionProcess } as unknown as ObservabilityGateway
      const view = renderHook(({ id }) => {
        const session: ObservabilitySessionContext = {
          ...connectedSession, id,
          ssh_runtime: {
            status: 'ready', platform: 'linux', directory_follow: true, isolated_command: false, linux_tools: true,
            observability: {
              process: {
                default_sort: 'cpu', sort_options: ['cpu'], terminate: true,
                port_filter: true, usage_percent: true, context_details: true,
              },
            },
          },
        }
        return useSessionProcesses({ api, session, enabled: true })
      }, { initialProps: { id: 'session-a' } })
      await act(async () => view.result.current.updateQuery({ autoRefreshSeconds: 5 }))
      expect(sessionProcesses).toHaveBeenCalledOnce()
      act(() => vi.advanceTimersByTime(4000))
      view.rerender({ id: 'session-a' })
      await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
      expect(sessionProcesses).toHaveBeenCalledTimes(2)
      const previous = view.result.current.terminateProcess
      await act(async () => view.rerender({ id: 'session-b' }))
      expect(await previous(42)).toBeNull()
      expect(terminateSessionProcess).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('首次请求缺少错误详情时停止自动重试，仍可手动恢复', async () => {
    const sessionProcesses = vi.fn()
      .mockRejectedValueOnce(undefined)
      .mockResolvedValueOnce(processList(42))
    const api = { sessionProcesses } as unknown as ObservabilityGateway
    const view = renderHook(() => useSessionProcesses({ api, session: connectedSession, enabled: true }))
    await waitFor(() => expect(view.result.current.error).toBe(''))
    expect(view.result.current.loading).toBe(false)
    expect(sessionProcesses).toHaveBeenCalledTimes(1)

    await act(async () => view.result.current.refresh())
    expect(sessionProcesses).toHaveBeenCalledTimes(2)
    expect(view.result.current.error).toBeNull()
    expect(view.result.current.list?.items[0].pid).toBe(42)
  })

  it('按采集源能力选择初始排序并禁用终止操作', async () => {
    const sessionProcesses = vi.fn(async () => processList(42))
    const terminateSessionProcess = vi.fn()
    const api = { sessionProcesses, terminateSessionProcess } as unknown as ObservabilityGateway
    const session: ObservabilitySessionContext = {
      ...connectedSession,
      ssh_runtime: {
        status: 'ready', platform: 'linux', directory_follow: true, isolated_command: false, linux_tools: true,
        observability: {
          process: {
            default_sort: 'memory', sort_options: ['memory'], terminate: false,
            port_filter: false, usage_percent: false, context_details: false,
          },
        },
      },
    }
    const view = renderHook(() => useSessionProcesses({ api, session, enabled: true }))
    await waitFor(() => expect(view.result.current.list?.items[0].pid).toBe(42))
    expect(sessionProcesses).toHaveBeenCalledWith(
      session.id, expect.objectContaining({ sort: 'memory' }), expect.anything(),
    )
    expect(await view.result.current.terminateProcess(42)).toBeNull()
    expect(terminateSessionProcess).not.toHaveBeenCalled()
    await act(async () => view.result.current.refresh({ ...defaultProcessQuery, port: '80', sort: 'cpu' }))
    expect(sessionProcesses).toHaveBeenLastCalledWith(
      session.id, expect.objectContaining({ sort: 'memory', port: undefined }), expect.anything(),
    )
  })

  it('切换 PID 立即清除旧详情，返回列表后忽略未响应取消的详情请求', async () => {
    const late = deferred<unknown>()
    const sessionProcessDetail = vi.fn()
      .mockResolvedValueOnce({ summary: processList(1).items[0] })
      .mockReturnValueOnce(late.promise)
    const api = { sessionProcessDetail, sessionProcesses: async () => processList(1) } as unknown as ObservabilityGateway
    const view = renderHook(() => useSessionProcesses({ api, session: connectedSession, enabled: true }))
    await act(async () => view.result.current.selectProcess(1))
    expect(view.result.current.detail?.summary.pid).toBe(1)
    act(() => { void view.result.current.selectProcess(2) })
    expect(view.result.current.detail).toBeNull()
    act(() => view.result.current.clearSelection())
    expect(sessionProcessDetail.mock.calls[1][2].signal.aborted).toBe(true)
    await act(async () => {
      late.resolve({ summary: processList(2).items[0] })
      await late.promise
    })
    expect(view.result.current.selectedPid).toBeNull()
    expect(view.result.current.detail).toBeNull()
    expect(view.result.current.detailLoading).toBe(false)
  })

  it('禁用时不请求，并将合法 PID、端口和排序转换为 API 查询', async () => {
    const sessionProcesses = vi.fn(async () => processList(42))
    const api = { sessionProcesses } as unknown as ObservabilityGateway
    const view = renderHook(({ enabled }) => useSessionProcesses({
      api,
      session: connectedSession,
      enabled,
    }), { initialProps: { enabled: false } })

    expect(sessionProcesses).not.toHaveBeenCalled()

    view.rerender({ enabled: true })
    await waitFor(() => expect(sessionProcesses).toHaveBeenCalledTimes(1))
    await act(async () => {
      await view.result.current.refresh({
        ...defaultProcessQuery,
        text: ' nginx ',
        pid: '0042',
        port: '0',
        sort: 'runtime',
        limit: 50,
      })
    })

    expect(sessionProcesses).toHaveBeenLastCalledWith(
      'session-a',
      { query: ' nginx ', pid: 42, port: undefined, sort: 'runtime', limit: 50 },
      { signal: expect.any(AbortSignal) },
    )
  })

  it('取消旧请求，并阻止迟到结果覆盖最新列表', async () => {
    const first = deferred<RemoteProcessListResult>()
    const second = deferred<RemoteProcessListResult>()
    const sessionProcesses = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const api = { sessionProcesses } as unknown as ObservabilityGateway
    const view = renderHook(() => useSessionProcesses({
      api,
      session: connectedSession,
      enabled: true,
    }))

    await waitFor(() => expect(sessionProcesses).toHaveBeenCalledTimes(1))
    const firstSignal = sessionProcesses.mock.calls[0][2].signal as AbortSignal
    act(() => {
      void view.result.current.refresh()
    })
    await waitFor(() => expect(sessionProcesses).toHaveBeenCalledTimes(2))
    expect(firstSignal.aborted).toBe(true)

    await act(async () => {
      second.resolve(processList(2))
      await second.promise
    })
    expect(view.result.current.list?.items[0].pid).toBe(2)

    await act(async () => {
      first.resolve(processList(1))
      await first.promise
    })
    expect(view.result.current.list?.items[0].pid).toBe(2)
  })

  it('禁用时取消进行中的请求，并阻止忽略取消的迟到结果回写', async () => {
    const pending = deferred<RemoteProcessListResult>()
    const sessionProcesses = vi.fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(processList(2))
    const api = { sessionProcesses } as unknown as ObservabilityGateway
    const view = renderHook(({ enabled }) => useSessionProcesses({
      api,
      session: connectedSession,
      enabled,
    }), { initialProps: { enabled: true } })

    await waitFor(() => expect(sessionProcesses).toHaveBeenCalledTimes(1))
    const signal = sessionProcesses.mock.calls[0][2].signal as AbortSignal
    expect(view.result.current.loading).toBe(true)

    view.rerender({ enabled: false })
    expect(signal.aborted).toBe(true)
    expect(view.result.current.loading).toBe(false)

    await act(async () => {
      pending.resolve(processList(1))
      await pending.promise
    })
    expect(view.result.current.list).toBeNull()

    view.rerender({ enabled: true })
    await waitFor(() => expect(sessionProcesses).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(view.result.current.list?.items[0].pid).toBe(2))
  })

  it('终止请求跨越页面失活后不刷新隐藏会话，重新启用时再加载', async () => {
    const terminate = deferred<RemoteProcessTerminateResult>()
    const sessionProcesses = vi.fn()
      .mockResolvedValueOnce(processList(1))
      .mockResolvedValueOnce(processList(2))
    const terminateSessionProcess = vi.fn(() => terminate.promise)
    const api = { sessionProcesses, terminateSessionProcess } as unknown as ObservabilityGateway
    const view = renderHook(({ enabled }) => useSessionProcesses({
      api,
      session: connectedSession,
      enabled,
    }), { initialProps: { enabled: true } })

    await waitFor(() => expect(sessionProcesses).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(view.result.current.list?.items[0].pid).toBe(1))

    let terminatePromise!: Promise<RemoteProcessTerminateResult | null>
    act(() => {
      terminatePromise = view.result.current.terminateProcess(42)
    })
    expect(view.result.current.terminatingPid).toBe(42)

    view.rerender({ enabled: false })
    terminate.resolve({ pid: 42, signal: 'term', attempted: true, message: '' })
    await act(async () => {
      await terminatePromise
    })

    expect(sessionProcesses).toHaveBeenCalledTimes(1)
    expect(view.result.current.list).toBeNull()

    view.rerender({ enabled: true })
    await waitFor(() => expect(sessionProcesses).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(view.result.current.list?.items[0].pid).toBe(2))
  })
})
