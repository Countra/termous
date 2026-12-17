import assert from 'node:assert/strict'
import test from 'node:test'
import type { Tool } from '@modelcontextprotocol/client'
import { isMCPToolDetails } from '../../contracts/mcpTools.ts'
import type { RuntimeResourceBinding } from '../../contracts/resourceBindings.ts'
import { mapMCPTools } from '../mcpClientAdapter.ts'
import { bindRuntimeResourceTools } from '../runtimeResourceRouting.ts'
import type { Arguments, PreparedCall } from './contracts.ts'
import { prepareBuiltinTools } from './index.ts'
import { SSHEnvironmentRefs } from './sshEnvironmentRefs.ts'

const list = 'termous.commands.presets.list'
const create = 'termous.commands.contexts.create'
const close = 'termous.commands.contexts.close'
const send = 'termous.commands.dispatch'
const get = 'termous.sessions.get'
const sessions = 'termous.sessions.list'
const task = 'termous.commands.get'
const string = { type: 'string' }
const preset = { preset_id: 'saved', revision: 4, name: '开发' }
const session = { id: 'ssh', host_id: 'host', ssh_profile_id: 'profile', status: 'connected', phase: 'ready', runtime_platform: 'linux' }
function definition(name: string, properties: Arguments, required: string[], readOnlyHint = false): Tool {
  return { name, description: name, annotations: { readOnlyHint }, inputSchema: { type: 'object', additionalProperties: false,
    properties: properties as Tool['inputSchema']['properties'], required } }
}
const definitions = [
  definition(get, { session_id: string }, ['session_id'], true),
  definition(sessions, {}, [], true),
  definition(task, { task_id: string }, ['task_id'], true),
  definition(list, { session_id: string }, ['session_id'], true),
  definition(create, { session_id: string, client_request_id: string, preset_id: string, expected_revision: { type: 'integer' }, env: { type: 'object' } }, ['session_id', 'client_request_id']),
  definition(close, { context_id: string }, ['context_id']),
  definition(send, { command: string, session_ids: { type: 'array', items: string }, client_request_id: string,
    context_id: string, target_contexts: { type: 'array' }, execution_mode: string }, ['command', 'session_ids', 'client_request_id']),
]

function harness(options: { bindings?: RuntimeResourceBinding[]; noPresets?: boolean; recent?: Arguments; noQuery?: boolean;
  onPersist?(record: PreparedCall): void } = {}) {
  const refs = new SSHEnvironmentRefs()
  const calls: { name: string; args: Arguments }[] = []
  const records = new Map<string, PreparedCall>()
  const responses = new Map<string, (args: Arguments) => Arguments | Promise<Arguments>>([
    [get, () => ({ session })],
    [sessions, () => ({ sessions: [session] })],
    [list, () => ({ items: [preset] })],
    [create, args => ({ context: { session_id: 'ssh', context_id: 'context-private', ...(args.preset_id ? preset : {}) } })],
    [send, args => ({ task: { id: 'task', client_request_id: args.client_request_id, targets: [{ session_id: 'ssh' }] } })],
    [close, () => ({ closed: true })],
  ])
  const allowed = definitions.filter(tool => !(options.noPresets && tool.name === list || options.noQuery && tool.name === task))
  const mapped = mapMCPTools(allowed, async (tool, args) => {
    calls.push({ name: tool.name, args })
    const output = await responses.get(tool.name)!(args)
    const metadata = tool.name === list ? { 'termous/recent-preset': options.recent ?? preset } : undefined
    return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output, isError: !!output.error, _meta: metadata }
  })
  const mcp = { ...mapped, originalName: (name: string) => mapped.originalNames.get(name) ?? null, close: async () => {},
    readOnly: (name: string) => allowed.some(tool => tool.name === name && tool.annotations?.readOnlyHint === true) }
  const tools = prepareBuiltinTools({ ...mcp, tools: bindRuntimeResourceTools(mcp, options.bindings) }, {
    bindings: options.bindings, generation: 1, runID: 'run', sshEnvironmentRefs: refs,
    persist: async record => {
      records.set(record.tool_call_id + ':' + record.step, structuredClone(record))
      options.onPersist?.(record)
    },
    lookup: async (id, step) => records.get(id + ':' + step),
  })
  const tool = (name: string) => tools.find(t => mcp.originalName(t.name) === name)!
  const run = async (name: string, id: string, args: Arguments) => {
    const result = await tool(name).execute(id, args)
    assert.ok(isMCPToolDetails(result.details))
    return result.details.result.structuredContent as { error?: { code: string; execution: { dispatch: string } }; task?: { id: string } }
  }
  const select = async () => {
    await run(list, 'list', { session_id: 'ssh' })
    return refs.forCall('list')[0].ref
  }
  const dispatch = (id: string, ref: string, args: Arguments = {}) => run(send, id, { command: 'pwd', environment_ref: ref, ...args })
  return { refs, records, calls, tool, run, select, dispatch, responses }
}

