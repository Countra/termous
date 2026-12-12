import assert from 'node:assert/strict'
import test from 'node:test'
import type { Tool } from '@modelcontextprotocol/client'
import { mapMCPTools } from '../mcpClientAdapter.ts'
import { bindRuntimeResourceTools } from '../runtimeResourceRouting.ts'
import { prepareBuiltinTools } from './index.ts'
import { PreparationSnapshots } from './identity.ts'
import type { PreparedCall } from '../../contracts/toolPreparation.ts'
import type { RuntimeResourceBinding } from '../../contracts/resourceBindings.ts'
import { DesktopObservationContext } from '../../context/desktop/state.ts'
import { isMCPToolDetails } from '../../contracts/mcpTools.ts'
import type { AgentToolResult } from '@earendil-works/pi-agent-core'

const string = { type: 'string' }
const integer = { type: 'integer' }
function definition(name: string, properties: Record<string, unknown>, required: string[] = [], readOnly = true): Tool {
  return { name, description: name, inputSchema: { type: 'object', properties: properties as Tool['inputSchema']['properties'], required, additionalProperties: false }, annotations: { readOnlyHint: readOnly } }
}
const desktop = { kind: 'desktop_session', session_id: 'desktop', connection_generation: 3, desktop_profile_id: 'profile', desktop_profile_name: 'Desktop', host_id: 'host', host_name: 'Host', protocol: 'rdp', bound_at: '2026-10-24T00:00:00Z' } satisfies RuntimeResourceBinding
const session = { id: 'desktop', profile_id: 'profile', host_id: 'host', protocol: 'rdp', connection_generation: 3, status: 'ready' }
const attachment = { id: 'attachment', session_id: 'desktop', connection_generation: 3, execution_generation: 4, state: 'ready' }
const get = definition('termous.desktops.get', { session_id: string, attachment_id: string, wait_ms: integer })
const attach = definition('termous.desktops.attach', { session_id: string, connection_generation: integer, client_request_id: string }, ['session_id', 'connection_generation', 'client_request_id'], false)
const click = definition('termous.desktops.pointer.click', { attachment_id: string, grant_id: string, client_request_id: string, screenshot_id: string, coordinate_space: string, x: integer, y: integer }, ['attachment_id', 'grant_id', 'client_request_id', 'screenshot_id', 'x', 'y'], false)
const capture = definition('termous.desktops.capture', { attachment_id: string }, ['attachment_id'])
const control = definition('termous.desktops.control.acquire', { attachment_id: string, client_request_id: string }, ['attachment_id', 'client_request_id'], false)

