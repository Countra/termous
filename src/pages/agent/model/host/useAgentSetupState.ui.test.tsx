import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentModel, AgentModelProvider, AgentReadiness } from '#entities/agent'
import { useAgentSetupState } from './useAgentSetupState.ts'

const bridge = vi.hoisted(() => ({ prepare: vi.fn(), releasePreparation: vi.fn() }))
vi.mock('#shared/bridge', () => ({ getTermousBridge: () => ({ agentIntegrations: bridge }) }))

type Context = Parameters<typeof useAgentSetupState>[0]

function fixture(initial: Partial<Context> = {}) {
  const listeners = new Set<() => void>()
  const ready = { status: 'ready' as const, message: '' }
  const readiness: AgentReadiness = {
    status: 'ready', mcp_runtime: ready, mcp_client: ready, skills_bundle: ready, default_model: ready,
    mcp_policy: { client_id: 'client', approval_bypass: false, scope_count: 0, required_scope_count: 0, scope_sync_required: false, revision: 1 },
    settings: {
      default_model_id: '', default_reasoning_level: 'off', global_context_window_tokens: 16_384,
      global_max_output_tokens: 4096, max_concurrent_runs: 4, context_compaction_threshold_percent: 80,
      show_turn_token_usage: true, connect_ssh_profile_on_bind: false, revision: 1,
    },
  }
  const controller = {
    subscribe: () => () => undefined,
    getSnapshot: () => ({ selected_session_id: 'session-one' }),
    reloadContext: vi.fn().mockResolvedValue(undefined), reloadUsage: vi.fn().mockResolvedValue(undefined),
  } as unknown as Context['controller']
  const options: Context = {
    controller, enabled: true, active: true, remote: false, guided: false,
    setupGateway: {
      subscribeChanges: vi.fn((listener: () => void) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      }),
      readiness: vi.fn().mockResolvedValue(readiness),
      modelProviders: vi.fn().mockResolvedValue({ items: [] }), models: vi.fn().mockResolvedValue({ items: [] }),
    },
    notificationRef: { current: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } },
    tRef: { current: vi.fn(key => key) as unknown as Context['tRef']['current'] },
    ...initial,
  }
  return { options, listeners, changed: () => listeners.forEach(listener => listener()), ...renderHook(value => useAgentSetupState(value), { initialProps: options }) }
}

beforeEach(() => {
  vi.useFakeTimers()
  bridge.prepare.mockReset().mockResolvedValue(undefined)
  bridge.releasePreparation.mockReset().mockResolvedValue(undefined)
})

afterEach(() => { vi.useRealTimers() })

it('向导离开助手时保留在途准备，结束后按当前页面释放所有权', async () => {
  let finish!: () => void
  bridge.prepare.mockReturnValue(new Promise<void>(resolve => { finish = resolve }))
  const view = fixture()
  expect(bridge.prepare).toHaveBeenCalledExactlyOnceWith('session-one')
  view.rerender({ ...view.options, guided: true })
  view.rerender({ ...view.options, guided: true, active: false })
  expect(bridge.releasePreparation).not.toHaveBeenCalled()
  await act(async () => { finish(); await vi.advanceTimersByTimeAsync(30_000) })
  expect(bridge.prepare).toHaveBeenCalledOnce()
  view.rerender({ ...view.options, active: false })
  expect(bridge.releasePreparation).toHaveBeenCalledExactlyOnceWith('session-one')
})

it('首次在向导中进入或离开助手不启动准备，正常进入后恢复原离页清理', async () => {
  const view = fixture({ active: false, guided: true })
  view.rerender({ ...view.options, active: true })
  view.rerender({ ...view.options, active: false })
  await act(async () => vi.advanceTimersByTimeAsync(30_000))
  expect(bridge.prepare).not.toHaveBeenCalled()
  expect(bridge.releasePreparation).not.toHaveBeenCalled()
  view.rerender({ ...view.options, active: true, guided: false })
  await act(async () => undefined)
  expect(bridge.prepare).toHaveBeenCalledExactlyOnceWith('session-one')
  view.rerender({ ...view.options, active: false, guided: false })
  expect(bridge.releasePreparation).toHaveBeenCalledExactlyOnceWith('session-one')
})