test('选择引用后才创建预设实例，同轮复用，省略仍按原策略执行，准备记录不落临时标识', async () => {
  const h = harness()
  const ref = await h.select()
  assert.equal(h.refs.forCall('list')[0].recent, true)
  assert.equal(h.calls.filter(c => c.name === create).length, 0)
  assert.equal((await h.dispatch('first', ref)).task?.id, 'task')
  assert.equal(await h.select(), ref)
  await h.dispatch('second', ref)
  await h.run(send, 'plain', { command: 'pwd', session_ids: ['ssh'] })
  const created = h.calls.filter(c => c.name === create)
  assert.equal(created.length, 1)
  assert.equal(created[0].args.expected_revision, 4)
  assert.equal(created[0].args.preset_id, 'saved')
  const dispatched = h.calls.filter(c => c.name === send)
  assert.notEqual(created[0].args.client_request_id, dispatched[0].args.client_request_id)
  assert.deepEqual(dispatched.map(c => c.args.context_id), ['context-private', 'context-private', undefined])
  assert.ok(dispatched.every(c => !('environment_ref' in c.args)))
  assert.ok(!JSON.stringify([...h.records.values()]).includes(ref))
  assert.doesNotMatch(JSON.stringify([...h.records.values()]), /context-private/)
})

test('短引用仅单目标使用，禁止覆盖用户绑定，显式旧参数仍可用', async () => {
  const h = harness({ recent: { ...preset, revision: 5 } })
  const ref = await h.select()
  assert.equal(h.refs.forCall('list')[0].recent, false)
  const count = h.calls.length
  for (const args of [{ session_ids: ['another'] }, { session_ids: ['ssh', 'two'] }, { context_id: 'other' }, { target_contexts: [] }, { execution_mode: 'interactive' }]) {
    assert.equal((await h.dispatch('invalid', ref, args)).error?.execution.dispatch, 'not_started')
  }
  assert.equal(h.calls.length, count)
  assert.equal((await h.run(send, 'known', { command: 'pwd', session_ids: ['ssh'], context_id: 'old' })).task?.id, 'task')
  const fixed = harness({ bindings: [{ kind: 'ssh_session', session_id: 'ssh', host_id: 'host', host_name: 'Host',
    ssh_profile_id: 'profile', platform: 'linux', bound_at: 'now', environment_preset_id: 'fixed', environment_preset_revision: 3 }] })
  assert.doesNotMatch(JSON.stringify(fixed.tool(send).parameters), /environment_ref/u)
  assert.ok((await fixed.dispatch('attempt', ref)).error)
  assert.equal(fixed.calls.length, 0)
})

test('无预设权限时仍可显式使用临时环境，关闭后不可复用', async () => {
  const h = harness({ noPresets: true })
  await h.run(create, 'temp', { session_id: 'ssh', env: { LANG: 'test-value' } })
  const ref = h.refs.forCall('temp')[0].ref
  assert.doesNotMatch(JSON.stringify(h.refs.active()), /test-value/u)
  assert.equal((await h.dispatch('one', ref)).task?.id, 'task')
  await h.run(close, 'close', { context_id: 'context-private' })
  assert.equal((await h.dispatch('two', ref)).error?.code, 'AGENT_ENVIRONMENT_REF_INVALID')
  assert.equal(h.calls.filter(c => c.name === create).length, 1)
})

test('预设换版、运行结束和连接变化均使旧引用失效', async () => {
  const h = harness()
  const old = await h.select()
  h.responses.set(list, () => ({ items: [{ ...preset, revision: 5 }] }))
  const current = await h.select()
  assert.notEqual(old, current)
  assert.equal(h.refs.forCall('list')[0].recent, false)
  assert.ok((await h.dispatch('replaced', old)).error)
  h.responses.set(get, () => ({ session: { ...session, connected_at: 'later' } }))
  assert.equal((await h.dispatch('reconnected', current)).error?.code, 'AGENT_ENVIRONMENT_REF_INVALID')
  const again = await h.select()
  h.refs.clear()
  assert.ok((await h.dispatch('ended', again)).error)
  assert.equal(h.calls.filter(c => c.name === create || c.name === send).length, 0)
})

