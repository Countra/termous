import type { RendererConfig } from '#common/contracts'
import type { CommandDispatchTask, CommandDispatchTaskInput } from '#entities/command-dispatch'
import { decodeCommandDispatchTask, decodeCommandDispatchCollection } from '#features/command-dispatch'
import { TermousApiError } from '#shared/api'
import { CommandEnvironmentClient } from './commandEnvironmentClient'

interface RequestOptions {
  signal?: AbortSignal
}

interface LatestRequestOptions extends RequestOptions {
  fresh?: boolean
}

const commandDispatchTasksPath = '/api/v1/command-dispatch-tasks'
// 纯浏览器开发环境中按文档隔离，不向持久化存储写入窗口或上下文标识。
const browserWindowId = globalThis.crypto?.randomUUID?.()

export class CommandDispatchClient extends CommandEnvironmentClient {
  private latestTaskInFlight: Promise<CommandDispatchTask | null> | null = null

  constructor(config: Partial<RendererConfig> = {}) {
    super({ commandWindowId: browserWindowId, ...config })
  }

  createTask(input: CommandDispatchTaskInput, options: RequestOptions = {}) {
    return this.submitTaskRequest(commandDispatchTasksPath, input, options)
  }

  lookupTask(input: CommandDispatchTaskInput) {
    return this.submitTaskRequest(commandDispatchTasksPath + '/lookup', input, {})
  }

  private submitTaskRequest(path: string, input: CommandDispatchTaskInput, options: RequestOptions) {
    return this.request<unknown>(path, {
      method: 'POST',
      // 普通发送继续使用旧版 Core 已允许的请求头，只有绑定临时环境时才需要窗口身份。
      commandWindow: !!(input.context_id || input.target_contexts?.length),
      body: {
        client_request_id: input.client_request_id,
        scope: input.scope,
        command: input.command,
        target_session_ids: [...input.target_session_ids],
        execution_mode: input.execution_mode,
        context_id: input.context_id,
        target_contexts: input.target_contexts?.map(({ session_id, context_id }) => ({ session_id, context_id })),
      },
      signal: options.signal,
      timeoutMs: 20_000,
    }).then(decodeCommandDispatchTask)
  }

  tasks(options: RequestOptions & { clientRequestId?: string } = {}) {
    const query = new URLSearchParams()
    if (options.clientRequestId !== undefined) query.set('client_request_id', options.clientRequestId)
    return this.request<unknown>(`${commandDispatchTasksPath}?${query}`, { signal: options.signal }).then(decodeCommandDispatchCollection)
  }

  tasksEventsUrl() { return this.websocketUrl(`${commandDispatchTasksPath}/events?view=collection`) }

  latestTask(options: LatestRequestOptions = {}) {
    if (options.fresh) {
      return waitForCommandDispatchRequest(this.fetchLatestTask(), options.signal)
    }
    if (!this.latestTaskInFlight) {
      const request = this.fetchLatestTask()
      this.latestTaskInFlight = request
      void request.then(
        () => this.clearLatestTaskRequest(request),
        () => this.clearLatestTaskRequest(request),
      )
    }
    return waitForCommandDispatchRequest(this.latestTaskInFlight, options.signal)
  }

  private async fetchLatestTask() {
    try {
      const value = await this.request<unknown | undefined>(`${commandDispatchTasksPath}/latest`)
      if (value === undefined) return null
      return decodeCommandDispatchTask(value)
    } catch (error) {
      // 兼容尚未升级到 204 空响应的旧 Core。
      if (error instanceof TermousApiError && error.status === 404) {
        return null
      }
      throw error
    }
  }

  private clearLatestTaskRequest(request: Promise<CommandDispatchTask | null>) {
    if (this.latestTaskInFlight === request) {
      this.latestTaskInFlight = null
    }
  }

  task(taskId: string, options: RequestOptions = {}) {
    return this.request<unknown>(`${commandDispatchTasksPath}/${encodeURIComponent(taskId)}`, {
      signal: options.signal,
    }).then(decodeCommandDispatchTask)
  }

  interruptTask(taskId: string, options: RequestOptions = {}) {
    return this.request<unknown>(
      `${commandDispatchTasksPath}/${encodeURIComponent(taskId)}/interrupt`,
      { method: 'POST', signal: options.signal },
    ).then(decodeCommandDispatchTask)
  }

  interruptTarget(taskId: string, sessionId: string, options: RequestOptions = {}) {
    return this.request<unknown>(
      `${commandDispatchTasksPath}/${encodeURIComponent(taskId)}/targets/${encodeURIComponent(sessionId)}/interrupt`,
      { method: 'POST', signal: options.signal },
    ).then(decodeCommandDispatchTask)
  }

  taskEventsUrl(taskId: string) {
    return this.websocketUrl(
      `${commandDispatchTasksPath}/${encodeURIComponent(taskId)}/events`,
    )
  }

  latestTasksEventsUrl() {
    return this.websocketUrl(`${commandDispatchTasksPath}/events`)
  }

  targetOutputUrl(
    taskId: string,
    sessionId: string,
    cursor?: { streamEpoch: string; lastOffset: string },
  ) {
    const url = new URL(this.websocketUrl(
      `${commandDispatchTasksPath}/${encodeURIComponent(taskId)}/targets/${encodeURIComponent(sessionId)}/output`,
    ))
    if (cursor) {
      url.searchParams.set('stream_epoch', cursor.streamEpoch)
      url.searchParams.set('last_offset', cursor.lastOffset)
    }
    return url.toString()
  }
}

function waitForCommandDispatchRequest<T>(request: Promise<T>, signal?: AbortSignal) {
  if (!signal) return request
  if (signal.aborted) {
    return Promise.reject(commandDispatchAbortError())
  }
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(commandDispatchAbortError())
    signal.addEventListener('abort', abort, { once: true })
    void request.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', abort)
    })
  })
}

function commandDispatchAbortError() {
  return new TermousApiError('请求已取消', 'REQUEST_ABORTED', 0)
}
