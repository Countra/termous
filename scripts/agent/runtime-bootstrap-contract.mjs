import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { agentRuntimeProtocolVersion } from '../../common/contracts/agent-runtime.ts'
import { WorkerCoreClient } from '../../electron/agent/worker/workerCoreClient.ts'
import { AgentWorkerRuntime } from '../../electron/agent/worker/workerRuntime.ts'
import { createPiAgent } from '../../electron/agent/runtime/piAgentAdapter.ts'
import { testAgentSkillBundle } from '../../electron/agent/test-support/skillBundleTestFixture.ts'
import { isTerminalCompletionBootstrap } from '../../electron/terminalCompletion/protocol.ts'

// 由后端测试通过标准输入提供真实 HTTP 投影；所有网络边界使用本地合成响应。
const responses = JSON.parse(readFileSync(0, 'utf8'))
assert.ok(responses.length > 0)
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const attachmentContents = new Map([
  ['aga_terminal', Buffer.from('  $ pwd\n/fixture/workspace\n')],
  ['aga_text', Buffer.from('普通文本附件内容')],
  ['aga_image', Buffer.from(png, 'base64')],
  ['aga_inline', Buffer.from('旧版内联附件内容')],
])
for (const response of responses) {
  const apiMode = response.model.snapshot.api_mode
  const events = []
  const outbound = []
  const resourceReads = []
  const modelInputs = []
  const attachments = response.messages.flatMap(message => message.attachments)
  const imageAttachments = attachments.filter(attachment => attachment.kind === 'image')
  let imageLeases = 0
  let modelRequests = 0
  let closed = false
  const core = new WorkerCoreClient({ fetch: async (input, init) => {
    const path = new URL(String(input)).pathname
    if (path === '/api/v1/agent/runtime/bootstrap') return Response.json(response)
    if (path === '/api/v1/agent/runtime/web/context') return Response.json({ tools: JSON.parse(readFileSync(new URL('../../../backend/internal/service/agent/search/tools.generated.json', import.meta.url), 'utf8')) })
    if (path.includes('/runtime-resources/')) {
      assert.equal(init.headers.Authorization, `Bearer ${response.runtime_bearer}`)
      const attachment = attachments.find(item => path.endsWith(`/${item.resource?.resource_id}`))
      assert.ok(attachment, '只能读取当前启动合同内的资源')
      const content = attachmentContents.get(attachment.id)
      assert.ok(content)
      assert.equal(attachment.resource.size_bytes, content.byteLength)
      assert.equal(attachment.resource.sha256, createHash('sha256').update(content).digest('hex'))
      resourceReads.push(attachment.id)
      return new Response(content, { headers: { 'content-type': attachment.mime_type } })
    }
    const body = JSON.parse(String(init?.body))
    if (path.endsWith('/runtime-events')) {
      events.push(...body.events)
      return Response.json({ last_sequence: body.events.at(-1).sequence })
    }
    if (path.endsWith('/runtime-audit-events')) return Response.json({ accepted: body.events.length })
    assert.fail(`夹具禁止其他 Core 请求: ${path}`)
  } })
  const finished = Promise.withResolvers()
  const runtime = new AgentWorkerRuntime({
    core, send: (message) => {
      outbound.push(message)
      if (message.type === 'image_budget') {
        if (message.action === 'acquire') {
          imageLeases++
          queueMicrotask(() => runtime.handleMessage({ type: 'image_budget_granted', run_id: message.run_id,
            generation: message.generation, request_id: message.request_id }))
        } else imageLeases--
      }
    }, finish: finished.resolve,
    connectMCP: async () => ({ tools: [], originalName: () => null, close: async () => { closed = true } }),
    createAgent: (options) => {
      assert.equal(resourceReads.some(id => imageAttachments.some(attachment => attachment.id === id)), false, '图片应在模型请求阶段按需读取')
      return createPiAgent({ ...options, fetch: async (_input, init) => {
        modelRequests++
        modelInputs.push(JSON.parse(init.body))
        if (apiMode === 'responses') {
          const item = { type: 'message', id: 'fixture_message', role: 'assistant', status: 'completed',
            content: [{ type: 'output_text', text: '启动验证完成', annotations: [] }] }
          const events = [
            { type: 'response.created', response: { id: 'fixture_response' } },
            { type: 'response.output_item.added', output_index: 0, item: { ...item, status: 'in_progress', content: [] } },
            { type: 'response.output_item.done', output_index: 0, item },
            { type: 'response.completed', response: { id: 'fixture_response', status: 'completed', output: [item],
              usage: { input_tokens: 100, output_tokens: 10, total_tokens: 110 } } },
          ]
          return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } })
        }
        const chunk = { id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'fixture-model',
          choices: [{ index: 0, delta: { role: 'assistant', content: '启动验证完成' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }
        return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })
      } })
    },
  })
  const start = { type: 'start', protocol_version: agentRuntimeProtocolVersion,
    core_base_url: 'http://127.0.0.1:52000', ticket: 't'.repeat(48),
    run_id: response.run.id, generation: response.run.generation, skills: testAgentSkillBundle() }
  runtime.handleMessage(start)
  await finished.promise
  assert.deepEqual(outbound.filter(message => message.type !== 'image_budget').map(message => message.type), ['started', 'settled'], 'Core 响应必须能够启动实际 Worker')
  assert.equal(outbound.at(-1).outcome, 'completed', `附件 ${attachments.map(attachment => attachment.id).join(',')} 必须完成模型请求`)
  assert.equal(modelRequests, 1)
  assert.equal(closed, true)
  assert.equal(imageLeases, 0)
  assert.deepEqual(resourceReads.sort(), attachments.filter(attachment => attachment.resource).map(attachment => attachment.id).sort())
  assert.deepEqual(events.filter((event) => event.kind === 'status').map((event) => event.payload.status.status), ['running', 'completed'])
  assert.ok(events.some((event) => event.kind === 'request_usage'))
  const request = modelInputs[0]
  const textContent = message => typeof message.content === 'string' ? message.content
    : message.content.filter(part => ['text', 'input_text', 'output_text'].includes(part.type)).map(part => part.text).join('\n')
  const messages = apiMode === 'responses' ? request.input : request.messages
  const userContent = messages.filter(message => message.role === 'user').map(textContent).join('\n')
  for (const attachment of attachments) {
    if (attachment.kind === 'text') {
      const text = attachmentContents.get(attachment.id).toString('utf8')
      const expected = attachment.origin ? JSON.stringify({ origin: attachment.origin, text }) : text
      assert.ok(userContent.includes(expected), '模型必须收到完整引用正文，终端来源仍作为用户数据封装')
    } else assert.ok(JSON.stringify(request).includes(`data:${attachment.mime_type};base64,${png}`), '模型必须收到按需读取的图片')
  }
  if (response.messages.length > 1) {
    assert.ok(userContent.includes('继续分析'), '历史引用不能阻断新一轮普通提问')
    assert.ok(messages.some(message => message.role === 'assistant' && textContent(message) === '已读取引用'))
  }
  // 修复投影不能放宽客户端边界：显式零限额仍必须拒绝。
  const invalid = structuredClone(response)
  invalid.model.snapshot.execution_budget.limits.model_requests = 0
  const rejecting = new WorkerCoreClient({ fetch: async () => Response.json(invalid) })
  await assert.rejects(rejecting.bootstrap(start), /AGENT_RUNTIME_BOOTSTRAP_INVALID/u)
  for (const attachment of attachments.filter(item => item.resource)) {
    for (const base64 of ['', attachmentContents.get(attachment.id).toString('base64')]) {
      const mixed = structuredClone(response)
      mixed.messages.flatMap(message => message.attachments).find(item => item.id === attachment.id).content_base64 = base64
      const rejectingMixed = new WorkerCoreClient({ fetch: async () => Response.json(mixed) })
      await assert.rejects(rejectingMixed.bootstrap(start), /AGENT_RUNTIME_BOOTSTRAP_INVALID/u, '资源引用和内联正文仍必须互斥')
    }
  }
  assert.equal(isTerminalCompletionBootstrap({ request_id: 'fixture', model: response.model,
    environment: { os: 'linux', shell: 'bash', cwd: '/fixture' } }, 'fixture'), true)
}
