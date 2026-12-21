import { desktopStartupCapability, readStartupStatus, startupDecision, type DesktopStartupRetry } from '@termous/remote-protocol/desktop'
import type { RemoteClient } from '#entities/remote-control'

export interface DesktopAttempt {
  client: RemoteClient
  id: string
  generation: bigint
  operationId: string
  engine: string
  deadline?: number
  exclusive?: boolean
  gate?: string
}

// 每次打开只有一次完整自动重挂额度。页面重新渲染、连接换代及首次出画都不能直接补回额度。
export class DesktopRecovery {
  private consumed = false
  private stable?: ReturnType<typeof setTimeout>
  private started = 0
  firstFailure = ''

  begin() {
    this.stop()
    this.consumed = false
    this.firstFailure = ''
    this.started = performance.now()
  }
  get elapsed() { return performance.now() - this.started }
  reserve(code: string, deadline = Infinity) {
    if (this.consumed || deadline <= performance.now() || document.hidden) return false
    this.consumed = true
    this.firstFailure = code
    return true
  }
  observe(viewing: boolean) {
    if (!viewing) this.stop()
    else if (this.consumed && !this.stable) this.stable = setTimeout(() => this.begin(), 15_000)
  }
  stop() {
    clearTimeout(this.stable)
    this.stable = undefined
  }

  // 协议会话换代必须由宿主核实属于原连接的自动恢复，不能据配置名重新加入。
  async successor(previous: DesktopAttempt, generation: bigint, signal: AbortSignal): Promise<DesktopStartupRetry> {
    const { client, operationId, id } = previous
    const deadline = previous.deadline || performance.now() + 60_000
    previous.deadline = deadline
    if (this.consumed || deadline <= performance.now() || !client.connection.capabilities?.includes(desktopStartupCapability)) {
      throw new Error('desktop_generation_stale')
    }
    const status = await readStartupStatus(async () => (await client.desktop({
      action: 'startup_status', previousOperationId: operationId, sessionId: id, connectionGeneration: generation,
    })).startup, deadline, signal)
    signal.throwIfAborted()
    const decision = startupDecision(status, 'desktop_generation_stale')
    if (!decision.retry) throw new Error(decision.code)
    if (previous.exclusive) throw new Error('desktop_vnc_exclusive_confirmation')
    if (!this.reserve(decision.code, deadline)) throw new Error('desktop_generation_stale')
    return { operationId, attachmentId: status?.attachmentId, deadline, fallback: false }
  }
}
