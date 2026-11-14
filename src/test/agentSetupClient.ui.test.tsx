import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SettingsSnapshot } from '#common/contracts'
import { createRuntimeGatewaysFromConfig } from '#app/data-runtime'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigProvider } from 'antd'
import { AgentSettingsPanel, type AgentSetupGateway } from '#features/agent-setup'
import { useAgentSetupState } from '../pages/agent/model/host/useAgentSetupState.ts'

vi.mock('react-i18next', async (importOriginal) => ({
  ...await importOriginal<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: (key: string) => key }),
}))

describe('AgentSetupClient', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('设置弹窗保存后同步持续激活的问答区，不因缺少数据库时间字段误报失败', async () => {
    let snapshot = settingsSnapshot(2)
    const writes: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: URL, init: RequestInit) => {
      if (url.pathname === '/api/v1/settings/agent' && init.method === 'PATCH') {
        const body = JSON.parse(String(init.body))
        writes.push(body)
        expect(body.expected_revision).toBe(snapshot.revision)
        snapshot = { ...snapshot, revision: snapshot.revision + 1, value: { ...snapshot.value, ...body.patch } }
        return jsonResponse(snapshot)
      }
      if (url.pathname === '/api/v1/agent/readiness') {
        return jsonResponse({ ...readinessFixture(), settings: {
          ...snapshot.value, revision: snapshot.revision,
          created_at: '2026-08-28T00:00:00Z', updated_at: '2026-08-28T00:00:01Z',
        } })
      }
      if (url.pathname === '/api/v1/agent/model-providers') return jsonResponse({ items: [providerFixture(1)] })
      if (url.pathname === '/api/v1/agent/models') return jsonResponse({ items: [modelFixture(1)] })
      throw new Error(`未预期的测试请求：${url.pathname}`)
    }))
    const client = createRuntimeGatewaysFromConfig({ apiBaseUrl: 'http://127.0.0.1:8122', apiToken: 'fixture-token' }).agentSetup
    const observer = observeSetup(client)
    render(<ConfigProvider><AgentSettingsPanel gateway={client} /></ConfigProvider>)
    const threshold = await screen.findByRole('spinbutton', { name: 'settings.agent.compaction.threshold' })
    fireEvent.change(threshold, { target: { value: '85' } })
    const save = screen.getByRole('button', { name: 'app.save' })
    await waitFor(() => expect(save).toBeEnabled())
    await userEvent.setup().click(save)
    await waitFor(() => expect(writes).toHaveLength(1))
    await screen.findByText('settings.editor.saved')
    expect(screen.queryByText('settings.agent.configuration.saveFailed')).not.toBeInTheDocument()
    expect(threshold).toHaveValue('85')
    expect(snapshot.revision).toBe(3)
    await waitFor(() => expect(observer.result.current.readiness?.settings.context_compaction_threshold_percent).toBe(85))
    expect(observer.result.current.activeSetupReady).toBe(true)
  })

  it('模型目录与 Provider 修改同步到问答区，不依赖通用设置 revision', async () => {
    let provider = providerFixture(1)
    let models: (ReturnType<typeof modelFixture> & { removed_at?: string })[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: URL, init: RequestInit) => {
      if (url.pathname === '/api/v1/agent/readiness') return jsonResponse(readinessFixture())
      if (url.pathname === '/api/v1/agent/model-providers' && init.method === 'GET') return jsonResponse({ items: [provider] })
      if (url.pathname === '/api/v1/agent/models') return jsonResponse({ items: models })
      if (url.pathname === '/api/v1/agent/model-providers/apv-1/models' && init.method === 'POST') {
        models = [modelFixture(1)]
        provider = { ...provider, revision: 2 }
        return jsonResponse({ model: models[0], provider_revision: 2 })
      }
      if (url.pathname === '/api/v1/agent/models/apm-1' && init.method === 'PATCH') {
        models = [{ ...models[0]!, display_name: 'Updated model', revision: 2 }]
        return jsonResponse(models[0])
      }
      if (url.pathname === '/api/v1/agent/models/apm-1' && init.method === 'DELETE') {
        models = [{ ...models[0]!, removed_at: '2026-08-28T00:01:00Z', revision: 3 }]
        return new Response(null, { status: 204 })
      }
      if (url.pathname === '/api/v1/agent/model-providers/apv-1' && init.method === 'PATCH') {
        provider = { ...provider, enabled: false, revision: 3 }
        return jsonResponse(provider)
      }
      throw new Error(`未预期的测试请求：${url.pathname}`)
    }))
    const client = createRuntimeGatewaysFromConfig({ apiBaseUrl: 'http://127.0.0.1:8122', apiToken: 'fixture-token' }).agentSetup
    const observer = observeSetup(client)
    await waitFor(() => expect(observer.result.current.activeSetupReady).toBe(true))
    expect(observer.result.current.models).toEqual([])

    await act(async () => { await client.createModel('apv-1', { remote_model_id: 'gpt-test', ...modelInput(), expected_revision: 1 }) })
    await waitFor(() => expect(observer.result.current.models[0]?.id).toBe('apm-1'))
    await act(async () => { await client.updateModel('apm-1', { ...modelInput(), display_name: 'Updated model', expected_revision: 1 }) })
    await waitFor(() => expect(observer.result.current.models[0]?.display_name).toBe('Updated model'))
    await act(async () => { await client.removeModel('apm-1', 2) })
    await waitFor(() => expect(observer.result.current.models[0]?.removed_at).toBe('2026-08-28T00:01:00Z'))
    await act(async () => { await client.updateModelProvider('apv-1', { ...providerInput(), enabled: false, expected_revision: 2 }) })
    await waitFor(() => expect(observer.result.current.providers[0]?.enabled).toBe(false))
    expect(observer.result.current.readiness?.settings.revision).toBe(2)
  })

  it('订阅只响应 Agent 模块的确认快照变化，解除后不再通知', async () => {
    const gateways = createRuntimeGatewaysFromConfig()
    const changed = vi.fn()
    const unsubscribe = gateways.agentSetup.subscribeChanges(changed)
    gateways.settings.modules.merge(settingsSnapshot(1))
    gateways.settings.modules.merge(settingsSnapshot(1))
    gateways.settings.modules.merge({ id: 'appearance', schema_version: 1, revision: 1, value: { theme: 'dark' }, state: { status: 'applied' } })
    await Promise.resolve()
    expect(changed).toHaveBeenCalledOnce()
    gateways.settings.modules.merge(settingsSnapshot(2))
    await Promise.resolve()
    expect(changed).toHaveBeenCalledTimes(2)
    gateways.settings.modules.merge(settingsSnapshot(3))
    unsubscribe()
    await Promise.resolve()
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('配置请求失败仍通知重新对账，并保留原始错误且不自动重放写入', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: { code: 'AGENT_REVISION_CONFLICT', message: '配置已变更' } }, 409))
    vi.stubGlobal('fetch', fetchMock)
    const client = createRuntimeGatewaysFromConfig().agentSetup
    const changed = vi.fn()
    const unsubscribe = client.subscribeChanges(changed)
    await expect(client.refreshProviderModels('apv-1', 1)).rejects.toMatchObject({ code: 'AGENT_REVISION_CONFLICT', status: 409 })
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(changed).toHaveBeenCalledOnce()
    unsubscribe()
    await expect(client.removeModel('apm-1', 1)).rejects.toMatchObject({ code: 'AGENT_REVISION_CONFLICT' })
    expect(changed).toHaveBeenCalledOnce()
  })

  it('使用固定 Provider/目录路由并完整提交 revision 与风险确认字段', async () => {
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(settingsSnapshot(2)))
      .mockResolvedValueOnce(jsonResponse(settingsSnapshot(3)))
      .mockResolvedValueOnce(jsonResponse(readinessFixture()))
      .mockResolvedValueOnce(jsonResponse({ readiness: readinessFixture() }))
      .mockResolvedValueOnce(jsonResponse(policyFixture(3)))
      .mockResolvedValueOnce(jsonResponse({ items: [providerFixture(1)] }))
      .mockResolvedValueOnce(jsonResponse(providerFixture(1)))
      .mockResolvedValueOnce(jsonResponse(providerFixture(2)))
      .mockResolvedValueOnce(jsonResponse({ status: 'ready', latency_ms: 35, model_count: 1, message: '' }))
      .mockResolvedValueOnce(jsonResponse(providerFixture(3, false, 'ready')))
      .mockResolvedValueOnce(jsonResponse({ items: [modelFixture(1)] }))
      .mockResolvedValueOnce(jsonResponse(modelFixture(1)))
      .mockResolvedValueOnce(jsonResponse({
        model: { ...modelFixture(2), source: 'manual' }, provider_revision: 3,
      }))
      .mockResolvedValueOnce(jsonResponse(modelFixture(2)))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse(modelFixture(3)))
      .mockResolvedValueOnce(jsonResponse({ status: 'ready', latency_ms: 30, model_id: 'gpt-test', message: '' }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const client = createRuntimeGatewaysFromConfig({
      apiBaseUrl: 'http://127.0.0.1:8122', apiToken: 'renderer-token',
    }).agentSetup

    expect(await client.settings()).toMatchObject({ revision: 2, default_model_id: 'apm-1' })
    const saved = await client.updateSettings({
      default_model_id: 'apm-1', default_reasoning_level: 'high',
      global_context_window_tokens: 16_384, global_max_output_tokens: 4_096,
      max_concurrent_runs: 4,
      context_compaction_threshold_percent: 80,
      connect_ssh_profile_on_bind: false,
      show_turn_token_usage: false, expected_revision: 2,
    })
    expect(saved).toMatchObject({ revision: 3, default_model_id: 'apm-1' })
    const readiness = await client.readiness()
    expect({ ...saved, revision: 2 }).toEqual(readiness.settings)
    await client.setup()
    await client.updateMcpPolicy({ approval_bypass: true, sync_scopes: false, expected_revision: 2 })
    await client.modelProviders('cursor/value')
    await client.createModelProvider({ ...providerInput(), api_key: 'secret-value' })
    await client.updateModelProvider('apv/1', {
      ...providerInput(), remove_api_key: true, expected_revision: 1,
    })
    await client.testModelProvider('apv/1', 2)
    await client.refreshProviderModels('apv/1', 2)
    await client.models({ provider_id: 'apv/1', state: 'all', source: 'manual' }, 'model/cursor')
    await client.model('apm/1')
    await client.createModel('apv/1', {
      remote_model_id: 'manual-model', ...modelInput(), expected_revision: 2,
    })
    await client.updateModel('apm/1', { ...modelInput(), expected_revision: 1 })
    await client.removeModel('apm/1', 2)
    await client.restoreModel('apm/1', 2)
    await client.testModel('apm/1', 2)
    await client.deleteModelProvider('apv/1', 5)

    expect(requestAt(fetchMock, 1)).toMatchObject({
      path: '/api/v1/settings/agent', method: 'PATCH',
      body: { expected_revision: 2, patch: {
        default_model_id: 'apm-1', default_reasoning_level: 'high',
        global_context_window_tokens: 16_384, global_max_output_tokens: 4_096,
        max_concurrent_runs: 4,
        context_compaction_threshold_percent: 80,
        connect_ssh_profile_on_bind: false,
        show_turn_token_usage: false,
      } },
    })
    expect(requestAt(fetchMock, 5)).toMatchObject({
      path: '/api/v1/agent/model-providers', search: '?limit=16&cursor=cursor%2Fvalue',
    })
    expect(requestAt(fetchMock, 7)).toMatchObject({
      path: '/api/v1/agent/model-providers/apv%2F1', method: 'PATCH',
      body: { ...providerInput(), remove_api_key: true, expected_revision: 1 },
    })
    expect(requestAt(fetchMock, 8).body).toEqual({ expected_revision: 2 })
    expect(requestAt(fetchMock, 6).body).toEqual({ ...providerInput(), api_key: 'secret-value' })
    expect(requestAt(fetchMock, 9)).toMatchObject({
      path: '/api/v1/agent/model-providers/apv%2F1/models/refresh', method: 'POST',
      body: { expected_revision: 2 },
    })
    expect(requestAt(fetchMock, 10)).toMatchObject({
      path: '/api/v1/agent/models', search: '?limit=100&provider_id=apv%2F1&state=all&source=manual&cursor=model%2Fcursor',
    })
    expect(requestAt(fetchMock, 12)).toMatchObject({
      path: '/api/v1/agent/model-providers/apv%2F1/models', method: 'POST',
      body: { remote_model_id: 'manual-model', ...modelInput(), expected_revision: 2 },
    })
    expect(requestAt(fetchMock, 13)).toMatchObject({
      path: '/api/v1/agent/models/apm%2F1', method: 'PATCH',
      body: { ...modelInput(), expected_revision: 1 },
    })
    expect(requestAt(fetchMock, 14)).toMatchObject({ method: 'DELETE', body: { expected_revision: 2 } })
    expect(requestAt(fetchMock, 15)).toMatchObject({
      path: '/api/v1/agent/models/apm%2F1/restore', method: 'POST', body: { expected_revision: 2 },
    })
    expect(requestAt(fetchMock, 16).body).toEqual({ expected_revision: 2, confirm_potential_cost: true })
    expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 25_000)
    expect(requestAt(fetchMock, 17)).toMatchObject({ method: 'DELETE', body: { expected_revision: 5 } })
  })
})

