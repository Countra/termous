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

  it('命令台目录按会话核对配置，剔除私有数据并拒绝跨配置结果', async () => {
    const link = { id: 'binding', revision: 1, ssh_profile_id: 'a' }
    const raw = { id: 'tpl', revision: 3, name: 'Build', platforms: ['linux'], bindings: [link],
      env: { NAME: 'private' }, path_entries: ['/private'] }
    const catalog = { templates: [raw], presets: [], route_tokens: { a: 'route' } }
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(catalog))
      .mockResolvedValueOnce(Response.json({ items: [{ ...raw, session_id: 's', context_id: 'ctx', preset_id: 'binding' }] }))
      .mockResolvedValueOnce(Response.json(catalog))
    vi.stubGlobal('fetch', fetcher)
    const client = createRuntimeGatewaysFromConfig({ commandWindowId: 'owner' }).commandDispatch
    const result = await client.environmentCatalog(['a', 'a'], { sessionIds: ['s', 's2'] })
    const contexts = await client.createExecutionContexts([{ session_id: 's', client_request_id: 'r', preset_id: 'binding', expected_revision: 1 }])
    expect(result.templates[0]?.bindings).toEqual([link])
    expect(JSON.stringify({ result, contexts })).not.toContain('private')
    expect(fetcher.mock.calls[0]![0].searchParams.getAll('ssh_profile_id')).toEqual(['a'])
    expect(fetcher.mock.calls[0]![0].searchParams.getAll('session_id')).toEqual(['s', 's2'])
    expect(fetcher.mock.calls[1]![0].pathname).toBe('/api/v1/command-execution-contexts/batch')
    await expect(client.environmentCatalog(['b'])).rejects.toThrow('SSH 配置不匹配')
    for (const [, request] of fetcher.mock.calls) expect(request.headers['X-Termous-Window-ID']).toBe('owner')
  })

  it('关联回执必须匹配确认的模板版本和目标，拒绝重复或未生效的关联', async () => {
    const added = { id: 'new', ssh_profile_id: 'a', revision: 1 }
    const removed = { id: 'old', ssh_profile_id: 'b', revision: 2 }
    const receipt = { revision: 3, impact_token: 'next', items: [added] }
    const input = { expected_revision: 3, impact_token: 'before', add: ['a'], remove: ['old'], route_tokens: { a: 'route' } }
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    const client = createRuntimeGatewaysFromConfig({ commandWindowId: 'owner' }).commandDispatch
    const changed = vi.fn()
    const unsubscribe = client.subscribeEnvironmentChanges?.(changed)
    for (const invalid of [
      { ...receipt, revision: 4 }, { ...receipt, items: [] }, { ...receipt, items: [added, removed] },
      { ...receipt, items: [added, { ...added, id: 'another' }] },
      { ...receipt, items: [added, { ...added, ssh_profile_id: 'c' }] },
      { ...receipt, items: [{ ...added, route_changed: true }] },
    ]) {
      fetcher.mockResolvedValueOnce(Response.json(invalid))
      await expect(client.changeTemplateBindings('tpl', input)).rejects.toThrow('关联')
    }
    expect(changed).not.toHaveBeenCalled()
    fetcher.mockResolvedValueOnce(Response.json(receipt))
    await expect(client.changeTemplateBindings('tpl', input)).resolves.toEqual(receipt)
    expect(changed).toHaveBeenCalledTimes(1)
    unsubscribe?.()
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
