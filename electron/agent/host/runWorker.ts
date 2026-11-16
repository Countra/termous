import { randomUUID } from 'node:crypto'
import type {
  AgentRuntimeRunRef,
  AgentRuntimeWorkerStatus,
} from '#common/contracts'
import { agentRuntimeProtocolVersion } from '#common/contracts'
import type {
  AgentCoreRuntimePort,
  AgentRuntimeFailureCategory,
} from '../contracts/supervisorCore.ts'
import {
  isAgentWorkerOutboundMessage,
  type AgentWorkerSteerAckMessage,
} from '../contracts/protocol.ts'
import type { AgentWorkerProcess } from '../contracts/workerProcess.ts'
import type { AgentSkillBundleSnapshot } from '../contracts/skillBundle.ts'
import { WorkerStartupDeadline } from './workerStartupDeadline.ts'
import { imageMaterializationBudget } from './imageMaterializationBudget.ts'
import type { IntegrationRuntimePort } from '../contracts/integrationIPC.ts'
import { IntegrationRunRelay } from './integrationRelay.ts'

export interface AgentRunWorkerLogger {
  info(event: string, details?: Record<string, unknown>): void
  error(event: string, details?: Record<string, unknown>): void
}

export interface AgentRunWorkerOptions {
  integrations?: IntegrationRuntimePort
  process: AgentWorkerProcess
  request: AgentRuntimeRunRef
  executionID: string
  sessionID: string
  coreInstanceID: string
  coreBaseURL: string
  skills: AgentSkillBundleSnapshot
  supervisorInstanceID: string
  core: Pick<AgentCoreRuntimePort, 'issueRuntimeTicket'>
  logger?: AgentRunWorkerLogger
  enqueue: <T>(operation: () => Promise<T>) => Promise<T>
  reportFailure: (category: AgentRuntimeFailureCategory) => Promise<void>
  publish: (status: AgentRuntimeWorkerStatus) => void
  onExited: (worker: AgentRunWorker) => Promise<void> | void
  setTimeout: typeof globalThis.setTimeout
  clearTimeout: typeof globalThis.clearTimeout
  abortGraceMs: number
  killWaitMs: number
  settledExitGraceMs: number
  steerAckTimeoutMs: number
}

export interface AgentRunWorkerSteerResult {
  accepted: boolean
  error_code?: string
}

interface PendingSteerAck {
  timer: ReturnType<typeof setTimeout>
  resolve: (result: AgentRunWorkerSteerResult) => void
}

export class AgentRunWorker {
  private readonly integrations?: IntegrationRunRelay
  readonly executionID: string
  readonly sessionID: string
  readonly runID: string
  readonly generation: number
  private readonly process: AgentWorkerProcess
  private readonly coreInstanceID: string
  private readonly coreBaseURL: string
  private readonly supervisorInstanceID: string
  private readonly skills: AgentSkillBundleSnapshot
  private readonly core: Pick<AgentCoreRuntimePort, 'issueRuntimeTicket'>
  private readonly logger?: AgentRunWorkerLogger
  private readonly enqueue: AgentRunWorkerOptions['enqueue']
  private readonly reportFailure: AgentRunWorkerOptions['reportFailure']
  private readonly publish: AgentRunWorkerOptions['publish']
  private readonly onExited: AgentRunWorkerOptions['onExited']
  private readonly setTimeoutImplementation: typeof globalThis.setTimeout
  private readonly clearTimeoutImplementation: typeof globalThis.clearTimeout
  private readonly abortGraceMs: number
  private readonly killWaitMs: number
  private readonly settledExitGraceMs: number
  private readonly steerAckTimeoutMs: number
  private readonly exitPromise: Promise<number>
  private resolveExit: (code: number) => void = () => undefined
  private readonly disposers: Array<() => void> = []
  private bootstrapRequested = false
  private runtimeStarted = false
  private settled = false
  private stopping = false
  private abortSent = false
  private abortDeadlineTimer: ReturnType<typeof setTimeout> | null = null
  private forcedStopKillSent = false
  private stopPromise: Promise<void> | null = null
  private failureReported = false
  private exited = false
  private exitHandled = false
  private exitCode = 0
  private exitGuardTimer: ReturnType<typeof setTimeout> | null = null
  private readonly pendingSteerAcks = new Map<string, PendingSteerAck>()
  private readonly startupDeadline: WorkerStartupDeadline