function requestAt(fetchMock: ReturnType<typeof vi.fn>, index: number) {
  const [url, init] = fetchMock.mock.calls[index] as [URL, RequestInit]
  return {
    path: url.pathname, search: url.search, method: init.method ?? 'GET',
    body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
  }
}

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
}

function observeSetup(setupGateway: AgentSetupGateway) {
  type Context = Parameters<typeof useAgentSetupState>[0]
  const options: Context = {
    setupGateway, enabled: true, active: true, remote: false,
    controller: {
      subscribe: () => () => undefined, getSnapshot: () => ({ selected_session_id: undefined }),
    } as unknown as Context['controller'],
    notificationRef: { current: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } },
    tRef: { current: vi.fn(key => key) as unknown as Context['tRef']['current'] },
  }
  return renderHook(() => useAgentSetupState(options))
}

function settingsFixture(revision: number) {
  return {
    default_model_id: 'apm-1', default_reasoning_level: 'high',
    global_context_window_tokens: 16_384, global_max_output_tokens: 4_096,
    max_concurrent_runs: 4,
    context_compaction_threshold_percent: 80,
    connect_ssh_profile_on_bind: false,
    show_turn_token_usage: true, revision,
  }
}

function policyFixture(revision: number) {
  return {
    client_id: 'client-1', approval_bypass: false, scope_count: 29,
    required_scope_count: 29, scope_sync_required: false, revision,
  }
}