test('SSH 绑定和 Profile 绑定均保留 Core 精确选择器，断开后不重新建立连接', async () => {
  const common = { ssh_profile_id: 'profile', host_id: 'host', host_name: 'Host', platform: 'linux' as const, bound_at: 'now' }
  const bindings: RuntimeResourceBinding[] = [
    { ...common, kind: 'ssh_profile', ssh_profile_name: 'Profile' },
    { ...common, kind: 'ssh_session', session_id: 'ssh' },
  ]
  for (const binding of bindings) {
    const h = harness({ bindings: [binding] })
    await h.run(list, 'bound', {})
    const ref = h.refs.forCall('bound')[0].ref
    assert.equal((await h.dispatch('first', ref)).task?.id, 'task')
    for (const call of h.calls) {
      if (call.name === send) assert.deepEqual(call.args.session_ids, ['ssh'])
      else if (call.name !== sessions) assert.equal(call.args.session_id, 'ssh')
    }
    if (binding.kind === 'ssh_profile') h.responses.set(sessions, () => ({}))
    else h.responses.set(get, () => ({ error: { code: 'SESSION_NOT_FOUND' } }))
    assert.ok((await h.dispatch('disconnected', ref)).error)
    assert.equal(h.refs.get(ref), undefined)
    assert.equal(h.calls.filter(c => c.name === send).length, 1)
  }
})

test('超长清单保持引用有界，优先保留在用实例及末尾匹配的成功记录', async () => {
  const h = harness({ recent: { preset_id: 'preset_299', revision: 4 } })
  const ref = await h.select()
  await h.dispatch('first', ref)
  const items = Array.from({ length: 300 }, (_, i) => ({ ...preset, preset_id: 'preset_' + i }))
  h.responses.set(list, () => ({ items: [...items, preset] }))
  await h.run(list, 'large', { session_id: 'ssh' })
  assert.equal(h.refs.active().length, 256)
  assert.equal(h.refs.forCall('large').find(entry => entry.recent)?.presetID, 'preset_299')
  assert.equal(h.refs.forCall('large').find(entry => entry.ref === ref)?.contextID, 'context-private')
  assert.equal(h.calls.filter(c => c.name === close).length, 0)
})

test('环境回执丢失、版本或目标不符均不派发用户命令', async () => {
  const h = harness()
  h.responses.set(create, () => { throw new Error('lost') })
  const failed = await h.dispatch('lost', await h.select())
  assert.equal(failed.error?.code, 'AGENT_ENVIRONMENT_PREPARATION_UNCONFIRMED')
  assert.equal(failed.error?.execution.dispatch, 'not_started')
  for (const patch of [{ revision: 8 }, { preset_id: 'wrong' }, { session_id: 'wrong' }, { context_id: '' }]) {
    h.responses.set(create, () => ({ context: { ...preset, context_id: 'context', session_id: 'ssh', ...patch } }))
    assert.equal((await h.dispatch('invalid-' + Object.keys(patch)[0], await h.select())).error?.code, 'AGENT_TOOL_RESPONSE_INVALID')
  }
  assert.equal(h.calls.filter(c => c.name === send).length, 0)
})

test('命令回执丢失和相同调用重入只提示原请求状态，不尝试再次创建或发送', async () => {
  const h = harness()
  h.responses.set(send, () => { throw new Error('lost') })
  const ref = await h.select()
  assert.equal((await h.dispatch('send', ref)).error?.execution.dispatch, 'unknown')
  assert.equal((await h.dispatch('send', ref)).error?.execution.dispatch, 'unknown')
  assert.equal(h.calls.filter(c => c.name === task).length, 0)
  assert.equal((await h.dispatch('send', ref, { command: 'other' })).error?.code, 'AGENT_REQUEST_CONFLICT')
  assert.equal(h.calls.filter(c => c.name === send).length, 1)
  assert.equal(h.calls.filter(c => c.name === create).length, 1)
})

