import assert from 'node:assert/strict'
import test from 'node:test'
import type { RuntimeResourceBinding } from '../../contracts/resourceBindings.ts'
import { externalToolSource, termousToolSource } from '../../contracts/toolSources.ts'
import { createRuntimeSystemPrompt } from '../../runtime/runtimeSystemPrompt.ts'
import { runtimeBootstrap } from '../../test-support/runtimeBootstrapTestFixture.ts'
import { testAgentSkillBundle } from '../../test-support/skillBundleTestFixture.ts'
import { mapMCPTools } from '../mcpClientAdapter.ts'
import { builtinDescription } from '../preparation/description.ts'
import { RuntimeToolDiscovery } from '../runtimeToolDiscovery.ts'
import { runtimeToolNavigation } from '../runtimeToolNavigation.ts'
import { commandEnvironmentTools } from './commandEnvironments.ts'

const session = { kind: 'ssh_session', session_id: 's', ssh_profile_id: 'p', host_id: 'h', host_name: 'host',
  platform: 'linux', bound_at: '2026-10-24T00:00:00Z' } satisfies RuntimeResourceBinding
const pinned = { ...session, environment_preset_id: 'preset', environment_preset_revision: 1 }
const dispatch = 'termous.commands.dispatch'
const presets = 'termous.commands.presets.list'
const create = 'termous.commands.contexts.create'
const saved = ['list', 'get', 'values.read', 'presets.create', 'templates.create', 'templates.bindings.list'].map(key => 'termous.environments.' + key)
const commands = [dispatch, 'termous.commands.get', 'termous.commands.read_output', 'termous.commands.interrupt']

function directory(names: string[], source = termousToolSource, reference = true) {
  const mapped = mapMCPTools(names.map(name => ({
    name, description: name,
    inputSchema: { type: 'object' as const, ...(name === dispatch && reference ? { properties: { environment_ref: { type: 'string' } } } : {}) },
  })), async () => { throw new Error('预加载不得调用实际工具') }, source)
  return new RuntimeToolDiscovery(mapped.tools, name => mapped.originalNames.get(name) ?? null, [])
}

test('精确 SSH 环境仅补剩余声明位，保留原有入口顺序、清理依赖和多资源配额', () => {
  const base = [...commands, 'termous.desktops.sources', 'termous.local.files.read', 'termous.local.commands.execute']
  const extra = [presets, create, 'termous.commands.contexts.close', ...saved]
  const initial = (names: string[], bindings: RuntimeResourceBinding[]) => directory(names).registry.initial(bindings, () => true)
  const original = initial(base, [session])
  assert.equal(original.length, 6)
  assert.deepEqual(initial([...base, ...extra], [session]), [...original, presets, create])
  const profile = { ...session, kind: 'ssh_profile', ssh_profile_name: 'test' } satisfies RuntimeResourceBinding
  assert.deepEqual(initial([...base, ...extra], [profile]), [...original, presets, create])
  assert.deepEqual(initial([...base, ...extra], [pinned]), original)
  assert.deepEqual(initial([...base, ...extra], []), initial(base, []))
  assert.deepEqual(initial([...base, create], [session]), [...original, create])
  const file = { kind: 'file_profile', file_access_profile_id: 'f', file_access_profile_name: 'file',
    ssh_profile_id: 'p', host_id: 'h', host_name: 'host', engine: 'sftp', bound_at: session.bound_at } satisfies RuntimeResourceBinding
  const seven = [...base, 'termous.files.list']
  assert.deepEqual(initial([...seven, ...extra], [session, file]), [...initial(seven, [session, file]), presets])
  const full = [...seven, 'termous.files.read_text']
  assert.deepEqual(initial([...full, ...extra], [session, file]), initial(full, [session, file]))
  const registry = directory([...base, ...extra])
  const published = registry.preload([session])
  assert.equal(registry.declaration('termous.commands.contexts.close', published).status, 'declared')
  assert.equal(registry.declaration('termous.environments.values.read', published).status, 'discoverable')
  assert.ok(published.length <= 32)
})

test('环境指引只根据可信工具和实际参数生成，固定、缺少权限、外部同名及旧声明不会误导', () => {
  const prompt = (discovery: RuntimeToolDiscovery, binding: RuntimeResourceBinding = session) => {
    const boot = runtimeBootstrap()
    boot.session.resource_bindings = [binding]
    const tools = commandEnvironmentTools(discovery, discovery.preload([binding]))
    return createRuntimeSystemPrompt(boot, testAgentSkillBundle(), true, 'external environments', tools)
  }
  const all = [...commands, ...saved, presets, create]
  const text = prompt(directory(all))
  assert.match(text, /termous.commands.presets.list/)
  assert.match(text, /termous.commands.contexts.create/)
  assert.match(text, /environment_ref/)
  assert.match(text, /每条命令从配置状态开始/)
  assert.match(text, /查重/)
  assert.match(text, /申请读取指定值/)
  assert.doesNotMatch(prompt(directory(all), pinned), /environment_ref|presets.list|contexts.create|查重/)
  assert.doesNotMatch(prompt(directory(all, externalToolSource('tools'))), /environment_ref|presets.list|申请读取指定值|查重/)
  assert.doesNotMatch(prompt(directory([...commands, create])), /presets.list|申请读取指定值|查重/)
  assert.match(prompt(directory([...commands, create])), /请勿写入凭据/)
  assert.doesNotMatch(prompt(directory(all, termousToolSource, false)), /environment_ref/)
  const adapter = { adapter: 'ssh' as const, managed: [] }
  assert.doesNotMatch(builtinDescription(dispatch, '命令', adapter, { type: 'object' }), /environment_ref/)
  assert.match(builtinDescription(dispatch, '命令', adapter, { type: 'object', properties: { environment_ref: { type: 'string' } } }), /environment_ref/)
  assert.doesNotMatch(builtinDescription(create, '临时环境', adapter, { type: 'object' }), /preset_id/)
})