  constructor(options: AgentRunWorkerOptions) {
    this.executionID = options.executionID
    this.sessionID = options.sessionID
    this.process = options.process
    this.runID = options.request.run_id
    this.generation = options.request.generation
    if (options.integrations) this.integrations = new IntegrationRunRelay(options.integrations,
      { run_id: this.runID, generation: this.generation, session_id: this.sessionID }, message => this.process.postMessage(message))
    this.coreInstanceID = options.coreInstanceID
    this.coreBaseURL = options.coreBaseURL
    this.supervisorInstanceID = options.supervisorInstanceID
    this.skills = options.skills
    this.core = options.core
    this.logger = options.logger
    this.enqueue = options.enqueue
    this.reportFailure = options.reportFailure
    this.publish = options.publish
    this.onExited = options.onExited
    this.setTimeoutImplementation = options.setTimeout
    this.clearTimeoutImplementation = options.clearTimeout
    this.abortGraceMs = options.abortGraceMs
    this.killWaitMs = options.killWaitMs
    this.settledExitGraceMs = options.settledExitGraceMs
    this.steerAckTimeoutMs = options.steerAckTimeoutMs
    this.startupDeadline = new WorkerStartupDeadline((stage, errorCode) => {
      if (this.stopping || this.exited) return
      // 先阻止迟到 Ticket 发送，再通过既有串行队列报告失败和回收进程。
      this.stopping = true
      this.logger?.error('agent-worker-startup-timeout', {
        run_id: this.runID, generation: this.generation, stage, error_code: errorCode,
      })
      void this.enqueue(async () => {
        if (!this.settled) await this.failLaunch(errorCode)
      })
    }, options.setTimeout, options.clearTimeout)
    this.exitPromise = new Promise<number>((resolve) => {
      this.resolveExit = resolve
    })
  }

  matches(request: AgentRuntimeRunRef) {
    return this.runID === request.run_id && this.generation === request.generation
  }

  isStopping() {
    return this.stopping
  }

  observe() {
    this.startupDeadline.observe()
    this.disposers.push(this.process.onMessage((message) => {
      if (this.integrations?.handle(message)) return
      if (isAgentWorkerOutboundMessage(message) && message.run_id === this.runID
        && message.generation === this.generation && message.type === 'started') {
        this.startupDeadline.complete()
      }
      if (isCurrentSteerAckMessage(message, this.runID, this.generation)) {
        this.acceptSteerAck(message)
        return
      }
      if (isCurrentSettledMessage(message, this.runID, this.generation)) {
        this.acceptSettled()
        return
      }
      void this.enqueue(() => this.handleMessage(message))
    }))
    this.disposers.push(this.process.onExit((code) => {
      this.integrations?.close()
      if (!this.exited) {
        this.exited = true
        this.startupDeadline.complete()
        this.exitCode = code
        this.clearAbortDeadline()
        this.resolveExit(code)
      }
      void this.enqueue(() => this.finalizeExit())
    }))
    this.disposers.push(this.process.onSpawn(() => {
      if (this.startupDeadline.spawned()) void this.enqueue(() => this.bootstrap())
    }))
  }

  steer(message: string, requestID?: string): Promise<AgentRunWorkerSteerResult> {
    if (!this.runtimeStarted || this.settled || this.stopping) {
      return Promise.resolve({ accepted: false, error_code: 'AGENT_RUNTIME_RUN_NOT_ACTIVE' })
    }
    const clientRequestID = requestID ?? `agsr_${randomUUID()}`
    if (this.pendingSteerAcks.has(clientRequestID)) return Promise.resolve({ accepted: false, error_code: 'AGENT_RUNTIME_STEER_PENDING' })
    return new Promise<AgentRunWorkerSteerResult>((resolve) => {
      const timer = this.setTimeoutImplementation(() => {
        this.resolveSteerAck(clientRequestID, {
          accepted: false,
          error_code: 'AGENT_RUNTIME_STEER_ACK_TIMEOUT',
        })
      }, this.steerAckTimeoutMs)
      if (typeof timer === 'object' && 'unref' in timer) timer.unref()
      this.pendingSteerAcks.set(clientRequestID, { timer, resolve })
      try {
        this.process.postMessage({
          type: 'steer',
          run_id: this.runID,
          generation: this.generation,
          client_request_id: clientRequestID,
          message,
        })
      } catch {
        this.resolveSteerAck(clientRequestID, {
          accepted: false,
          error_code: 'AGENT_RUNTIME_WORKER_UNAVAILABLE',
        })
      }
    })
  }

