import { decodeCommandEnvironment, type RendererConfig } from '#common/contracts'
import type {
  CommandContextInput,
  CommandEnvironmentPreset,
  CommandEnvironmentValues,
  CommandExecutionContext,
  CommandPresetInput,
  CommandDispatchTask,
  CommandDispatchTaskInput,
} from '#entities/command-dispatch'
import { decodeCommandDispatchTask, decodeCommandDispatchCollection } from '#features/command-dispatch'
import { TermousApiError, TermousApiTransport } from '#shared/api'

interface RequestOptions {
  signal?: AbortSignal
}

interface LatestRequestOptions extends RequestOptions {
  fresh?: boolean
}

const commandDispatchTasksPath = '/api/v1/command-dispatch-tasks'
const presets = '/api/v1/command-environment-presets'
const contexts = '/api/v1/command-execution-contexts'
// 纯浏览器开发环境中按文档隔离，不向持久化存储写入窗口或上下文标识。
const browserWindowId = globalThis.crypto?.randomUUID?.()

function contextSummary(raw: CommandExecutionContext) {
  if (typeof raw?.session_id !== 'string' || !raw.session_id || typeof raw.context_id !== 'string' || !raw.context_id) {
    throw new Error('命令上下文标识无效')
  }
  return { ...decodeCommandEnvironment(raw), session_id: raw.session_id, context_id: raw.context_id }
}

function presetSummary(raw: CommandEnvironmentPreset): CommandEnvironmentPreset {
  const summary = decodeCommandEnvironment(raw)
  if (!summary?.name || !summary.revision || typeof raw?.id !== 'string' || !raw.id
    || typeof raw.ssh_profile_id !== 'string' || !raw.ssh_profile_id
    || (raw.client_ids != null && (!Array.isArray(raw.client_ids) || !raw.client_ids.every(id => typeof id === 'string')))) {
    throw new Error('命令环境预设无效')
  }
  return { ...summary, id: raw.id, ssh_profile_id: raw.ssh_profile_id, name: summary.name, revision: summary.revision, client_ids: raw.client_ids ?? [] }
}

export class CommandDispatchClient extends TermousApiTransport {
  private latestTaskInFlight: Promise<CommandDispatchTask | null> | null = null

  constructor(config: Partial<RendererConfig> = {}) {
    super({ commandWindowId: browserWindowId, ...config })
  }

  async listEnvironmentPresets(sshProfileId: string, options: RequestOptions = {}) {
    const query = new URLSearchParams({ ssh_profile_id: sshProfileId })
    const result = await this.request<{ items: CommandEnvironmentPreset[] }>(presets + '?' + query, { ...options, commandWindow: true })
    const items = result.items.map(presetSummary)
    if (items.some(item => item.ssh_profile_id !== sshProfileId)) throw new Error('命令环境预设与 SSH 配置不匹配')
    return { items }
  }

  async environmentPreset(id: string) {
    const raw = await this.request<CommandEnvironmentPreset & CommandEnvironmentValues>(presets + '/' + encodeURIComponent(id), { commandWindow: true })
    if (raw.id !== id) throw new Error('命令环境预设标识不匹配')
    if (raw.env != null && (typeof raw.env !== 'object' || Array.isArray(raw.env) || Object.values(raw.env).some(value => typeof value !== 'string'))
      || raw.path_entries != null && (!Array.isArray(raw.path_entries) || raw.path_entries.some(value => typeof value !== 'string'))) {
      throw new Error('命令环境预设内容无效')
    }
    return { ...presetSummary(raw), env: raw.env, path_entries: raw.path_entries }
  }

  createEnvironmentPreset(input: CommandPresetInput) {
    return this.request<CommandEnvironmentPreset>(presets, { method: 'POST', body: input, commandWindow: true }).then(presetSummary)
  }

  updateEnvironmentPreset(id: string, input: CommandPresetInput & { expected_revision: number }) {
    return this.request<CommandEnvironmentPreset>(presets + '/' + encodeURIComponent(id), {
      method: 'PUT', body: input, commandWindow: true,
    }).then(presetSummary)
  }

  deleteEnvironmentPreset(id: string, revision: number) {
    return this.request<void>(presets + '/' + encodeURIComponent(id) + '?expected_revision=' + revision, { method: 'DELETE', commandWindow: true })
  }

  createExecutionContext(input: CommandContextInput) {
    return this.request<CommandExecutionContext>(contexts, { method: 'POST', body: input, commandWindow: true }).then(contextSummary)
  }

  executionContext(id: string) {
    return this.request<CommandExecutionContext>(contexts + '/' + encodeURIComponent(id), { commandWindow: true }).then(contextSummary)
  }

  closeExecutionContext(id: string) {
    return this.request<void>(contexts + '/' + encodeURIComponent(id), { method: 'DELETE', commandWindow: true })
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