it('Core 未就绪和宿主卸载仍立即释放已有所有权', async () => {
  const view = fixture()
  await act(async () => undefined)
  view.rerender({ ...view.options, active: false, guided: true })
  expect(bridge.releasePreparation).not.toHaveBeenCalled()
  view.rerender({ ...view.options, active: false, guided: true, enabled: false })
  expect(bridge.releasePreparation).toHaveBeenCalledExactlyOnceWith('session-one')
  view.rerender({ ...view.options, guided: false })
  await act(async () => undefined)
  view.unmount()
  expect(bridge.releasePreparation).toHaveBeenCalledTimes(2)
})

it('问答区持续激活时合并配置通知并重新读取模型目录和准备状态', async () => {
  const view = fixture()
  await act(async () => undefined)
  const gateway = view.options.setupGateway
  const nextReadiness = { ...view.result.current.readiness!, settings: { ...view.result.current.readiness!.settings, default_model_id: 'model-new', revision: 2 } }
  vi.mocked(gateway.readiness).mockResolvedValue(nextReadiness)
  vi.mocked(gateway.modelProviders).mockResolvedValue({ items: [provider()] })
  vi.mocked(gateway.models).mockResolvedValue({ items: [model('model-new')] })
  const isCurrent = view.result.current.captureSetupValidity()

  await act(async () => {
    view.changed()
    view.changed()
    view.changed()
    expect(isCurrent()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
  })

  expect(gateway.readiness).toHaveBeenCalledTimes(2)
  expect(view.result.current.models.map(item => item.id)).toEqual(['model-new'])
  expect(view.result.current.readiness).toEqual(nextReadiness)
  expect(view.result.current.activeSetupReady).toBe(true)
  expect(view.result.current.draftModelId).toBeUndefined()
})

it.each(['active', 'enabled'] as const)('%s 关闭后停止订阅，恢复时直接读取最新配置', async (field) => {
  const view = fixture()
  await act(async () => undefined)
  view.rerender({ ...view.options, [field]: false })
  expect(view.listeners.size).toBe(0)
  vi.mocked(view.options.setupGateway.models).mockResolvedValue({ items: [model('model-new')] })
  vi.mocked(view.options.setupGateway.modelProviders).mockResolvedValue({ items: [provider()] })
  await act(async () => { view.changed(); await vi.advanceTimersByTimeAsync(1) })
  expect(view.options.setupGateway.models).toHaveBeenCalledOnce()
  view.rerender(view.options)
  await act(async () => undefined)
  expect(view.result.current.models[0]?.id).toBe('model-new')
  expect(view.options.setupGateway.models).toHaveBeenCalledTimes(2)
})

it('配置再次变化时取消在途快照，忽略迟到结果并只补一次最新读取', async () => {
  const view = fixture()
  await act(async () => undefined)
  const pending = deferred<{ items: AgentModel[] }>()
  const gateway = view.options.setupGateway
  vi.mocked(gateway.modelProviders).mockResolvedValue({ items: [provider()] })
  vi.mocked(gateway.models).mockReturnValueOnce(pending.promise).mockResolvedValue({ items: [model('latest')] })
  await act(async () => { view.changed(); await vi.advanceTimersByTimeAsync(1) })
  const signal = vi.mocked(gateway.models).mock.calls[1]![2]!
  await act(async () => { view.changed(); view.changed(); await vi.advanceTimersByTimeAsync(1) })
  expect(signal.aborted).toBe(true)
  expect(view.result.current.models.map(item => item.id)).toEqual(['latest'])
  await act(async () => {
    pending.resolve({ items: [model('stale')] })
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(view.result.current.models.map(item => item.id)).toEqual(['latest'])
  expect(gateway.models).toHaveBeenCalledTimes(3)
  expect(view.result.current.activeSetupReady).toBe(true)
  expect(view.options.notificationRef.current.error).not.toHaveBeenCalled()
})

it('刷新失败保留已显示快照并报告失败，后续变更可恢复且不自动重试', async () => {
  const view = fixture()
  await act(async () => undefined)
  const previous = view.result.current.readiness
  const gateway = view.options.setupGateway
  vi.mocked(gateway.readiness).mockRejectedValueOnce(new Error('配置读取失败'))
  await act(async () => { view.changed(); await vi.advanceTimersByTimeAsync(1) })
  expect(view.result.current.readiness).toBe(previous)
  expect(view.result.current.activeSetupFailed).toBe(true)
  expect(view.options.notificationRef.current.error).toHaveBeenCalledOnce()
  await act(async () => vi.advanceTimersByTimeAsync(1_000))
  expect(gateway.readiness).toHaveBeenCalledTimes(2)
  await act(async () => { view.changed(); await vi.advanceTimersByTimeAsync(1) })
  expect(view.result.current.activeSetupReady).toBe(true)
  expect(view.result.current.activeSetupFailed).toBe(false)
})

it('同步默认值时保留显式模型和推理选择，目录删除该模型后才清除覆盖', async () => {
  const view = fixture()
  await act(async () => undefined)
  const gateway = view.options.setupGateway
  vi.mocked(gateway.modelProviders).mockResolvedValue({ items: [provider()] })
  vi.mocked(gateway.models).mockResolvedValue({ items: [model('chosen'), model('default-new')] })
  const latest = { ...view.result.current.readiness!, settings: { ...view.result.current.readiness!.settings, default_model_id: 'default-new', revision: 2 } }
  vi.mocked(gateway.readiness).mockResolvedValue(latest)
  await act(async () => {
    view.result.current.setDraftModelId('chosen')
    view.result.current.setDraftReasoningLevel('high')
    view.changed()
    await vi.advanceTimersByTimeAsync(1)
  })
  expect(view.result.current.draftModelId).toBe('chosen')
  expect(view.result.current.draftReasoningLevel).toBe('high')
  expect(view.result.current.readiness?.settings.default_model_id).toBe('default-new')
  vi.mocked(gateway.models).mockResolvedValue({ items: [model('default-new')] })
  await act(async () => { view.changed(); await vi.advanceTimersByTimeAsync(1) })
  expect(view.result.current.draftModelId).toBeUndefined()
})

it('卸载释放订阅并清除尚未启动的刷新任务', async () => {
  const view = fixture()
  await act(async () => undefined)
  act(() => view.changed())
  view.unmount()
  await act(async () => vi.advanceTimersByTimeAsync(1))
  expect(view.listeners.size).toBe(0)
  expect(view.options.setupGateway.models).toHaveBeenCalledOnce()
})

function provider(): AgentModelProvider {
  return {
    id: 'provider-one', name: 'Provider', api_mode: 'responses', base_url: 'https://example.test/v1',
    enabled: true, api_key_configured: true, refresh_status: 'ready', revision: 1,
    created_at: '', updated_at: '',
  }
}

function model(id: string): AgentModel {
  return {
    id, provider_id: 'provider-one', remote_model_id: id, display_name: id,
    availability: 'available', source: 'manual', parameter_mode: 'inherit_global',
    context_window_tokens: 16_384, max_output_tokens: 4096, default_reasoning_level: 'off',
    reasoning_control: 'openai_effort', supported_reasoning_levels: ['off', 'high'],
    supports_images: false, supports_reasoning: true, capabilities_confirmed: true,
    effective_context_window_tokens: 16_384, effective_max_output_tokens: 4096,
    effective_default_reasoning_level: 'off', first_seen_at: '', last_seen_at: '',
    revision: 1, created_at: '', updated_at: '',
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(complete => { resolve = complete })
  return { promise, resolve }
}