  requestStop() {
    this.integrations?.close()
    this.stopping = true
    this.startupDeadline.complete()
    this.rejectPendingSteerAcks('AGENT_RUNTIME_RUN_NOT_ACTIVE')
    this.clearExitGuard()
    this.publishStatus('stopping')
    if (this.abortSent) {
      return
    }
    this.abortSent = true
    try {
      this.process.postMessage({
        type: 'abort',
        run_id: this.runID,
        generation: this.generation,
      })
    } catch {
      // 进程可能恰好退出，统一由退出信号或后续强制回收路径收口。
    }
    this.scheduleAbortDeadline()
  }

  async stop(shutdown: boolean) {
    this.requestStop()
    if (!this.stopPromise) {
      this.stopPromise = this.finishStop(shutdown)
    }
    await this.stopPromise
  }

  private async finishStop(shutdown: boolean) {
    if (await this.waitForExit(this.abortGraceMs)) {
      await this.finalizeExit()
      return
    }
    this.clearAbortDeadline()
    this.forceKillForStop()
    if (!this.settled && !this.failureReported) {
      this.failureReported = true
      await this.reportFailure('forced_stop')
    }
    if (await this.waitForExit(this.killWaitMs)) {
      await this.finalizeExit()
      return
    }
    this.logger?.error('agent-worker-termination-timeout', {
      run_id: this.runID,
      generation: this.generation,
      shutdown,
    })
    this.publishStatus('stopping', 'AGENT_RUNTIME_WORKER_TERMINATION_TIMEOUT')
  }

  async failLaunch(errorCode: string) {
    this.stopping = true
    this.startupDeadline.complete()
    this.rejectPendingSteerAcks('AGENT_RUNTIME_WORKER_UNAVAILABLE')
    if (!this.failureReported) {
      this.failureReported = true
      await this.reportFailure('launch_failed')
    }
    if (this.exited) {
      await this.finalizeExit()
      return
    }
    this.publishStatus('stopping', errorCode)
    this.kill()
    if (await this.waitForExit(this.killWaitMs)) {
      await this.finalizeExit()
      return
    }
    this.publishStatus('stopping', 'AGENT_RUNTIME_WORKER_TERMINATION_TIMEOUT')
  }

  private async bootstrap() {
    if (this.stopping || this.bootstrapRequested) {
      return
    }
    this.bootstrapRequested = true
    try {
      const ticket = await this.core.issueRuntimeTicket(
        this.supervisorInstanceID,
        this.runID,
        this.generation,
        this.executionID,
      )
      if (this.stopping) {
        return
      }
      if (ticket.core_instance_id !== this.coreInstanceID) {
        throw new Error('AGENT_RUNTIME_CORE_INSTANCE_CHANGED')
      }
      this.process.postMessage({
        type: 'start',
        protocol_version: agentRuntimeProtocolVersion,
        core_base_url: this.coreBaseURL,
        ticket: ticket.ticket,
        run_id: this.runID,
        generation: this.generation,
        skills: this.skills,
        ...(this.integrations ? { integrations_version: 3 } : {}),
      })
    } catch (error) {
      await this.failLaunch(stableAgentRuntimeErrorCode(error, 'AGENT_RUNTIME_LAUNCH_FAILED'))
    }
  }

