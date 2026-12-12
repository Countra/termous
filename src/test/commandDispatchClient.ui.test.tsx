import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRuntimeGatewaysFromConfig } from '#app/data-runtime'

describe('CommandDispatchClient', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('将空最新任务作为正常结果并合并并发恢复请求', async () => {
    let releaseResponse: (() => void) | undefined
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      releaseResponse = () => resolve(new Response(null, { status: 204 }))
    }))
    vi.stubGlobal('fetch', fetchMock)
    const client = createRuntimeGatewaysFromConfig({
      apiBaseUrl: 'http://127.0.0.1:18131',
      apiToken: 'test-token',
    }).commandDispatch
    const firstController = new AbortController()
    const first = client.latestTask({ signal: firstController.signal })
    const second = client.latestTask()
    firstController.abort()
    releaseResponse?.()

    await expect(first).rejects.toMatchObject({ code: 'REQUEST_ABORTED' })
    await expect(second).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('权威确认可以绕过仍在途的启动恢复请求', async () => {
    let releaseInitial: (() => void) | undefined
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => {
        releaseInitial = () => resolve(new Response(null, { status: 204 }))
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = createRuntimeGatewaysFromConfig({
      apiBaseUrl: 'http://127.0.0.1:18131',
      apiToken: 'test-token',
    }).commandDispatch

    const initial = client.latestTask()
    await expect(client.latestTask({ fresh: true })).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    releaseInitial?.()
    await expect(initial).resolves.toBeNull()
  })

  it('预设列表和临时上下文只返回摘要，窗口所有者随创建、派发、回执核对和关闭请求传递', async () => {
    const raw = { id: 'preset', ssh_profile_id: 'profile', name: 'build', revision: 1, env: { DATA: 'private' }, path_entries: ['/private'] }
    const fetcher = vi.fn()
      .mockResolvedValueOnce(Response.json({ items: [raw] }))
      .mockResolvedValueOnce(Response.json({ ...raw, session_id: 'ssh', context_id: 'ctx' }))
      .mockResolvedValueOnce(Response.json({ error: { code: 'INVALID', message: 'fixture' } }, { status: 400 }))
      .mockResolvedValueOnce(Response.json({ error: { code: 'MISSING', message: 'fixture' } }, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetcher)
    const client = createRuntimeGatewaysFromConfig({ commandWindowId: 'owner' }).commandDispatch
    const presets = await client.listEnvironmentPresets('profile')
    const context = await client.createExecutionContext({ session_id: 'ssh', client_request_id: 'one', preset_id: 'preset', expected_revision: 1 })
    expect(JSON.stringify({ presets, context })).not.toContain('private')
    const input = { scope: 'current' as const, client_request_id: 'two', command: 'pwd', target_session_ids: ['ssh'],
      execution_mode: 'isolated' as const, context_id: 'ctx' }
    await expect(client.createTask(input)).rejects.toMatchObject({ status: 400 })
    await expect(client.lookupTask(input)).rejects.toMatchObject({ status: 404 })
    await client.closeExecutionContext('ctx')
    expect(fetcher.mock.calls[3]![0].pathname).toBe('/api/v1/command-dispatch-tasks/lookup')
    expect(JSON.parse(fetcher.mock.calls[2]![1].body)).toEqual(input)
    expect(fetcher.mock.calls[2]![1].body).toBe(fetcher.mock.calls[3]![1].body)
    for (const [, request] of fetcher.mock.calls) expect(request.headers['X-Termous-Window-ID']).toBe('owner')
  })

  it('未指定执行环境的手动命令沿用旧版请求体和跨域请求头', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ error: { code: 'TEST', message: 'test' } }, { status: 400 }))
    vi.stubGlobal('fetch', fetcher)
    const client = createRuntimeGatewaysFromConfig({ commandWindowId: 'owner' }).commandDispatch
    const input = { scope: 'current' as const, client_request_id: 'one', command: 'pwd', target_session_ids: ['ssh'] }
    await expect(client.createTask(input)).rejects.toMatchObject({ status: 400 })
    const request = fetcher.mock.calls[0]![1]
    expect(request.headers).not.toHaveProperty('X-Termous-Window-ID')
    expect(JSON.parse(request.body)).toEqual(input)
  })

  it('全局任务流复用动态 Core 地址并跨任务保持连接', () => {
    const client = createRuntimeGatewaysFromConfig({
      apiBaseUrl: 'http://127.0.0.1:49217',
      apiToken: 'renderer-token',
    }).commandDispatch

    expect(client.latestTasksEventsUrl()).toBe(
      'ws://127.0.0.1:49217/api/v1/command-dispatch-tasks/events?token=renderer-token',
    )
  })

  it('任务和输出订阅保留已编码的标识及续传游标', () => {
    const client = createRuntimeGatewaysFromConfig({
      apiBaseUrl: 'https://core.example.test',
      apiToken: 'test-token',
    }).commandDispatch
    const task = new URL(client.taskEventsUrl('task/id?name'))
    expect(task.protocol).toBe('wss:')
    expect(task.pathname).toBe('/api/v1/command-dispatch-tasks/task%2Fid%3Fname/events')
    expect(task.searchParams.get('token')).toBe('test-token')

    const output = new URL(client.targetOutputUrl('task/id', 'session/id', {
      streamEpoch: 'epoch &+=', lastOffset: '123',
    }))
    expect(output.pathname).toBe('/api/v1/command-dispatch-tasks/task%2Fid/targets/session%2Fid/output')
    expect(output.searchParams.get('token')).toBe('test-token')
    expect(output.searchParams.get('stream_epoch')).toBe('epoch &+=')
    expect(output.searchParams.get('last_offset')).toBe('123')
  })
})