test('重入只核对当前运行确认过的原任务，拒绝不匹配的结果、旧运行及跨代回执', async () => {
  const h = harness()
  const ref = await h.select()
  await h.dispatch('send', ref)
  const original = h.records.get('send:dispatch')!
  const receipt = { id: 'task', client_request_id: original.request_id, targets: [{ session_id: 'ssh' }] }
  h.responses.set(task, () => ({ task: receipt }))
  assert.deepEqual((await h.dispatch('send', ref)).task, receipt)
  assert.deepEqual(h.calls[h.calls.length - 1].args, { task_id: 'task' })
  for (const patch of [{ id: 'other' }, { client_request_id: 'other' }, { targets: undefined }, { targets: [{ session_id: 'another' }] }]) {
    h.responses.set(task, () => ({ task: { ...receipt, ...patch } }))
    assert.equal((await h.dispatch('send', ref)).error?.execution.dispatch, 'unknown')
  }
  h.responses.set(task, () => ({ error: { code: 'MCP_FORBIDDEN' } }))
  assert.equal((await h.dispatch('send', ref)).error?.execution.dispatch, 'unknown')
  const count = h.calls.length
  h.records.set('send:dispatch', { ...original, generation: 2 })
  assert.equal((await h.dispatch('send', ref)).error?.code, 'AGENT_REQUEST_CONFLICT')
  h.records.set('send:dispatch', original)
  h.refs.clear()
  assert.equal((await h.dispatch('send', ref)).error?.execution.dispatch, 'unknown')
  assert.equal(h.calls.length, count)
  assert.equal(h.calls.filter(c => c.name === send).length, 1)
})

test('未授权查询或首次回执与请求不一致时不尝试核对', async () => {
  for (const noQuery of [true, false]) {
    const h = harness({ noQuery })
    if (!noQuery) h.responses.set(send, () => ({ task: { id: 'other', client_request_id: 'wrong' } }))
    const ref = await h.select()
    await h.dispatch('send', ref)
    assert.equal((await h.dispatch('send', ref)).error?.execution.dispatch, 'unknown')
    assert.equal(h.calls.filter(c => c.name === task).length, 0)
  }
})

test('取消共享准备结果的等待方不影响其他命令及后续复用', async () => {
  const h = harness()
  const ref = await h.select()
  const controller = new AbortController()
  let release!: () => void
  const ready = new Promise<void>(resolve => { release = resolve })
  h.responses.set(create, async () => {
    await ready
    return { context: { ...preset, context_id: 'context', session_id: 'ssh' } }
  })
  const first = h.dispatch('first', ref)
  const second = h.tool(send).execute('second', { command: 'pwd', environment_ref: ref }, controller.signal)
  await new Promise<void>(resolve => setImmediate(resolve))
  assert.equal(h.calls.filter(c => c.name === create).length, 1)
  controller.abort()
  release()
  await assert.rejects(second, { name: 'AbortError' })
  assert.equal((await first).task?.id, 'task')
  assert.equal((await h.dispatch('third', ref)).task?.id, 'task')
  assert.equal(h.calls.filter(c => c.name === create).length, 1)
  assert.equal(h.calls.filter(c => c.name === send).length, 2)
})

test('执行环境准备或命令准备写入期间取消，不继续派发', async () => {
  for (const step of ['ssh_context', 'dispatch']) {
    const controller = new AbortController()
    const h = harness({ onPersist: record => { if (record.step === step) controller.abort() } })
    const args = { command: 'pwd', environment_ref: await h.select() }
    await assert.rejects(h.tool(send).execute('send', args, controller.signal), { name: 'AbortError' })
    assert.equal(h.calls.filter(c => c.name === send).length, 0)
    assert.equal(h.calls.filter(c => c.name === create).length, step === 'dispatch' ? 1 : 0)
  }
})

test('同一引用并发准备合并创建，重复调用标识不重复发送，拒绝审批不授予后续权限', async () => {
  const h = harness()
  const ref = await h.select()
  h.responses.set(send, () => ({ error: { code: 'MCP_APPROVAL_REJECTED' } }))
  const results = await Promise.all([h.dispatch('one', ref), h.dispatch('one', ref), h.dispatch('two', ref)])
  assert.deepEqual(results.map(r => r.error?.code), ['MCP_APPROVAL_REJECTED', 'AGENT_REQUEST_CONFLICT', 'MCP_APPROVAL_REJECTED'])
  assert.equal(h.calls.filter(c => c.name === create).length, 1)
  assert.equal(h.calls.filter(c => c.name === send).length, 2)
  h.responses.set(send, () => ({ error: { code: 'COMMAND_DISPATCH_TARGET_REJECTED' } }))
  await h.dispatch('revoked', ref)
  assert.equal(h.refs.get(ref), undefined)
})
