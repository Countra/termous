import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MonitorControl, MonitorListener, MonitorSnapshot, MonitorStatus, MonitorSubscription } from '#entities/observability'
import type { ObservabilityReader } from './contracts'

export interface MonitorTrendSample {
  time: number
  intervalSeconds: number
  cpuPercent: number | null
  networks: { name: string; rxRate: number; txRate: number }[]
  devices: { name: string; readRate: number; writeRate: number }[]
}

interface NetworkTotals {
  rxBytes: number
  txBytes: number
}

interface MonitorState {
  connection: 'connecting' | 'open' | 'reconnecting' | 'closed'
  status: MonitorStatus
  message: string
  sample: MonitorSnapshot | null
  history: MonitorTrendSample[]
  networkTotals: ReadonlyMap<string, NetworkTotals>
}

const historyLimit = 120
const reconnectDelays = [1_000, 2_000, 4_000, 8_000, 15_000]
const stableConnectionMs = 30_000
const initialState: MonitorState = {
  connection: 'connecting',
  status: 'warming',
  message: '',
  sample: null,
  history: [],
  networkTotals: new Map(),
}

export function useSessionMonitor(
  api: ObservabilityReader,
  sessionId: string,
  intervalSeconds: number,
  sharedControl = false,
  suspended = false,
) {
  const socketRef = useRef<MonitorSubscription | null>(null)
  const [control, setControl] = useState<MonitorControl>()
  const intervalRef = useRef(intervalSeconds)
  const pausedRef = useRef<boolean | null>(null)
  const pauseConfirmedRef = useRef(false)
  const latestSampleAtRef = useRef<string | null>(null)
  const [paused, setPaused] = useState(false)
  const [state, setState] = useState(initialState)
  const [attempt, setAttempt] = useState(0)

  useLayoutEffect(() => {
    // 切换采集源时清除本地基线。当前来源的重连和手动重试仍保留历史。
    pausedRef.current = null
    pauseConfirmedRef.current = false
    latestSampleAtRef.current = null
    setControl(undefined)
    setPaused(false)
    setState(initialState)
  }, [api, sessionId, sharedControl])

  useEffect(() => {
    intervalRef.current = intervalSeconds
    if (!sharedControl) socketRef.current?.send({ type: 'configure', interval_seconds: intervalSeconds })
  }, [intervalSeconds, sharedControl])

  useEffect(() => {
    if (suspended) return
    let disposed = false
    let reconnectCount = 0
    let timer: number | undefined
    setState((current) => ({ ...current, connection: 'connecting', status: 'warming', message: '' }))

    function confirmResume() {
      pauseConfirmedRef.current = false
      if (pausedRef.current) {
        pausedRef.current = null
        setPaused(false)
      }
    }

    function scheduleReconnect() {
      const delay = reconnectDelays[reconnectCount]
      if (delay === undefined) {
        setState((current) => ({ ...current, connection: 'closed' }))
        return
      }
      reconnectCount += 1
      setState((current) => ({ ...current, connection: 'reconnecting' }))
      timer = window.setTimeout(connect, delay)
    }

    function connect() {
      if (disposed) return
      let socket: MonitorSubscription
      const isCurrent = () => !disposed && socketRef.current === socket
      let openedAt: number | undefined

      function open() {
        if (!isCurrent()) return
        openedAt = performance.now()
        pauseConfirmedRef.current = false
        setState((current) => ({ ...current, connection: 'open', status: 'warming', message: '' }))
        // 新版由 Core 回放同组窗口的控制状态，重连不覆盖其他窗口刚做的调整。
        if (sharedControl) {
          setControl(undefined)
          return
        }
        socket.send({ type: 'configure', interval_seconds: intervalRef.current })
        // 仅恢复本面板明确设置过的采样状态，避免挂载时改变共享任务的暂停状态。
        if (pausedRef.current !== null) {
          socket.send({ type: pausedRef.current ? 'pause' : 'resume' })
        }
      }
      const receive: MonitorListener['message'] = (message) => {
        if (!isCurrent()) return
        if (sharedControl && message.control) setControl(message.control)
        if (message?.type === 'sample' && message.sample) {
          // 忽略暂停确认前仍在传输的采样。确认后收到新采样，表示共享任务已恢复。
          if (pausedRef.current && !pauseConfirmedRef.current) return
          const sample = normalizeSnapshot(message.sample)
          if (!sample) return
          if (pauseConfirmedRef.current) confirmResume()
          // 重连可能收到 Core 缓存的同一份快照，只有新数据才能重置退避。
          if (sample.collected_at !== latestSampleAtRef.current) {
            latestSampleAtRef.current = sample.collected_at
            reconnectCount = 0
          }
          setState((current) => appendSample(current, sample))
        } else if (message?.type === 'status' || message?.type === 'error') {
          if (message.type === 'status' && message.status === 'paused') {
            pauseConfirmedRef.current = true
          } else if (message.type === 'status' && message.status === 'warming' && pauseConfirmedRef.current) {
            confirmResume()
          }
          const terminal = message.status === 'unsupported' ||
            message.code === 'SESSION_NOT_FOUND' || message.code === 'SSH_CONNECT_FAILED'
          setState((current) => ({
            ...(terminal ? initialState : current),
            connection: terminal ? 'closed' : current.connection,
            status: message.status ?? current.status,
            message: message.message ?? '',
          }))
          if (terminal) {
            socketRef.current = null
            socket.close()
          }
        }
      }
      function close() {
        if (!isCurrent()) return
        socketRef.current = null
        if (openedAt !== undefined && performance.now() - openedAt >= stableConnectionMs) {
          reconnectCount = 0
        }
        scheduleReconnect()
      }
      try {
        socket = api.subscribeMonitor(sessionId, { open, message: receive, close })
        socketRef.current = socket
      } catch {
        scheduleReconnect()
      }
    }

    connect()
    return () => {
      disposed = true
      window.clearTimeout(timer)
      const socket = socketRef.current
      socketRef.current = null
      socket?.close()
    }
  }, [api, attempt, sessionId, sharedControl, suspended])

  function setSamplingPaused(value: boolean) {
    socketRef.current?.send({ type: value ? 'pause' : 'resume' })
    if (sharedControl) return
    pausedRef.current = value
    pauseConfirmedRef.current = false
    setPaused(value)
    if (!value) {
      setState((current) => ({ ...current, status: 'warming', message: '' }))
    }
  }

  return {
    ...state,
    control,
    paused: control?.paused ?? paused,
    setSamplingPaused,
    setSamplingInterval: (seconds: number) => socketRef.current?.send({ type: 'configure', interval_seconds: seconds }),
    retry: () => setAttempt((current) => current + 1),
  }
}