function readinessFixture() {
  return {
    status: 'ready', mcp_runtime: { status: 'ready', message: '' },
    mcp_client: { status: 'ready', message: '' }, skills_bundle: { status: 'ready', message: '' },
    default_model: { status: 'ready', message: '' }, mcp_policy: policyFixture(2),
    settings: { ...settingsFixture(2), created_at: '2026-08-28T00:00:00Z', updated_at: '2026-08-28T00:00:01Z' },
  }
}

function providerInput() {
  return {
    name: 'Local provider', api_mode: 'responses' as const,
    base_url: 'http://127.0.0.1:11434/v1', enabled: true, confirm_insecure_http: true,
  }
}

function providerFixture(revision: number, apiKeyConfigured = false, refreshStatus = 'ready') {
  return {
    id: 'apv-1', name: 'Local provider', api_mode: 'responses', base_url: 'https://example.test/v1',
    enabled: true, api_key_configured: apiKeyConfigured, refresh_status: refreshStatus, revision,
    created_at: '2026-08-28T00:00:00Z', updated_at: '2026-08-28T00:00:01Z',
  }
}

function modelInput() {
  return {
    display_name: 'GPT Test', parameter_mode: 'custom' as const,
    context_window_tokens: 8192, max_output_tokens: 1024, default_reasoning_level: 'medium' as const,
    supports_images: false, reasoning_control: 'openai_effort' as const,
    supported_reasoning_levels: [
      'off' as const, 'minimal' as const, 'low' as const, 'medium' as const, 'high' as const,
    ],
    capabilities_confirmed: true as const,
  }
}

function modelFixture(revision: number) {
  return {
    id: 'apm-1', provider_id: 'apv-1', remote_model_id: 'gpt-test', display_name: 'GPT Test',
    availability: 'available', source: 'sync', parameter_mode: 'custom',
    context_window_tokens: 8192, max_output_tokens: 1024, default_reasoning_level: 'medium',
    reasoning_control: 'openai_effort', supported_reasoning_levels: ['off', 'minimal', 'low', 'medium', 'high'],
    supports_images: false, supports_reasoning: true, capabilities_confirmed: false,
    effective_context_window_tokens: 8192, effective_max_output_tokens: 1024,
    effective_default_reasoning_level: 'medium',
    first_seen_at: '2026-08-28T00:00:00Z', last_seen_at: '2026-08-28T00:00:00Z', revision,
    created_at: '2026-08-28T00:00:00Z', updated_at: '2026-08-28T00:00:01Z',
  }
}

function settingsSnapshot(revision: number): SettingsSnapshot {
  const { revision: snapshotRevision, ...value } = settingsFixture(revision)
  return { id: 'agent', schema_version: 2, revision: snapshotRevision, value, state: { status: 'applied' } }
}