test('简洁导航按真实结果和可用权限建议候选工具，不选择具体配置或发起写入', () => {
  const update = 'termous.environments.templates.bindings.update'
  const discovery = directory([...commands, ...saved, presets, create, update])
  const tools = commandEnvironmentTools(discovery, discovery.preload([session]))
  const navigate = (name: string, data: Record<string, unknown>, flags = tools, binding: RuntimeResourceBinding = session) =>
    runtimeToolNavigation(name, { content: [], details: { kind: 'mcp', originalToolName: name, result: {
      content: [], structuredContent: data,
    } } }, [binding], false, undefined, undefined, flags)
  const found = { items: [{ preset_id: 'private_id', revision: 1, name: 'private_name' }] }
  for (const [name, data, next, text] of [
    [presets, found, dispatch, /environment_ref/],
    [presets, { items: [] }, create, /临时环境/],
    [create, { context: { context_id: 'private_context' } }, dispatch, /environment_ref/],
    ['termous.environments.presets.create', { id: 'private_id', revision: 1 }, presets, /就绪/],
    ['termous.environments.get', { item: { kind: 'template' } }, 'termous.environments.templates.bindings.list', /影响范围/],
  ] as const) {
    const suggestion = navigate(name, data)!
    assert.deepEqual(suggestion.names, [next])
    const guidance = discovery.navigate(suggestion, true)
    assert.match(guidance, text)
    assert.doesNotMatch(guidance, /private_|next_action/)
  }
  assert.equal(navigate(presets, found, tools, pinned), undefined)
  assert.equal(navigate(presets, { items: [] }, { ...tools, temporary: false }), undefined)
  assert.equal(navigate(presets, { items: [{}] }), undefined)
  assert.equal(navigate(presets, { items: [{ preset_id: 'bad', revision: 0 }] }), undefined)
  assert.equal(navigate('termous.environments.get', { item: { kind: 'preset' } }), undefined)
  assert.equal(navigate('termous.environments.presets.create', { id: 'private_id', revision: 1 }, { ...tools, presets: false }), undefined)
  assert.equal(navigate('termous.environments.values.read', { values: { key: 'private_value' } }), undefined)
  const check = 'termous.environments.targets.check'
  const checked = { ssh_profile_id: 'p', route_token: 'private_route' }
  const candidates = navigate(check, { targets: [checked] })!
  assert.deepEqual(candidates.names, ['termous.environments.presets.create', 'termous.environments.templates.create', update])
  assert.doesNotMatch(discovery.navigate(candidates, true), /private_|next_action/)
  assert.equal(navigate(check, { targets: [checked, { ...checked, compatible: false }] }), undefined)
  assert.equal(navigate(check, { targets: [checked] }, tools, pinned), undefined)
  const links = 'termous.environments.templates.bindings.list'
  assert.deepEqual(navigate(links, { bindings: { impact_token: 'private_impact' } })?.names, [update])
  assert.equal(navigate(links, { bindings: { impact_token: '' } }), undefined)
  assert.deepEqual(navigate('termous.environments.presets.delete', { deleted: true })?.names, ['termous.environments.list'])
  assert.doesNotMatch(discovery.navigate(navigate(presets, found, { ...tools, reference: false })!, true), /environment_ref/)
  assert.deepEqual(navigate(presets, { error: { code: 'MCP_FORBIDDEN' }, ...found })?.names, [])
})

test('场景化检索区分当前会话、临时环境和持久配置', async () => {
  const discovery = directory([...commands, ...saved, presets, create])
  for (const [query, expected] of [
    ['会话可用预设', presets],
    ['reuse a preset', presets],
    ['临时执行环境', create],
    ['保存专属预设', 'termous.environments.presets.create'],
    ['共享环境模板', 'termous.environments.templates.create'],
  ] as const) {
    const output = await discovery.tool.execute('find', { query })
    const part = output.content[0]!
    assert.equal(part.type, 'text')
    assert.equal(JSON.parse(part.text).tools[0]?.original_name, expected)
  }
  for (const filter of [{ operation: 'read' }, { source: 'outside' }]) {
    const output = await discovery.tool.execute('filtered', { query: '临时执行环境', ...filter })
    const part = output.content[0]!
    assert.equal(part.type, 'text')
    assert.ok(!JSON.parse(part.text).tools.some((tool: { original_name: string }) => tool.original_name === create))
  }
})