  private async handleMessage(message: unknown) {
    if (!isAgentWorkerOutboundMessage(message)
      || message.run_id !== this.runID
      || message.generation !== this.generation) {
      return
    }
    if (message.type === 'started') {
      if (!this.settled && !this.stopping) {
        this.runtimeStarted = true
        this.publishStatus('running')
      }
      return
    }
    if (message.type === 'image_budget') {
      if (message.action === 'release') imageMaterializationBudget.release(this.executionID, message.request_id)
      else if (!this.stopping && !this.settled) {
        const reject = () => {
          try { this.process.postMessage({ type: 'image_budget_rejected', run_id: this.runID, generation: this.generation, request_id: message.request_id }) }
          catch { this.requestStop() }
        }
        try {
          imageMaterializationBudget.acquire({ owner: this.executionID, id: message.request_id, bytes: message.bytes, reject,
            grant: () => this.process.postMessage({ type: 'image_budget_granted', run_id: this.runID, generation: this.generation, request_id: message.request_id }) })
        } catch { reject() }
      }
      return
    }
    if (message.type === 'settled') {
      this.acceptSettled()
      return
    }
    if (message.type === 'steer_ack') {
      return
    }
    if (this.settled || this.failureReported) {
      return
    }
    const category = this.stopping
      ? 'forced_stop'
      : message.category === 'bootstrap_failed' ? 'launch_failed' : 'worker_crash'
    this.failureReported = true
    if (message.category === 'bootstrap_failed') {
      this.logger?.error('agent-worker-bootstrap-failed', {
        run_id: this.runID,
        generation: this.generation,
        error_code: message.error_code ?? 'AGENT_RUNTIME_BOOTSTRAP_FAILED',
      })
    }
    this.stopping = true
    this.startupDeadline.complete()
    this.rejectPendingSteerAcks('AGENT_RUNTIME_WORKER_UNAVAILABLE')
    this.publishStatus(
      'stopping',
      message.category === 'bootstrap_failed'
        ? 'AGENT_RUNTIME_LAUNCH_FAILED'
        : 'AGENT_RUNTIME_WORKER_FAILED',
    )
    await this.reportFailure(category)
    this.scheduleExitGuard()
  }

  private async finalizeExit() {
    if (!this.exited || this.exitHandled) {
      return
    }
    this.exitHandled = true
    this.clearAbortDeadline()
    this.clearExitGuard()
    this.rejectPendingSteerAcks('AGENT_RUNTIME_WORKER_UNAVAILABLE')
    this.dispose()
    if (!this.settled && !this.failureReported) {
      this.failureReported = true
      await this.reportFailure(
        this.stopping
          ? 'forced_stop'
          : this.runtimeStarted
            ? 'worker_crash'
            : 'launch_failed',
      )
    }
    this.logger?.info('agent-worker-exited', {
      run_id: this.runID,
      generation: this.generation,
      exit_code: this.exitCode,
      expected: this.settled || this.stopping,
    })
    await this.onExited(this)
  }

  private scheduleExitGuard() {
    this.clearExitGuard()
    this.exitGuardTimer = this.setTimeoutImplementation(() => {
      this.exitGuardTimer = null
      void this.enqueue(() => this.forceExitAfterGuard())
    }, this.settledExitGraceMs)
    if (typeof this.exitGuardTimer === 'object' && 'unref' in this.exitGuardTimer) {
      this.exitGuardTimer.unref()
    }
  }

  private acceptSettled() {
    if (this.settled) {
      return
    }
    // settled 表示 Worker 已把终态事件写入 Core；同步记录可避免 stop 等待阻塞消息队列时误报强制终止。
    this.settled = true
    this.stopping = true
    this.startupDeadline.complete()
    this.rejectPendingSteerAcks('AGENT_RUNTIME_RUN_NOT_ACTIVE')
    this.publishStatus('stopping')
    this.scheduleExitGuard()
  }

  private clearExitGuard() {
    if (this.exitGuardTimer !== null) {
      this.clearTimeoutImplementation(this.exitGuardTimer)
      this.exitGuardTimer = null
    }
  }

  private scheduleAbortDeadline() {
    if (this.abortDeadlineTimer !== null || this.exited) {
      return
    }
    this.abortDeadlineTimer = this.setTimeoutImplementation(() => {
      this.abortDeadlineTimer = null
      void this.enforceAbortDeadline()
    }, this.abortGraceMs)
    if (typeof this.abortDeadlineTimer === 'object' && 'unref' in this.abortDeadlineTimer) {
      this.abortDeadlineTimer.unref()
    }
  }

  private clearAbortDeadline() {
    if (this.abortDeadlineTimer === null) {
      return
    }
    this.clearTimeoutImplementation(this.abortDeadlineTimer)
    this.abortDeadlineTimer = null
  }

  private async enforceAbortDeadline() {
    if (this.exited) {
      return
    }
    this.forceKillForStop()
    if (!this.settled && !this.failureReported) {
      this.failureReported = true
      await this.reportFailure('forced_stop')
    }
  }