function harness(definitions: Tool[], respond: (name: string, args: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>, bindings: RuntimeResourceBinding[] = [], failPersist = false, observation?: DesktopObservationContext) {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const persisted = new Map<string, PreparedCall>()
  const phases: string[] = []
  const mapped = mapMCPTools(definitions, async (tool, args) => {
    calls.push({ name: tool.name, args: structuredClone(args) })
    const output = await respond(tool.name, args)
    return { content: [{ type: 'text', text: JSON.stringify(output) }], structuredContent: output, ...(output.error ? { isError: true } : {}) }
  })
  const mcp = { ...mapped, originalName: (name: string) => mapped.originalNames.get(name) ?? null, close: async () => {}, readOnly: (name: string) => definitions.find((tool) => tool.name === name)?.annotations?.readOnlyHint === true }
  const tools = prepareBuiltinTools({ ...mcp, tools: bindRuntimeResourceTools(mcp, bindings) }, {
    runID: 'run', generation: 2, bindings, desktop: observation,
    progress: (_id, _name, phase) => { phases.push(phase) },
    persist: async (record) => { if (failPersist) throw new Error('disk'); persisted.set(`${record.tool_call_id}:${record.step}`, structuredClone(record)) },
    lookup: async (id, step) => persisted.get(`${id}:${step}`),
  })
  return { calls, persisted, mapped, phases, tool: (name: string) => tools.find((tool) => mcp.originalName(tool.name) === name)!,
    run: (name: string, id: string, args: Record<string, unknown>) => tools.find((tool) => mcp.originalName(tool.name) === name)!.execute(id, args),
  }
}
function output(result: AgentToolResult<unknown>) { assert.ok(isMCPToolDetails(result.details)); return result.details.result.structuredContent as Record<string, unknown> }

test('执行环境修改要求已读版本和完整关联范围，重试沿用原请求且不持久化变量', async () => {
  const get = definition('termous.environments.get', { id: string }, ['id'])
  const update = definition('termous.environments.templates.update', {
    id: string, expected_revision: integer, client_request_id: string, impact_token: string,
    env_set: { type: 'object', additionalProperties: string }, path_entries: { type: 'array', items: string },
  }, ['id', 'expected_revision', 'client_request_id', 'impact_token'], false)
  const h = harness([get, update], name => name === get.name
    ? { item: { id: 'template', revision: 4, impact_token: 'a'.repeat(64) } }
    : { id: 'template', revision: 5 })
  const args = { id: 'template', env_set: { FLAG: 'private-value' }, path_entries: ['/private-path'] }
  assert.equal((output(await h.run(update.name, 'before', args)).error as { code: string }).code, 'AGENT_READ_REQUIRED')
  await h.run(get.name, 'get', { id: args.id })
  await h.run(update.name, 'update', args)
  await h.run(update.name, 'update', args)
  assert.equal(h.calls[1]?.args.expected_revision, 4)
  assert.equal(h.calls[1]?.args.impact_token, 'a'.repeat(64))
  assert.match(String(h.calls[1]?.args.client_request_id), /^agt_[a-f0-9]{48}$/u)
  assert.deepEqual(h.calls[1]?.args, h.calls[2]?.args)
  assert.doesNotMatch(JSON.stringify([...h.persisted.values()]), /private-/u)
  assert.equal((output(await h.run(update.name, 'after', args)).error as { code: string }).code, 'AGENT_READ_REQUIRED')
  assert.deepEqual(h.calls.map(call => call.name), [get.name, update.name, update.name])
})

test('配置已有更新时，仅刷新关联列表不能覆盖新版配置或读取变量', async () => {
  const get = definition('termous.environments.get', { id: string }, ['id'])
  const links = definition('termous.environments.templates.bindings.list', { id: string }, ['id'])
  const revision = { expected_revision: integer, client_request_id: string, id: string }
  const update = definition('termous.environments.templates.update', { ...revision, name: string, impact_token: string }, ['id'], false)
  const remove = definition('termous.environments.templates.delete', { ...revision, impact_token: string }, ['id'], false)
  const unlink = definition('termous.environments.templates.bindings.update', {
    ...revision, impact_token: string, remove: { type: 'array', items: string },
  }, ['id'], false)
  const values = definition('termous.environments.values.read', { ...revision, include_path_entries: { type: 'boolean' } }, ['id'])
  const h = harness([get, links, update, values, remove, unlink], name => name === get.name
    ? { item: { id: 'template', revision: 4, impact_token: 'a'.repeat(64) } }
    : { bindings: { revision: 5, impact_token: 'b'.repeat(64), items: [] } })
  await h.run(get.name, 'get', { id: 'template' })
  await h.run(links.name, 'list', { id: 'template' })
  const edit = output(await h.run(update.name, 'edit', { id: 'template', name: 'new' }))
  const read = output(await h.run(values.name, 'read', { id: 'template', include_path_entries: true }))
  const deletion = output(await h.run(remove.name, 'delete', { id: 'template' }))
  const change = output(await h.run(unlink.name, 'unlink', { id: 'template', remove: ['binding'] }))
  for (const response of [edit, read, deletion, change]) assert.equal((response.error as { code: string })?.code, 'AGENT_READ_REQUIRED')
  assert.deepEqual(h.calls.map(call => call.name), [get.name, links.name])
})

test('一次核验全部 64 个目标不挤掉模板版本，也不隐式重新查询已确认路由', async () => {
  const get = definition('termous.environments.get', { id: string }, ['id'])
  const profiles = { type: 'array', items: string }
  const check = definition('termous.environments.targets.check', { ssh_profile_ids: profiles })
  const link = definition('termous.environments.templates.bindings.update', {
    id: string, expected_revision: integer, client_request_id: string, impact_token: string, add: profiles,
    route_tokens: { type: 'object', additionalProperties: string },
  }, ['id', 'add', 'impact_token', 'expected_revision', 'route_tokens', 'client_request_id'], false)
  const ids = Array.from({ length: 64 }, (_, i) => 'profile-' + i)
  const targets = ids.map(ssh_profile_id => ({ ssh_profile_id, route_token: 'a'.repeat(64) }))
  for (const checkFirst of [true, false]) {
    const h = harness([get, check, link], name => name === get.name
      ? { item: { id: 'template', revision: 4, impact_token: 'b'.repeat(64) } }
      : name === check.name ? { targets } : { id: 'template', revision: 5 })
    if (checkFirst) await h.run(check.name, 'check', { ssh_profile_ids: ids })
    await h.run(get.name, 'get', { id: 'template' })
    if (!checkFirst) await h.run(check.name, 'check', { ssh_profile_ids: ids })
    const receipt = output(await h.run(link.name, 'link', { id: 'template', add: ids }))
    assert.equal(receipt.revision, 5)
    assert.equal(h.calls.length, 3)
    assert.equal(Object.keys(h.calls[2]!.args.route_tokens as object).length, ids.length)
  }
})

test('专属预设从绑定目标准备路由，禁止切换到其他 SSH 配置', async () => {
  const check = definition('termous.environments.targets.check', { ssh_profile_ids: { type: 'array', items: string } })
  const create = definition('termous.environments.presets.create', {
    name: string, ssh_profile_id: string, client_request_id: string, route_tokens: { type: 'object', additionalProperties: string },
  }, ['name', 'ssh_profile_id', 'client_request_id', 'route_tokens'], false)
  const h = harness([check, create], name => name === check.name
    ? { targets: [{ ssh_profile_id: 'profile', route_token: 'b'.repeat(64) }] }
    : { id: 'preset', revision: 1 }, [{ kind: 'ssh_profile', host_id: 'host', host_name: 'Host', ssh_profile_id: 'profile',
      ssh_profile_name: 'SSH', platform: 'linux', bound_at: '2026-10-24T00:00:00Z' }])
  const args = { name: 'preset' }
  const wrong = output(await h.run(create.name, 'wrong', { ...args, ssh_profile_id: 'other' }))
  assert.equal((wrong.error as { code: string }).code, 'AGENT_RESOURCE_BINDING_MISMATCH')
  await h.run(create.name, 'create', args)
  await h.run(create.name, 'create', args)
  assert.deepEqual(h.calls.map(v => v.name), [check.name, create.name, create.name])
  assert.deepEqual(h.calls[0]?.args, { ssh_profile_ids: ['profile'] })
  assert.equal(h.calls[1]?.args.ssh_profile_id, 'profile')
  assert.deepEqual(h.calls[1]?.args.route_tokens, { profile: 'b'.repeat(64) })
  assert.deepEqual(h.calls[1]?.args, h.calls[2]?.args)
})

test('路由已改变的预设需要显式核对新目标，其他创建操作的内部查询不作确认', async () => {
  const check = definition('termous.environments.targets.check', { ssh_profile_ids: { type: 'array', items: string } })
  const get = definition('termous.environments.get', { id: string }, ['id'])
  const fields = { client_request_id: string, route_tokens: { type: 'object', additionalProperties: string } }
  const create = definition('termous.environments.presets.create', { ...fields, name: string, ssh_profile_id: string }, ['name'], false)
  const patch = definition('termous.environments.presets.update', { ...fields, id: string, name: string, expected_revision: integer }, ['id'], false)
  const h = harness([check, get, create, patch], name => name === check.name
    ? { targets: [{ ssh_profile_id: 'profile', route_token: 'c'.repeat(64) }] }
    : name === get.name ? { item: { id: 'preset', revision: 1, route_changed: true, ssh_profile_ids: ['profile'] } }
      : { id: name === create.name ? 'other' : 'preset', revision: 2 })
  await h.run(create.name, 'create', { name: 'other', ssh_profile_id: 'profile' })
  await h.run(get.name, 'get', { id: 'preset' })
  const args = { id: 'preset', name: 'new' }
  const blocked = output(await h.run(patch.name, 'blocked', args))
  assert.equal((blocked.error as { code: string }).code, 'AGENT_READ_REQUIRED')
  assert.deepEqual(h.calls.map(v => v.name), [check.name, create.name, get.name])
  await h.run(check.name, 'check', { ssh_profile_ids: ['profile'] })
  await h.run(patch.name, 'patch', args)
  assert.deepEqual(h.calls[h.calls.length - 1]?.args.route_tokens, { profile: 'c'.repeat(64) })
})

test('未固定预设时仅使用对应 SSH 会话已列出的环境版本', async () => {
  const get = definition('termous.sessions.get', { session_id: string }, ['session_id'])
  const list = definition('termous.commands.presets.list', { session_id: string }, ['session_id'])
  const create = definition('termous.commands.contexts.create', {
    session_id: string, client_request_id: string, preset_id: string, expected_revision: integer,
  }, ['session_id', 'client_request_id'], false)
  const h = harness([list, create, get], (name, args) => name === get.name
    ? { session: { id: args.session_id, phase: 'ready', status: 'connected' } }
    : name === list.name ? { items: [{ preset_id: 'preset', revision: 7 }] } : { context: {} })
  await h.run(list.name, 'list', { session_id: 'one' })
  const wrong = output(await h.run(create.name, 'wrong', { session_id: 'two', preset_id: 'preset' }))
  assert.equal((wrong.error as { code: string }).code, 'AGENT_READ_REQUIRED')
  await h.run(create.name, 'selected', { session_id: 'one', preset_id: 'preset' })
  assert.equal(h.calls.filter(v => v.name === create.name).length, 1)
  assert.equal(h.calls[h.calls.length - 1]?.args.expected_revision, 7)
})

test('挂载配置按已读版本修改并使用稳定请求标识', async () => {
  const read = definition('termous.mounts.profiles.get', { profile_id: string }, ['profile_id'])
  const patchShape = { type: 'object', properties: { name: string }, required: ['name'], additionalProperties: false }
  const update = definition('termous.mounts.profiles.update', {
    profile_id: string, patch: patchShape, expected_updated_at: string, client_request_id: string,
  }, ['profile_id', 'patch', 'expected_updated_at', 'client_request_id'], false)
  const version = '2026-12-05T00:00:00Z'
  const h = harness([read, update], () => ({ result: { profile_id: 'mount-profile', updated_at: version } }))
  const args = { profile_id: 'mount-profile', patch: { name: 'Team' } }
  const missing = output(await h.run(update.name, 'no-read', args))
  assert.equal((missing.error as { code: string }).code, 'AGENT_READ_REQUIRED')
  assert.equal(h.calls.length, 0)
  await h.run(read.name, 'read', { profile_id: 'mount-profile' })
  await h.run(update.name, 'update', args)
  await h.run(update.name, 'update', args)
  assert.equal(h.calls[1]?.args.expected_updated_at, version)
  assert.match(String(h.calls[1]?.args.client_request_id), /^agt_[a-f0-9]{48}$/u)
  assert.deepEqual(h.calls[1]?.args, h.calls[2]?.args)
})

test('桌面只读查询自动选择唯一已连接目标，但不为查询创建连接', async () => {
  const list = definition('termous.desktops.list', {})
  const h = harness([get, list], (name) => name === list.name ? { sessions: [session] } : { session })
  assert.ok(output(await h.run(get.name, 'read', {})).session)
  assert.deepEqual(h.calls.map((v) => v.name), [list.name, get.name, get.name])
  assert.equal(h.calls[h.calls.length - 1]!.args.session_id, session.id)
  const ambiguous = harness([get, list], () => ({ sessions: [session, { ...session, id: 'other' }] }))
  assert.equal((output(await ambiguous.run(get.name, 'read', {})).error as { code: string }).code, 'AGENT_TARGET_SELECTION_REQUIRED')
  assert.equal(ambiguous.calls.length, 1)
})

test('绑定桌面运行固定脚本只需业务参数，准备不申请即时授权', async () => {
  const start = definition('termous.desktop_workflows.runs.start', { script_id: string, version: integer, session_id: string, connection_generation: integer, client_request_id: string, parameters: { type: 'object' } }, ['script_id', 'version', 'client_request_id'], false)
  const read = definition('termous.desktop_workflows.get', { script_id: string }, ['script_id'])
  const h = harness([get, read, start], (name) => name === get.name ? { session } : name === read.name ? { detail: { script: { id: 'script', revision: 9 }, version: { number: 8 } } } : { run: { id: 'workflow', version: 8, state: 'preparing' } }, [desktop])
  const result = await h.run(start.name, 'call', { script_id: 'script', parameters: {} })
  assert.ok(output(result).run)
  assert.deepEqual(h.calls.map((v) => v.name), [read.name, get.name, start.name])
  assert.equal(h.calls[2].args.version, 8)
  assert.equal(h.calls[2].args.session_id, 'desktop')
  assert.equal(h.calls[2].args.connection_generation, 3)
  assert.match(String(h.calls[2].args.client_request_id), /^agt_[a-f0-9]{48}$/u)
})

test('截图后点击自动取得授权且保留模型观察的截图与桌面坐标', async () => {
  const h = harness([get, attach, capture, control, click], (name, args) => name === get.name ? args.session_id ? { session } : { attachment }
    : name === attach.name ? { attachment } : name === capture.name ? { capture: { screenshot_id: 'shot' } }
      : name === control.name ? { control: { attachment: { ...attachment, grant: { id: 'grant' } } } } : { operation: { state: 'accepted' } }, [desktop])
  await h.run(capture.name, 'observe', {})
  await h.run(click.name, 'click', { screenshot_id: 'shot', coordinate_space: 'desktop', x: 420, y: 260 })
  const input = h.calls[h.calls.length - 1]!.args
  assert.equal(input.grant_id, 'grant')
  assert.equal(input.attachment_id, 'attachment')
  assert.equal(input.screenshot_id, 'shot')
  assert.equal(input.x, 420)
  assert.equal(h.calls.filter((v) => v.name === capture.name).length, 1)
})

test('未知或历史截图要求重新观察，不悄悄截图后继续旧坐标', async () => {
  const h = harness([get, attach, capture, control, click], () => ({}), [desktop])
  const result = output(await h.run(click.name, 'click', { screenshot_id: 'old', x: 10, y: 20 }))
  assert.equal((result.error as { code: string }).code, 'AGENT_OBSERVATION_REQUIRED')
  assert.equal(h.calls.length, 0)
})

test('审批终止立即返回用户处理，不重复申请或派发输入', async () => {
  for (const state of ['rejected', 'expired', 'cancelled']) {
    const h = harness([get, attach, capture, control, click], (name, args) => name === get.name ? args.session_id ? { session } : { attachment }
      : name === attach.name ? { attachment } : name === capture.name ? { capture: { screenshot_id: 'shot' } }
        : { control: { approval: { id: 'approval', state } } }, [desktop])
    await h.run(capture.name, 'observe', {})
    const result = output(await h.run(click.name, 'click', { screenshot_id: 'shot', x: 10, y: 20 }))
    const error = result.error as { code: string; execution: { recovery: { kind: string } } }
    assert.equal(error.code, 'AGENT_CONTROL_APPROVAL_STOPPED')
    assert.equal(error.execution.recovery.kind, 'user_action')
    assert.equal(h.calls.filter((call) => call.name === control.name).length, 1)
    assert.equal(h.calls.filter((call) => call.name === click.name).length, 0)
  }
})

test('人工审批未完成时调用保持等待，批准后只派发一次原点击', async () => {
  let approve!: (value: Record<string, unknown>) => void
  const approval = new Promise<Record<string, unknown>>((resolve) => { approve = resolve })
  let request!: () => void
  const requested = new Promise<void>((resolve) => { request = resolve })
  const h = harness([get, attach, capture, control, click], (name, args) => name === get.name ? args.session_id ? { session } : { attachment }
    : name === attach.name ? { attachment } : name === capture.name ? { capture: { screenshot_id: 'shot' } }
      : name === control.name ? (request(), approval) : { operation: { state: 'accepted' } }, [desktop])
  await h.run(capture.name, 'observe', {})
  let completed = false
  const pending = h.run(click.name, 'click', { screenshot_id: 'shot', x: 10, y: 20 }).then((result) => { completed = true; return result })
  await requested
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(completed, false)
  assert.equal(h.phases[h.phases.length - 1], 'waiting')
  assert.equal(h.calls.filter((v) => v.name === click.name).length, 0)
  approve({ control: { approval: { state: 'approved' }, attachment: { ...attachment, grant: { id: 'grant' } } } })
  assert.ok(output(await pending).operation)
  assert.equal(h.calls.filter((v) => v.name === click.name).length, 1)
  assert.equal(h.calls[h.calls.length - 1]!.args.screenshot_id, 'shot')
  assert.equal(h.phases[h.phases.length - 1], 'executing')
})

test('授权获取失败保留原错误，已完成但失效的授权要求重读，不再等待批准', async () => {
  for (const state of ['dispatch_conflict', 'approved']) {
    const h = harness([get, attach, capture, control, click], (name, args) => name === get.name ? args.session_id ? { session } : { attachment }
      : name === attach.name ? { attachment } : name === capture.name ? { capture: { screenshot_id: 'shot' } }
        : { control: { approval: { id: 'approval', state, error_code: 'desktop_capability_unsupported', error_message: '执行端不支持安全交接' } } }, [desktop])
    await h.run(capture.name, 'observe', {})
    const result = output(await h.run(click.name, 'click', { screenshot_id: 'shot', x: 10, y: 20 }))
    const error = result.error as { code: string; message: string; execution: { dispatch: string; recovery: { kind: string } } }
    assert.equal(error.code, state === 'approved' ? 'AGENT_CONTROL_GRANT_UNAVAILABLE' : 'desktop_capability_unsupported')
    assert.equal(error.execution.recovery.kind, state === 'approved' ? 'reread' : 'user_action')
    assert.equal(error.execution.dispatch, 'not_started')
    if (state === 'dispatch_conflict') assert.equal(error.message, '执行端不支持安全交接')
    assert.equal(h.calls.filter((v) => v.name === control.name).length, 1)
    assert.equal(h.calls.filter((v) => v.name === click.name).length, 0)
  }
})

test('传输恢复复用身份，两次明确的新操作使用不同身份', async () => {
  const create = definition('termous.snippets.create', { name: string, command: string, client_request_id: string }, ['name', 'command', 'client_request_id'], false)
  const h = harness([create], () => ({ snippet: { id: 'snippet', updated_at: 'time' } }))
  const args = { name: 'Example', command: 'pwd' }
  await h.run(create.name, 'call1', args)
  await h.run(create.name, 'call1', args)
  await h.run(create.name, 'call2', args)
  assert.equal(h.calls[0].args.client_request_id, h.calls[1].args.client_request_id)
  assert.notEqual(h.calls[0].args.client_request_id, h.calls[2].args.client_request_id)
  assert.ok(!JSON.stringify([...h.persisted.values()]).includes('pwd'))
})

test('准备记录保存失败阻止实际写入', async () => {
  const create = definition('termous.snippets.create', { name: string, client_request_id: string }, ['name', 'client_request_id'], false)
  const h = harness([create], () => ({}), [], true)
  await assert.rejects(h.run(create.name, 'call', { name: 'Example' }), /disk/u)
  assert.equal(h.calls.length, 0)
})

test('缺少修订要求先读取，已读修订冲突不自动覆盖', async () => {
  const read = definition('termous.snippets.get', { snippet_id: string }, ['snippet_id'])
  const update = definition('termous.snippets.update', { snippet_id: string, name: string, client_request_id: string, expected_updated_at: string }, ['snippet_id', 'name', 'client_request_id', 'expected_updated_at'], false)
  const h = harness([read, update], (name) => name === read.name ? { snippet: { id: 'snippet', updated_at: 'before' } } : { error: { code: 'CONFLICT' } })
  assert.equal((output(await h.run(update.name, 'first', { snippet_id: 'snippet', name: 'new' })).error as { code: string }).code, 'AGENT_READ_REQUIRED')
  await h.run(read.name, 'read', { snippet_id: 'snippet' })
  await h.run(update.name, 'update', { snippet_id: 'snippet', name: 'new' })
  assert.equal(h.calls[h.calls.length - 1]!.args.expected_updated_at, 'before')
  assert.equal(h.calls.length, 2)
})

test('计划任务准备保留读取到的哈希修订，原调用重试不采用新修订', async () => {
  const read = definition('termous.remoteops.crontab.get', { session_id: string }, ['session_id'])
  const create = definition('termous.remoteops.crontab.jobs.create', { session_id: string, command: string, expected_revision: string, client_request_id: string }, ['session_id', 'command', 'expected_revision', 'client_request_id'], false)
  const inspect = definition('termous.sessions.get', { session_id: string }, ['session_id'])
  let revision = 'a1'.repeat(32)
  const h = harness([read, create, inspect], (name) => name === inspect.name ? { session: { id: 'ssh', status: 'connected', phase: 'ready' } }
    : name === read.name ? { crontab: { revision } } : { approval: { state: 'pending' } })
  await h.run(read.name, 'read', { session_id: 'ssh' })
  const args = { session_id: 'ssh', command: 'printf fixture' }
  await h.run(create.name, 'create', args)
  assert.equal(h.persisted.get('create:dispatch')?.values.expected_revision, revision)
  revision = 'b2'.repeat(32)
  await h.run(read.name, 'reread', { session_id: 'ssh' })
  await h.run(create.name, 'create', args)
  const mutations = h.calls.filter((call) => call.name === create.name)
  assert.equal(mutations.length, 2)
  assert.deepEqual(mutations[1]!.args, mutations[0]!.args)
  assert.equal(mutations[0]!.args.expected_revision, 'a1'.repeat(32))
  assert.ok(!JSON.stringify([...h.persisted.values()]).includes(args.command))
})

test('多个文件会话返回候选，禁止猜测目标', async () => {
  const list = definition('termous.files.sessions.list', {})
  const stat = definition('termous.files.stat', { file_session_id: string, expected_connection_generation: integer, path: string }, ['file_session_id', 'expected_connection_generation', 'path'])
  const h = harness([list, stat], () => ({ sessions: ['one', 'two'].map((id) => ({ id, owned_by_client: true, status: 'connected' })) }))
  const result = output(await h.run(stat.name, 'stat', { path: '/tmp/example' }))
  assert.equal((result.error as { code: string }).code, 'AGENT_TARGET_SELECTION_REQUIRED')
  assert.equal(h.calls.length, 1)
})

test('内置 Schema 隐藏机械身份，外部完整 Schema 保持原样', () => {
  const h = harness([click], () => ({}))
  const original = h.mapped.tools[0].parameters as { required: string[] }
  const simplified = h.tool(click.name).parameters as { required: string[]; properties: Record<string, unknown> }
  assert.ok(original.required.includes('grant_id'))
  assert.ok(!('grant_id' in simplified.properties))
  assert.ok(!('client_request_id' in simplified.properties))
  assert.ok(simplified.required.includes('screenshot_id'))
})

test('准备快照有界且不存正文', () => {
  const cache = new PreparationSnapshots()
  for (let i = 0; i < 1000; i++) cache.remember(`revision:${i}`, { version: i })
  assert.equal(cache.read('revision:0'), undefined)
  assert.equal(cache.read('revision:935'), undefined)
  assert.deepEqual(cache.read('revision:936'), { version: 936 })
})

test('重连允许已断开的所属文件会话，不创建另一条连接', async () => {
  const get = definition('termous.files.sessions.get', { file_session_id: string }, ['file_session_id'])
  const reconnect = definition('termous.files.sessions.reconnect', { file_session_id: string, client_request_id: string }, ['file_session_id', 'client_request_id'], false)
  const h = harness([get, reconnect], (name) => ({ session: { id: 'files', owned_by_client: true, status: name === get.name ? 'disconnected' : 'connecting', connection_generation: 4 } }))
  assert.ok(output(await h.run(reconnect.name, 'reconnect', { file_session_id: 'files' })).session)
  assert.deepEqual(h.calls.map((c) => c.name), [get.name, reconnect.name])
})

test('编辑重传固定初次读取修订，即使后续读取已经改变', async () => {
  let revision = 'before'
  const read = definition('termous.snippets.get', { snippet_id: string }, ['snippet_id'])
  const update = definition('termous.snippets.update', { snippet_id: string, name: string, client_request_id: string, expected_updated_at: string }, ['snippet_id', 'name', 'client_request_id', 'expected_updated_at'], false)
  const h = harness([read, update], (name) => name === read.name ? { snippet: { id: 'snippet', updated_at: revision } } : { error: { code: 'CONFLICT' } })
  await h.run(read.name, 'read1', { snippet_id: 'snippet' })
  await h.run(update.name, 'edit', { snippet_id: 'snippet', name: 'new' })
  revision = 'after'
  await h.run(read.name, 'read2', { snippet_id: 'snippet' })
  await h.run(update.name, 'edit', { snippet_id: 'snippet', name: 'new' })
  assert.equal(h.calls[h.calls.length - 1]!.args.expected_updated_at, 'before')
})

test('输入响应丢失只查询原操作，跨执行代次不会恢复旧授权', async () => {
  const operation = definition('termous.desktops.operations.get', { attachment_id: string, client_request_id: string }, ['attachment_id', 'client_request_id'])
  const h = harness([get, attach, capture, control, click, operation], (name, args) => {
    if (name === get.name) return args.session_id ? { session } : { attachment }
    if (name === attach.name) return { attachment }
    if (name === capture.name) return { capture: { screenshot_id: 'shot' } }
    if (name === control.name) return { control: { attachment: { ...attachment, grant: { id: 'grant' } } } }
    if (name === click.name) throw new Error('lost response')
    return { operation: { id: args.client_request_id, state: 'uncertain' } }
  }, [desktop])
  await h.run(capture.name, 'observe', {})
  const lost = output(await h.run(click.name, 'click', { screenshot_id: 'shot', x: 1, y: 1 }))
  assert.equal((lost.error as { code: string }).code, 'desktop_input_uncertain')
  await h.run(operation.name, 'query', { tool_call_id: 'click' })
  assert.equal(h.calls.filter((v) => v.name === click.name).length, 1)
  const prepared = h.persisted.get('click:dispatch')!
  assert.equal(h.calls[h.calls.length - 1]!.args.client_request_id, prepared.request_id)
  prepared.generation = 1
  const before = h.calls.length
  const stale = output(await h.run(operation.name, 'query-old', { tool_call_id: 'click' }))
  assert.equal((stale.error as { code: string }).code, 'AGENT_OPERATION_OUTCOME_UNAVAILABLE')
  assert.equal(h.calls.length, before)
  prepared.operation_result = { client_request_id: prepared.request_id, state: 'accepted' }
  const completed = output(await h.run(operation.name, 'query-receipt', { tool_call_id: 'click' }))
  assert.equal((completed.operation as { state: string }).state, 'accepted')
  assert.equal(h.calls.length, before)
})

test('控件动作响应丢失和重入都只读核查原请求', async () => {
  const action = definition('termous.desktops.elements.action', { attachment_id: string, client_request_id: string,
    action: { type: 'object', oneOf: [{ type: 'object', properties: { kind: { type: 'string', enum: ['expand'] } },
      required: ['kind'], additionalProperties: false }] } }, ['attachment_id', 'client_request_id', 'action'], false)
  const receipt = definition('termous.desktops.elements.operations.get', { attachment_id: string, client_request_id: string },
    ['attachment_id', 'client_request_id'])
  const h = harness([action, receipt], (name, args) => {
    if (name === action.name) throw new Error('响应丢失')
    return { element_operation: { client_request_id: args.client_request_id, delivery: 'delivered' } }
  })
  const input = { attachment_id: 'window', action: { kind: 'expand' } }
  const recovered = output(await h.run(action.name, 'expand', input))
  const request = h.calls[0]!.args.client_request_id
  assert.match(String(request), /^agt_[a-f0-9]{48}$/u)
  assert.deepEqual(h.calls.map(call => call.name), [action.name, receipt.name])
  assert.deepEqual(h.calls[1]!.args, { attachment_id: 'window', client_request_id: request })
  assert.deepEqual(recovered.element_operation, { client_request_id: request, delivery: 'delivered' })
  assert.deepEqual(output(await h.run(action.name, 'expand', input)), recovered)
  assert.equal(h.calls.filter(call => call.name === action.name).length, 1)
})

test('控件动作回执仍待处理时保留原请求身份供后续核查', async () => {
  const action = definition('termous.desktops.elements.action', { attachment_id: string, client_request_id: string, action: { type: 'object' } },
    ['attachment_id', 'client_request_id', 'action'], false)
  const receipt = definition('termous.desktops.elements.operations.get', { attachment_id: string, client_request_id: string },
    ['attachment_id', 'client_request_id'])
  const h = harness([action, receipt], (name, args) => {
    if (name === action.name) throw new Error('响应丢失')
    return { element_operation: { client_request_id: args.client_request_id, pending: true } }
  })
  const lost = output(await h.run(action.name, 'set', { attachment_id: 'window', action: { kind: 'set_value', value: '' } }))
  const { code, execution } = lost.error as { code: string; execution: { request_id: string; recovery: { tool: string; arguments: Record<string, unknown> } } }
  assert.equal(code, 'desktop_input_uncertain')
  assert.equal(execution.recovery.tool, receipt.name)
  assert.deepEqual(execution.recovery.arguments, { attachment_id: 'window', client_request_id: execution.request_id })
  assert.deepEqual(h.calls[h.calls.length - 1]!.args, execution.recovery.arguments)
  assert.deepEqual(h.calls.map(call => call.name), [action.name, receipt.name])
})

const localWindow = { kind: 'host_desktop' as const, instance_id: 'core', host: { kind: 'window' as const, id: 'window-1', title: '编辑器', generation: 2 } }
const windowTools = {
  sources: definition('termous.desktops.sources', { kind: string }),
  attach: definition(attach.name, { target: { type: 'object' }, window_ref: string, client_request_id: string }, ['client_request_id'], false),
  inspect: definition('termous.desktops.elements.inspect', { attachment_id: string, query: string }, ['attachment_id']),
  read: definition('termous.desktops.elements.read', { attachment_id: string, selector: { type: 'object' } }, ['attachment_id', 'selector']),
  action: definition('termous.desktops.elements.action', { attachment_id: string, client_request_id: string, selector: { type: 'object' }, action: { type: 'object' } },
    ['attachment_id', 'client_request_id', 'selector', 'action'], false),
  management: definition('termous.desktops.windows.action', { attachment_id: string, client_request_id: string, grant_id: string, action: string },
    ['attachment_id', 'client_request_id', 'grant_id', 'action'], false),
  receipt: definition('termous.desktops.operations.get', { attachment_id: string, client_request_id: string, operation_kind: string }, ['attachment_id', 'client_request_id']),
}

test('选窗后在附着期间关闭目标时要求重新选窗', async () => {
  const { sources, attach, inspect } = windowTools
  const binding = { kind: 'host_desktop' as const, desktop_target: localWindow, host_name: '' as const, bound_at: '2026-12-03T00:00:00Z' } satisfies RuntimeResourceBinding
  const h = harness(Object.values(windowTools), name => {
    if (name === sources.name) return { sources: [{ target: localWindow }] }
    if (name === attach.name) return { attachment: { id: 'ended', target: localWindow, state: 'failed', reason: 'desktop_generation_stale' } }
    assert.fail(`不应调用 ${name}`)
  }, [binding])
  const result = output(await h.run(inspect.name, 'inspect-closed', {}))
  assert.equal((result.error as { code: string }).code, 'AGENT_WINDOW_SELECTION_REQUIRED')
  assert.deepEqual(h.calls.map(call => call.name), [sources.name, attach.name])
})

test('绑定 Agent 用目录短引用选窗，共用附着读写控件并核查原回执', async () => {
  const { sources, attach, inspect, read, action, receipt } = windowTools
  const other = { ...localWindow, host: { ...localWindow.host, id: 'same-title' } }
  const view = { id: 'attached-window', target: localWindow, state: 'ready', capabilities: { screenshot: true } }
  const binding = { kind: 'host_desktop' as const, desktop_target: localWindow, host_name: '' as const, bound_at: '2026-12-03T00:00:00Z' } satisfies RuntimeResourceBinding
  const h = harness([get, control, ...Object.values(windowTools)], (name, args) => {
    if (name === sources.name) return { sources: [{ window_ref: 'win_first', target: localWindow }, { window_ref: 'win_other', target: other }] }
    if (name === attach.name) return { attachment: view }
    if (name === inspect.name) return { element_tree: { nodes: [] } }
    if (name === read.name) return { element_read: { value: '' } }
    if (name === receipt.name) return { element_operation: { client_request_id: args.client_request_id, delivery: 'confirmed' } }
    if (name === action.name) throw new Error('动作响应丢失')
    assert.fail(`不应调用 ${name}`)
  }, [binding])
  await h.run(sources.name, 'sources', { kind: 'window' })
  assert.equal((output(await h.run(attach.name, 'invalid-ref', { window_ref: 'win_other' })).error as { code: string }).code, 'AGENT_RESOURCE_BINDING_MISMATCH')
  await h.run(attach.name, 'select', { window_ref: 'win_first' })
  await h.run(inspect.name, 'inspect', { query: '文档' })
  const selector = { role: 'textfield', native_id: 'editor' }
  assert.deepEqual(output(await h.run(read.name, 'read', { selector })).element_read, { value: '' })
  const args = { selector, action: { kind: 'clear' } }
  const delivered = output(await h.run(action.name, 'action', args))
  assert.equal((delivered.element_operation as { delivery: string }).delivery, 'confirmed')
  assert.deepEqual(output(await h.run(action.name, 'action', args)), delivered)
  assert.deepEqual(output(await h.run(receipt.name, 'query', { tool_call_id: 'action' })), delivered)
  assert.deepEqual(h.calls.map(call => call.name), [sources.name, attach.name, inspect.name, read.name, action.name, receipt.name, receipt.name, receipt.name])
  assert.equal((h.calls[1]!.args.target as typeof localWindow).host.id, localWindow.host.id)
  for (const call of h.calls.slice(2)) assert.equal(call.args.attachment_id, view.id)
  for (const call of h.calls.slice(5)) assert.deepEqual(call.args, {
    attachment_id: view.id, client_request_id: h.calls[4]!.args.client_request_id, operation_kind: 'element',
  })
  const saved = h.persisted.get('action:dispatch')!
  saved.element_operation_result = delivered.element_operation as Record<string, unknown>
  const before = h.calls.length
  assert.deepEqual(output(await h.run(action.name, 'action', args)), delivered)
  assert.deepEqual(output(await h.run(receipt.name, 'recorded-query', { tool_call_id: 'action' })), delivered)
  assert.equal(h.calls.length, before)
})

test('最小化窗口先在原附着取得授权并还原，随后可用同一附着截图', async () => {
  const { sources, attach, management } = windowTools
  const view = { id: 'attached-window', target: {
    ...localWindow, host: { ...localWindow.host, window_state: 'minimized' },
  }, state: 'ready', capabilities: { window_restore_minimized: true } }
  const observation = new DesktopObservationContext('chat', 'core')
  const h = harness([get, control, capture, ...Object.values(windowTools)], (name, args) => {
    if (name === sources.name) return { sources: [{ window_ref: 'win_first', target: view.target }] }
    if (name === attach.name) return { attachment: view }
    assert.equal(args.attachment_id, view.id)
    if (name === get.name) return { attachment: view }
    if (name === control.name) return { control: { attachment: { grant: { id: 'grant' } } } }
    if (name === management.name) {
      assert.equal(args.action, 'restore_minimized')
      assert.equal(args.grant_id, 'grant')
      view.target.host.window_state = 'normal'
      return { operation: { state: 'accepted', client_request_id: args.client_request_id,
        window: { status: 'confirmed', after: { state: 'normal' } } } }
    }
    assert.equal(name, capture.name)
    assert.equal(view.target.host.window_state, 'normal')
    return { capture: { screenshot_id: 'fresh' } }
  }, [], false, observation)
  await h.run(sources.name, 'sources', { kind: 'window' })
  await h.run(attach.name, 'select', { window_ref: 'win_first' })
  const restored = output(await h.run(management.name, 'restore', { attachment_id: view.id, action: 'restore_minimized' }))
  assert.equal((restored.operation as { state: string }).state, 'accepted')
  assert.deepEqual(output(await h.run(capture.name, 'capture', { attachment_id: view.id })).capture, { screenshot_id: 'fresh' })
  assert.deepEqual(h.calls.filter(call => call.name !== get.name).map(call => call.name),
    [sources.name, attach.name, control.name, management.name, capture.name])
})

test('窗口管理先核对能力，失败的准备保留原窗口', async () => {
  const { sources, attach, inspect, management, receipt } = windowTools
  const view = { id: 'attached-window', target: localWindow, state: 'ready', capabilities: { window_management: true } }
  const observation = new DesktopObservationContext('chat', 'core')
  const h = harness([get, control, ...Object.values(windowTools)], (name, args) => {
    if (name === sources.name) return { sources: [{ window_ref: 'win_first', target: localWindow }] }
    if (name === attach.name) return { attachment: view }
    if (name === get.name) return { attachment: args.attachment_id === view.id ? view : { ...view, id: args.attachment_id,
      target: { ...localWindow, host: { ...localWindow.host, id: 'other' } } } }
    if (name === control.name) return { control: { attachment: { grant: { id: 'grant' } } } }
    if (name === receipt.name) return { operation: { client_request_id: args.client_request_id, state: 'accepted' } }
    if (name === management.name) throw new Error('窗口管理响应丢失')
    return { element_tree: { nodes: [] } }
  }, [], false, observation)
  await h.run(sources.name, 'sources', { kind: 'window' })
  await h.run(attach.name, 'select', { window_ref: 'win_first' })
  const unsupported = output(await h.run(management.name, 'restore', { action: 'restore_minimized' }))
  assert.equal((unsupported.error as { code: string }).code, 'AGENT_DESKTOP_CAPABILITY_UNSUPPORTED')
  assert.equal(h.calls.some(call => call.name === control.name || call.name === management.name), false)
  assert.ok(output(await h.run(management.name, 'wrong', { action: 'minimize', attachment_id: 'other' })).error)
  await h.run(inspect.name, 'inspect', {})
  assert.equal(h.calls[h.calls.length - 1]?.args.attachment_id, view.id)
  assert.equal((observation.current() as typeof localWindow).host.id, localWindow.host.id)
  const minimized = output(await h.run(management.name, 'minimize', { action: 'minimize' }))
  assert.deepEqual(output(await h.run(management.name, 'minimize', { action: 'minimize' })), minimized)
  assert.equal(h.calls.filter(call => call.name === management.name).length, 1)
  assert.equal(h.calls.filter(call => call.name === control.name).length, 1)
  const dispatched = h.calls.find(call => call.name === management.name)!
  assert.deepEqual(h.calls[h.calls.length - 1]?.args, { attachment_id: dispatched.args.attachment_id, client_request_id: dispatched.args.client_request_id })
  h.persisted.get('minimize:dispatch')!.operation_result = minimized.operation as Record<string, unknown>
  const before = h.calls.length
  assert.deepEqual(output(await h.run(management.name, 'minimize', { action: 'minimize' })), minimized)
  assert.equal(h.calls.length, before)
})

test('SSH 精确绑定自动补充会话，命令与新请求身份保持显式且独立', async () => {
  const read = definition('termous.sessions.get', { session_id: string }, ['session_id'])
  const dispatch = definition('termous.commands.dispatch', { session_ids: { type: 'array', items: string }, command: string, client_request_id: string }, ['session_ids', 'command', 'client_request_id'], false)
  const binding = { kind: 'ssh_session', session_id: 'ssh', ssh_profile_id: 'profile', host_id: 'host', host_name: 'Host', platform: 'linux', bound_at: 'now' } satisfies RuntimeResourceBinding
  const h = harness([read, dispatch], (name) => name === read.name ? { session: { id: 'ssh', host_id: 'host', ssh_profile_id: 'profile', status: 'connected', phase: 'ready' } } : { task: { id: 'task' } }, [binding])
  await h.run(dispatch.name, 'dispatch', { command: 'pwd' })
  assert.deepEqual(h.calls[1]!.args.session_ids, ['ssh'])
  assert.equal(h.calls[1]!.args.command, 'pwd')
  assert.equal(h.calls.length, 2)
})

test('SSH 新建连接后必须等到命令运行环境就绪，识别失败时不发送命令', async () => {
  const list = definition('termous.sessions.list', {})
  const connect = definition('termous.sessions.connect', { ssh_profile_id: string }, [], false)
  const get = definition('termous.sessions.get', { session_id: string }, ['session_id'])
  const create = definition('termous.commands.contexts.create', { session_id: string, client_request_id: string, cwd: string }, ['session_id', 'client_request_id'], false)
  const dispatch = definition('termous.commands.dispatch', { session_ids: { type: 'array', items: string }, command: string, client_request_id: string }, ['session_ids', 'command', 'client_request_id'], false)
  const binding = { kind: 'ssh_profile', ssh_profile_id: 'profile', ssh_profile_name: 'Profile', host_id: 'host', host_name: 'Host', platform: 'linux', bound_at: 'now' } satisfies RuntimeResourceBinding
  const ready = { id: 'ssh', host_id: 'host', ssh_profile_id: 'profile', status: 'connected', phase: 'ready' }
  const states = ['probing', 'ready', 'unknown']
  const h = harness([list, connect, get, create, dispatch], name => {
    if (name === list.name) return { sessions: states.length === 3 ? [] : [ready] }
    if (name === connect.name) return { session: { ...ready, status: 'connecting' } }
    if (name === get.name) return { session: { ...ready, runtime_status: states.shift() } }
    return { context: { context_id: 'temporary' } }
  }, [binding])
  assert.ok(output(await h.run(create.name, 'create', { cwd: '/tmp' })).context)
  assert.deepEqual(h.calls.map(v => v.name), [list.name, connect.name, get.name, get.name, create.name])
  const result = output(await h.run(dispatch.name, 'dispatch', { command: 'pwd' }))
  assert.equal((result.error as { code: string }).code, 'AGENT_SSH_NOT_READY')
  assert.deepEqual(h.calls.slice(5).map(v => v.name), [list.name, get.name])
})

test('读取历史输出只接受原任务的明确会话，不按当前 SSH 绑定查询或建连', async () => {
  const read = definition('termous.commands.read_output', { task_id: string, session_id: string }, ['task_id', 'session_id'])
  const list = definition('termous.sessions.list', {})
  const connect = definition('termous.sessions.connect', { ssh_profile_id: string, client_request_id: string }, ['client_request_id'], false)
  const binding = { kind: 'ssh_profile', ssh_profile_id: 'profile', ssh_profile_name: 'Profile', host_id: 'host', host_name: 'Host',
    platform: 'windows', environment_preset_id: 'fixed', environment_preset_revision: 3, bound_at: 'now' } satisfies RuntimeResourceBinding
  const h = harness([read, list, connect], () => ({ output: 'done' }), [binding])
  assert.ok(output(await h.run(read.name, 'missing', { task_id: 'old' })).error)
  const args = { task_id: 'old', session_id: 'previous' }
  assert.equal(output(await h.run(read.name, 'history', args)).output, 'done')
  assert.deepEqual(h.calls, [{ name: read.name, args }])
})

test('固定环境的 Profile 自动建连后核验探测平台，仅派发原命令及精确会话', async () => {
  const list = definition('termous.sessions.list', {})
  const connect = definition('termous.sessions.connect', { ssh_profile_id: string, client_request_id: string }, ['client_request_id'], false)
  const get = definition('termous.sessions.get', { session_id: string }, ['session_id'])
  const create = definition('termous.commands.contexts.create', { session_id: string }, ['session_id'], false)
  const dispatch = definition('termous.commands.dispatch', {
    session_ids: { type: 'array', items: string }, command: string, client_request_id: string,
    context_id: string, target_contexts: { type: 'array' }, execution_mode: string,
  }, ['session_ids', 'command', 'client_request_id'], false)
  const binding = { kind: 'ssh_profile', ssh_profile_id: 'profile', ssh_profile_name: 'Profile', host_id: 'host', host_name: 'Host',
    platform: 'windows', environment_preset_id: 'fixed', environment_preset_revision: 3, bound_at: 'now' } satisfies RuntimeResourceBinding
  const ready = { id: 'ssh', host_id: 'host', ssh_profile_id: 'profile', status: 'connected', phase: 'ready', runtime_status: 'ready' }
  for (const runtime_platform of ['linux', 'windows']) {
    const h = harness([list, connect, get, create, dispatch], name => {
      if (name === list.name) return {}
      if (name === connect.name) return { session: { ...ready, status: 'connecting' } }
      if (name === get.name) return { session: { ...ready, runtime_platform } }
      return { task: { id: 'task' } }
    }, [binding])
    assert.equal(h.tool(create.name), undefined)
    assert.doesNotMatch(JSON.stringify(h.tool(dispatch.name).parameters), /context_id|target_contexts|execution_mode/u)
    assert.ok(output(await h.run(dispatch.name, 'bad', { command: 'pwd', context_id: 'other' })).error)
    assert.equal(h.calls.length, 0)
    const result = output(await h.run(dispatch.name, 'send', { command: 'pwd' }))
    assert.equal(h.calls[1]?.args.ssh_profile_id, 'profile')
    if (runtime_platform !== binding.platform) {
      assert.equal((result.error as { code: string }).code, 'AGENT_RESOURCE_BINDING_MISMATCH')
      assert.deepEqual(h.calls.map(v => v.name), [list.name, connect.name, get.name])
    } else {
      assert.ok(result.task)
      assert.deepEqual(h.calls.map(v => v.name), [list.name, connect.name, get.name, dispatch.name])
      const args = h.calls[3]!.args
      assert.match(String(args.client_request_id), /^agt_/u)
      assert.deepEqual(args, { command: 'pwd', session_ids: ['ssh'], client_request_id: args.client_request_id })
    }
  }
})

test('SSH 预设查询不为绑定的 Profile 自动创建连接', async () => {
  const list = definition('termous.sessions.list', {})
  const connect = definition('termous.sessions.connect', { ssh_profile_id: string }, [], false)
  const presets = definition('termous.commands.presets.list', { session_id: string }, ['session_id'])
  const binding = { kind: 'ssh_profile', ssh_profile_id: 'profile', ssh_profile_name: 'Profile', host_id: 'host', host_name: 'Host', platform: 'linux', bound_at: 'now' } satisfies RuntimeResourceBinding
  const h = harness([list, connect, presets], () => ({ sessions: [] }), [binding])
  const result = output(await h.run(presets.name, 'presets', {}))
  assert.equal((result.error as { code: string }).code, 'AGENT_TARGET_SELECTION_REQUIRED')
  assert.match((result.error as { message: string }).message, /No connection was opened/)
  assert.deepEqual(h.calls.map(v => v.name), [list.name])
})

test('SSH 临时环境只接收业务参数，托管身份不得记录变量值或环境标识', async () => {
  const read = definition('termous.sessions.get', { session_id: string }, ['session_id'])
  const create = definition('termous.commands.contexts.create', {
    session_id: string, client_request_id: string, preset_id: string, expected_revision: integer, env: { type: 'object' },
  }, ['session_id', 'client_request_id'], false)
  create._meta = { 'termous/capability': { version: 1, base_description: '选择 preset_id 与 expected_revision。' } }
  const dispatch = definition('termous.commands.dispatch', {
    session_ids: { type: 'array', items: string }, command: string, client_request_id: string, context_id: string,
  }, ['session_ids', 'command', 'client_request_id'], false)
  const binding = { kind: 'ssh_session', session_id: 'ssh', ssh_profile_id: 'profile', host_id: 'host', host_name: 'Host', platform: 'windows', bound_at: 'now' } satisfies RuntimeResourceBinding
  const h = harness([read, create, dispatch], name => name === read.name
    ? { session: { id: 'ssh', host_id: 'host', ssh_profile_id: 'profile', status: 'connected', phase: 'ready' } }
    : name === create.name ? { context: { context_id: 'temporary_ctx' } } : { task: { id: 'task' } }, [binding])
  assert.doesNotMatch(JSON.stringify(h.tool(create.name).parameters), /preset_id|expected_revision|client_request_id/u)
  assert.doesNotMatch(h.tool(create.name).description, /preset_id|expected_revision/u)
  assert.ok(output(await h.run(create.name, 'bad', { preset_id: 'untrusted', expected_revision: 3 })).error)
  assert.equal(h.calls.length, 0)
  const env = { LANG: 'temporary_value' }
  await h.run(create.name, 'ctx', { env })
  assert.deepEqual(h.calls[1]?.args.env, env)
  assert.equal(h.calls[1]?.args.session_id, 'ssh')
  await h.run(dispatch.name, 'dispatch', { command: 'pwd', context_id: 'temporary_ctx' })
  assert.equal(h.calls[3]?.args.context_id, 'temporary_ctx')
  assert.doesNotMatch(JSON.stringify([...h.persisted.values()]), /temporary_value|temporary_ctx/u)
})

test('文件计划只复用完全相同的路径与删除范围，修改参数必须重新预览', async () => {
  const list = definition('termous.files.sessions.list', {})
  const get = definition('termous.files.sessions.get', { file_session_id: string }, ['file_session_id'])
  const fields = { file_session_id: string, expected_connection_generation: integer, path: string, recursive: { type: 'boolean' } }
  const preview = definition('termous.files.delete.preview', fields, ['file_session_id', 'expected_connection_generation', 'path'])
  const start = definition('termous.files.delete.start', { ...fields, expected_plan_hash: string, client_request_id: string }, ['file_session_id', 'expected_connection_generation', 'path', 'expected_plan_hash', 'client_request_id'], false)
  const session = { id: 'files', owned_by_client: true, status: 'connected', connection_generation: 2 }
  const h = harness([list, get, preview, start], (name) => name === list.name ? { sessions: [session] } : name === get.name ? { session } : name === preview.name ? { preview: { plan_hash: 'plan' } } : { operation: { id: 'delete' } })
  await h.run(preview.name, 'preview', { path: '/sandbox/old', recursive: false })
  await h.run(start.name, 'delete', { path: '/sandbox/old', recursive: false })
  assert.equal(h.calls[h.calls.length - 1]!.args.expected_plan_hash, 'plan')
  const different = output(await h.run(start.name, 'other', { path: '/sandbox/new', recursive: false }))
  assert.equal((different.error as { code: string }).code, 'AGENT_PREVIEW_REQUIRED')
  assert.equal(h.calls.filter((v) => v.name === start.name).length, 1)
})

test('片段分组重排携带读到的修订，重传不使用更新后的分组修订', async () => {
  const list = definition('termous.snippets.groups.list', {})
  const reorder = definition('termous.snippets.groups.reorder', { client_request_id: string, items: { type: 'array', items: { type: 'object', properties: { id: string, sort_order: integer, expected_updated_at: string }, required: ['id', 'sort_order', 'expected_updated_at'] } } }, ['items', 'client_request_id'], false)
  const h = harness([list, reorder], (name) => name === list.name ? { groups: { items: [{ id: 'group', updated_at: 'old' }] } } : { completed: true })
  await h.run(list.name, 'list', {})
  await h.run(reorder.name, 'order', { items: [{ id: 'group', sort_order: 3 }] })
  await h.run(reorder.name, 'order', { items: [{ id: 'group', sort_order: 3 }] })
  assert.deepEqual(h.calls[h.calls.length - 1]!.args.items, [{ id: 'group', sort_order: 3, expected_updated_at: 'old' }])
})


test('本机截图准备通过精确来源发现附着，不查询或建立协议连接', async () => {
  const target = { kind: 'host_desktop' as const, instance_id: 'core', host: { id: 'screen', kind: 'screen' as const, title: 'Screen', generation: 1 } }
  const binding = { kind: 'host_desktop' as const, desktop_target: target, host_name: '' as const, bound_at: desktop.bound_at }
  const sources = definition('termous.desktops.sources', { kind: string }, ['kind'])
  const hostAttach = definition(attach.name, { target: { type: 'object' }, client_request_id: string }, ['target', 'client_request_id'], false)
  const h = harness([sources, hostAttach, get, capture], name => name === sources.name ? { sources: [{ target }] }
    : name === hostAttach.name ? { attachment: { id: 'host-a', target, state: 'ready' } } : { capture: { screenshot_id: 'shot' } }, [binding])
  assert.ok(output(await h.run(capture.name, 'host-shot', {})).capture)
  assert.deepEqual(h.calls.map(value => value.name), [sources.name, hostAttach.name, capture.name])
  assert.deepEqual(h.calls[1]!.args.target, { ...target, host: { ...target.host, title: '' } })
  assert.equal(h.calls[1]!.args.session_id, undefined)
})


test('工作流交换只托管请求标识，不补目标、修订或覆盖意图', async () => {
  const name = 'termous.desktop_workflows.imports.commit'
  const commit = definition(name, { client_request_id: string, import_id: string, mode: string, script_id: string, expected_revision: integer }, ['client_request_id', 'import_id', 'mode'], false)
  const h = harness([commit], () => ({ import: { state: 'committed' } }))
  const schema = h.tool(name).parameters as { properties: Record<string, unknown> }
  assert.ok(!('client_request_id' in schema.properties))
  assert.ok('script_id' in schema.properties && 'expected_revision' in schema.properties)
  const imported = output(await h.run(name, 'import', { import_id: 'preview', mode: 'create' }))
  assert.equal(h.calls.length, 1, JSON.stringify(imported))
  assert.deepEqual(Object.keys(h.calls[0]!.args).sort(), ['client_request_id', 'import_id', 'mode'])
  const exportName = 'termous.desktop_workflows.exports.save'
  const save = definition(exportName, { client_request_id: string, script_id: string, version: integer, path: string, overwrite: { type: 'boolean' } }, ['client_request_id', 'script_id', 'version', 'path'], false)
  const exporting = harness([save], () => ({ file: { path: 'D:/out.zip' } }))
  await exporting.run(exportName, 'save', { script_id: 'script', version: 2, path: 'D:/out.zip' })
  assert.equal(exporting.calls.length, 1)
  assert.equal(exporting.calls[0]!.args.version, 2)
  assert.ok(!('overwrite' in exporting.calls[0]!.args))
})
