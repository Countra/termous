// 同一网关的目录、命令台和 Agent 选择器共享连接。首条快照也触发核对，补齐断线期间的变更。
export class CommandEnvironmentEvents {
  private readonly listeners = new Set<() => void>()
  private socket?: WebSocket
  private retry?: ReturnType<typeof setTimeout>
  private refresh?: ReturnType<typeof setTimeout>
  private delay = 1000

  constructor(private readonly url: () => string) {}

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    if (!this.socket && !this.retry) this.connect()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size) return
      clearTimeout(this.retry)
      clearTimeout(this.refresh)
      this.retry = this.refresh = undefined
      this.delay = 1000
      const socket = this.socket
      this.socket = undefined
      socket?.close()
    }
  }

  notify() {
    clearTimeout(this.refresh)
    this.refresh = undefined
    for (const listener of this.listeners) listener()
  }

  private reconnect() {
    if (this.retry || !this.listeners.size) return
    this.retry = setTimeout(() => {
      this.retry = undefined
      this.connect()
    }, this.delay)
    this.delay = Math.min(this.delay * 2, 30000)
  }

  private connect() {
    let socket: WebSocket
    try { socket = new WebSocket(this.url()) }
    catch { this.reconnect(); return }
    this.socket = socket
    let instance = ''
    let revision = -1
    socket.onmessage = event => {
      if (socket !== this.socket) return
      let data
      try { data = JSON.parse(event.data) as { instance_id: string; revision: number } | null }
      catch { socket.close(); return }
      if (!data || typeof data.instance_id !== 'string' || !data.instance_id ||
        !Number.isSafeInteger(data.revision) || data.revision < 0) {
        socket.close()
        return
      }
      this.delay = 1000
      if (data.instance_id === instance && data.revision <= revision) return
      instance = data.instance_id
      revision = data.revision
      if (!this.refresh) this.refresh = setTimeout(() => this.notify(), 80)
    }
    socket.onerror = () => socket.close()
    socket.onclose = () => {
      if (socket !== this.socket) return
      this.socket = undefined
      this.reconnect()
    }
  }
}
