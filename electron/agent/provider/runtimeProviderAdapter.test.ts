import assert from 'node:assert/strict'
import test from 'node:test'
import type { Message } from '@earendil-works/pi-ai'
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript'
import { runtimeBootstrap } from '../test-support/runtimeBootstrapTestFixture.ts'
import { compactionTestAssistant } from '../test-support/runtimeCompactionTestFixture.ts'
import { runtimeToolResponse } from '../test-support/runtimeToolResponseFixture.ts'
import { chatMaxTokensField, createProviderModel, createRestrictedProviderFetch, createRuntimeStreamFunction, createRuntimeStreamOptions } from './runtimeProviderAdapter.ts'

test('Chat Completions 输出上限字段与 Core 模型探测兼容矩阵一致', () => {
  for (const [baseURL, expected] of [
    ['https://api.openai.com/v1', 'max_completion_tokens'],
    ['http://127.0.0.1:11434/v1', 'max_completion_tokens'],
    ['https://api.deepseek.com/v1', 'max_tokens'],
    ['https://api.moonshot.cn/v1', 'max_tokens'],
    ['https://gateway.ai.cloudflare.com/v1/account/gateway', 'max_tokens'],
    ['https://api.together.ai/v1', 'max_tokens'],
    ['https://integrate.api.nvidia.com/v1', 'max_tokens'],
    ['https://api.ant-ling.com/v1', 'max_tokens'],
    ['https://api.z.ai/api/paas/v4', 'max_tokens'],
    ['https://open.bigmodel.cn/api/paas/v4', 'max_tokens'],
  ] as const) {
    assert.equal(chatMaxTokensField(baseURL), expected, baseURL)
  }
})

test('Chat Completions 兼容矩阵使用规范化主机名判定', () => {
  for (const baseURL of [
    'https://API.MOONSHOT.CN/v1',
    'https://gateway.API.MOONSHOT.CN./v1',
  ]) {
    assert.equal(chatMaxTokensField(baseURL), 'max_tokens', baseURL)
  }
  for (const baseURL of [
    'https://example.test/v1/API.MOONSHOT.CN',
    'https://api.moonshot.cn.example.test/v1',
    'https://prefixapi.moonshot.cn/v1',
  ]) {
    assert.equal(chatMaxTokensField(baseURL), 'max_completion_tokens', baseURL)
  }
})

test('Provider fetch 限定 origin 和路径前缀并移除无鉴权哨兵', async () => {
  let received: RequestInit | undefined
  const controlled = createRestrictedProviderFetch(
    'http://127.0.0.1:11434/v1',
    true,
    async (_input, init) => {
      received = init
      return new Response('{}', { status: 200 })
    },
  )
  const request = new Request('http://127.0.0.1:11434/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: 'Bearer termous-local-no-auth' },
  })

  await controlled(request)
  assert.equal(new Headers(received?.headers).has('authorization'), false)
  assert.equal(received?.redirect, 'manual')
  await assert.rejects(
    controlled('http://127.0.0.1:11434/v10/chat/completions'),
    /AGENT_MODEL_ENDPOINT_VIOLATION/,
  )
  await assert.rejects(
    controlled('http://example.test/v1/chat/completions'),
    /AGENT_MODEL_ENDPOINT_VIOLATION/,
  )
})

test('Provider 调用固定关闭缓存保留和底层 HTTP 重试', () => {
  const providerFetch = async () => new Response('{}')
  const options = createRuntimeStreamOptions('configured', providerFetch, {
    cacheRetention: 'long',
    maxRetries: 4,
  })

  assert.equal(options.cacheRetention, 'none')
  assert.equal(options.maxRetries, 0)
  assert.equal(options.apiKey, 'configured')
  assert.equal(options.fetch, providerFetch)
})

test('Chat Completions 保留工具历史，当前无工具时省略空 tools 字段', async () => {
  const model = createProviderModel(runtimeBootstrap().model.snapshot)
  const messages: Message[] = [
    { role: 'user', content: '查询状态', timestamp: 1 },
    { ...compactionTestAssistant(''), api: model.api, provider: model.provider, model: model.id,
      stopReason: 'toolUse', content: [{ type: 'toolCall', name: 'status', id: 'call_status', arguments: {} }] },
    { role: 'toolResult', toolName: 'status', toolCallId: 'call_status', isError: false,
      content: [{ type: 'text', text: '已就绪' }], timestamp: 3 },
  ]
  let request: { tools?: unknown; messages: Array<{ role: string; tool_call_id?: string }> } | undefined
  const streamFn = createRuntimeStreamFunction('fixture', async (_input, init) => {
    request = JSON.parse(String(init?.body))
    return runtimeToolResponse('chat_completions')
  })
  const stream = await streamFn(model, normalizeContext({ systemPrompt: '检查状态', tools: [], messages }))
  assert.equal((await stream.result()).stopReason, 'stop')
  assert.ok(request)
  assert.equal('tools' in request, false)
  assert.ok(request.messages.some(message => message.role === 'tool' && message.tool_call_id === 'call_status'))
})

test('Responses 按 Core 快照发送 GPT-6.2 模型和已配置的推理强度', async () => {
  for (const modelID of ['gpt-6.2-astra', 'gpt-6.2-sol']) {
    const model = createProviderModel({
      ...runtimeBootstrap().model.snapshot,
      api_mode: 'responses',
      base_url: 'https://api.openai.com/v1',
      model_id: modelID,
      reasoning_control: 'openai_effort',
      supported_reasoning_levels: ['low', 'medium', 'high', 'xhigh'],
    })
    let request: { model: string; reasoning?: { effort: string } } | undefined
    const streamFn = createRuntimeStreamFunction('fixture', async (_input, init) => {
      request = JSON.parse(String(init?.body))
      return runtimeToolResponse('responses')
    })
    const stream = await streamFn(model, normalizeContext({
      messages: [{ role: 'user', content: '查看状态', timestamp: 1 }],
    }), { reasoning: 'xhigh' })
    assert.equal((await stream.result()).stopReason, 'stop')
    assert.equal(request?.model, modelID)
    assert.equal(request?.reasoning?.effort, 'xhigh')
  }
})