function normalizeSnapshot(sample: MonitorSnapshot): MonitorSnapshot | null {
  if (!sample.cpu || !sample.memory || !Number.isFinite(Date.parse(sample.collected_at))) return null
  const diskIO = sample.disk_io
  return {
    ...sample,
    cpu: { ...sample.cpu, cores: Array.isArray(sample.cpu.cores) ? sample.cpu.cores : [] },
    networks: Array.isArray(sample.networks) ? sample.networks : [],
    disks: Array.isArray(sample.disks) ? sample.disks : [],
    disk_io: {
      throughput_only: diskIO?.throughput_only,
      status: diskIO?.status ?? 'unsupported',
      devices: Array.isArray(diskIO?.devices) ? diskIO.devices : [],
    },
  }
}

function appendSample(current: MonitorState, sample: MonitorSnapshot): MonitorState {
  const time = Date.parse(sample.collected_at)
  if (current.sample?.collected_at === sample.collected_at) {
    return { ...current, status: sample.status, message: '' }
  }
  const previousTime = current.history[current.history.length - 1]?.time
  const point: MonitorTrendSample = {
    time,
    intervalSeconds: sample.interval_seconds,
    cpuPercent: sample.status === 'ready' && !sample.cpu_unavailable ? sample.cpu.usage_percent : null,
    networks: sample.status === 'ready' && !sample.network_warming ? sample.networks.filter((network) => !network.warming).map((network) => ({
      name: network.name,
      rxRate: network.rx_bytes_per_sec,
      txRate: network.tx_bytes_per_sec,
    })) : [],
    devices: sample.disk_io.status === 'ready' ? sample.disk_io.devices.filter((device) => !device.warming).map((device) => ({
      name: device.name,
      readRate: device.read_bytes_per_sec,
      writeRate: device.write_bytes_per_sec,
    })) : [],
  }
  const resetBaseline = sample.status === 'warming' || sample.network_warming || (previousTime !== undefined && time < previousTime)
  const previousNetworks = new Map(resetBaseline ? [] : current.sample?.networks.map((network) => [network.name, network]))
  const networkTotals = new Map<string, NetworkTotals>()
  for (const network of sample.networks) {
    const previous = network.warming ? undefined : previousNetworks.get(network.name)
    const total = current.networkTotals.get(network.name)
    networkTotals.set(network.name, {
      rxBytes: (total?.rxBytes ?? 0) + counterDelta(previous?.rx_bytes, network.rx_bytes),
      txBytes: (total?.txBytes ?? 0) + counterDelta(previous?.tx_bytes, network.tx_bytes),
    })
  }
  return {
    ...current,
    status: sample.status,
    message: '',
    sample,
    // Core 时钟回拨后重建趋势，避免将时间更早的采样连到旧曲线上。
    history: previousTime !== undefined && time < previousTime ? [point] : [...current.history, point].slice(-historyLimit),
    networkTotals,
  }
}

function counterDelta(previous: number | undefined, value: number): number {
  if (previous === undefined || !Number.isFinite(previous) || !Number.isFinite(value)) return 0
  return Math.max(0, value - previous)
}