  private forceKillForStop() {
    if (this.forcedStopKillSent) {
      return
    }
    this.forcedStopKillSent = true
    this.kill()
  }

  private async forceExitAfterGuard() {
    if (this.exited) {
      await this.finalizeExit()
      return
    }
    this.stopping = true
    this.publishStatus('stopping')
    this.kill()
    if (await this.waitForExit(this.killWaitMs)) {
      await this.finalizeExit()
      return
    }
    this.logger?.error('agent-worker-termination-timeout', {
      run_id: this.runID,
      generation: this.generation,
    })
    this.publishStatus('stopping', 'AGENT_RUNTIME_WORKER_TERMINATION_TIMEOUT')
  }

  private publishStatus(
    state: Extract<AgentRuntimeWorkerStatus['state'], 'running' | 'stopping'>,
    errorCode?: string,
  ) {
    this.publish({
      state,
      run_id: this.runID,
      session_id: this.sessionID,
      generation: this.generation,
      ...(errorCode ? { error_code: errorCode } : {}),
    })
  }

  private kill() {
    try {
      return this.process.kill()
    } catch (error) {
      this.logger?.error('agent-worker-kill-failed', {
        run_id: this.runID,
        generation: this.generation,
        error_name: error instanceof Error ? error.name : 'UnknownError',
      })
      return false
    }
  }

  private waitForExit(timeoutMs: number) {
    return waitFor(
      this.exitPromise,
      timeoutMs,
      this.setTimeoutImplementation,
      this.clearTimeoutImplementation,
    )
  }

  private acceptSteerAck(
    message: AgentWorkerSteerAckMessage,
  ) {
    this.resolveSteerAck(message.client_request_id, message.accepted
      ? { accepted: true }
      : {
          accepted: false,
          error_code: message.error_code ?? 'AGENT_RUNTIME_STEER_REJECTED',
        })
  }

  private resolveSteerAck(clientRequestID: string, result: AgentRunWorkerSteerResult) {
    const pending = this.pendingSteerAcks.get(clientRequestID)
    if (!pending) return
    this.pendingSteerAcks.delete(clientRequestID)
    this.clearTimeoutImplementation(pending.timer)
    pending.resolve(result)
  }

  private rejectPendingSteerAcks(errorCode: string) {
    for (const clientRequestID of [...this.pendingSteerAcks.keys()]) {
      this.resolveSteerAck(clientRequestID, { accepted: false, error_code: errorCode })
    }
  }

  private dispose() {
    imageMaterializationBudget.release(this.executionID)
    for (const dispose of this.disposers.splice(0)) {
      dispose()
    }
  }
}

function isCurrentSteerAckMessage(
  message: unknown,
  runID: string,
  generation: number,
): message is AgentWorkerSteerAckMessage {
  return isAgentWorkerOutboundMessage(message)
    && message.type === 'steer_ack'
    && message.run_id === runID
    && message.generation === generation
}

function isCurrentSettledMessage(
  message: unknown,
  runID: string,
  generation: number,
) {
  return isAgentWorkerOutboundMessage(message)
    && message.type === 'settled'
    && message.run_id === runID
    && message.generation === generation
}

export function stableAgentRuntimeErrorCode(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code
    if (typeof code === 'string' && validStableErrorCode(code)) {
      return code
    }
  }
  if (error instanceof Error
    && error.message.startsWith('AGENT_')
    && validStableErrorCode(error.message)) {
    return error.message
  }
  return fallback
}

function validStableErrorCode(value: string) {
  return value.length <= 128 && /^[A-Z][A-Z0-9_]+$/.test(value)
}

async function waitFor(
  promise: Promise<unknown>,
  timeoutMs: number,
  setTimeoutImplementation: typeof globalThis.setTimeout,
  clearTimeoutImplementation: typeof globalThis.clearTimeout,
) {
  let timer: ReturnType<typeof setTimeout> | null = null
  try {
    return await Promise.race([
      promise.then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeoutImplementation(() => resolve(false), timeoutMs)
        if (typeof timer === 'object' && 'unref' in timer) {
          timer.unref()
        }
      }),
    ])
  } finally {
    if (timer !== null) {
      clearTimeoutImplementation(timer)
    }
  }
}
