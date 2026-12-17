import { retireWebSocket } from '#shared/websocket'
import type { MonitorSnapshot, MonitorStatus } from '../model/types.ts'

export interface MonitorControl {
  interval_seconds: number
  paused: boolean
}

type MonitorMessage = (
  | { type: 'status' | 'error'; status?: MonitorStatus; message?: string; code?: string }
  | { type: 'sample'; sample?: MonitorSnapshot }
  | { type: 'pong' }
) & { control?: MonitorControl }

export interface MonitorListener {
  open(): void
  message(event: MonitorMessage): void
  close(): void
}

export interface MonitorSubscription {
  send(command: { type: 'pause' | 'resume' } | { type: 'configure'; interval_seconds: number }): void
  close(): void
}

export function subscribeMonitorSocket(url: string, listener: MonitorListener): MonitorSubscription {
  const socket = new WebSocket(url)
  const lifecycle = new AbortController()
  const { signal } = lifecycle
  socket.addEventListener('open', () => listener.open(), { signal, once: true })
  socket.addEventListener('close', () => {
    lifecycle.abort()
    listener.close()
  }, { signal, once: true })
  socket.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return
    let message: MonitorMessage
    try {
      message = JSON.parse(data)
    } catch {
      return
    }
    if (!message || !['status', 'error', 'sample', 'pong'].includes(message.type)) return
    const control = message.control
    if (control !== undefined && (!control || typeof control.paused !== 'boolean' ||
        !Number.isSafeInteger(control.interval_seconds) || control.interval_seconds <= 0)) return
    listener.message(message)
  }, { signal })
  return {
    send(command) {
      if (!signal.aborted && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(command))
    },
    close() {
      if (signal.aborted) return
      // 建连中的连接要等 open 后才能关闭，业务回调应在退订时立即解除。
      lifecycle.abort()
      retireWebSocket(socket)
    },
  }
}
