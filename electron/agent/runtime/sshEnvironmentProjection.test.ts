import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentMessage } from '@earendil-works/pi-agent-core'
import type { ToolResultMessage } from '@earendil-works/pi-ai'
import { encodeMCPToolName } from '../contracts/toolNameCodec.ts'
import { compactionTestAssistant } from '../test-support/runtimeCompactionTestFixture.ts'
import { SSHEnvironmentRefs } from '../tools/preparation/sshEnvironmentRefs.ts'
import { compactEnvironmentHistory, environmentHistory } from './commandToolProjection.ts'
import { projectSSHEnvironments, sshEnvironmentReminder } from './sshEnvironmentProjection.ts'

const create = 'termous.commands.contexts.create'
const list = 'termous.commands.presets.list'
const session = { session_id: 'ssh' }
const preset = { preset_id: 'profile-preset', revision: 4, name: '项目', variable_names: ['DEBUG'] }

function receipt(name: string, id: string, data: NonNullable<ToolResultMessage['details']>): AgentMessage {
  const content = [{ type: 'text' as const, text: JSON.stringify(data) }]
  return { role: 'toolResult', toolCallId: id, toolName: encodeMCPToolName(name), isError: false, timestamp: 1,
    content: [...content, { type: 'text', text: '{"tool_navigation":{"guidance":"next"}}' }],
    details: { kind: 'mcp', originalToolName: name, result: { structuredContent: data, content, _meta: { 'termous/recent-preset': preset } } } }
}

test('预设推荐只投影当前请求，保留工具导航，目录压缩后不携带旧版本或临时引用', () => {
  const refs = new SSHEnvironmentRefs()
  const data = { items: [{ ...preset, env: { DEBUG: 'PRIVATE' } }, { preset_id: 'other', revision: 4 }] }
  refs.observe('list', list, session, data, preset)
  const message = receipt(list, 'list', data)
  const projected = projectSSHEnvironments([message], refs)[0]!
  assert.ok(projected.role === 'toolResult' && projected.content[0]?.type === 'text')
  const { items } = JSON.parse(projected.content[0].text)
  assert.equal(items[0].environment_ref, refs.forCall('list')[0].ref)
  assert.equal(items[0].recently_succeeded, true)
  assert.equal(items[1].recently_succeeded, undefined)
  assert.match(JSON.stringify(projected.content), /tool_navigation/u)
  assert.doesNotMatch(JSON.stringify(projected), /PRIVATE|termous\/recent-preset/u)
  assert.doesNotMatch(JSON.stringify(message), /environment_ref/u)
  assert.doesNotMatch(JSON.stringify(compactEnvironmentHistory(message)), /PRIVATE|profile-preset|environment_ref/u)
  assert.equal(sshEnvironmentReminder([message], refs), '')
  const reminder = sshEnvironmentReminder([compactEnvironmentHistory(message)], refs)
  assert.deepEqual(JSON.parse(reminder).ssh_environment_refs, [
    { environment_ref: items[0].environment_ref, session_id: 'ssh', recently_succeeded: true, name: '项目', revision: 4 },
    { environment_ref: items[1].environment_ref, session_id: 'ssh', revision: 4 },
  ])
  assert.doesNotMatch(reminder, /PRIVATE|profile-preset|DEBUG/u)
  assert.equal(projectSSHEnvironments([message], new SSHEnvironmentRefs())[0], message)
})

test('压缩摘要和检查点不包含临时上下文标识，已压缩的环境由当前运行补充一次', () => {
  const refs = new SSHEnvironmentRefs()
  const data = { context: { ...session, context_id: 'private-id', cwd: '/app' } }
  refs.observe('create', create, session, data)
  const ref = refs.forCall('create')[0].ref
  const history: AgentMessage[] = [receipt(create, 'create', data), { ...compactionTestAssistant('', 2),
    content: [{ type: 'toolCall', id: 'send', name: encodeMCPToolName('termous.commands.dispatch'),
      arguments: { command: 'pwd', environment_ref: ref, context_id: 'private-id' } }] }]
  const safe = history.map(environmentHistory)
  assert.equal(sshEnvironmentReminder(safe, refs), '')
  assert.ok(JSON.stringify(projectSSHEnvironments(safe, refs)).includes(ref))
  const compact = safe.map(compactEnvironmentHistory)
  assert.doesNotMatch(JSON.stringify(compact), /private-id|environment_ref|recent-preset/u)
  const reminder = sshEnvironmentReminder(compact, refs)
  assert.ok(reminder.includes(ref))
  assert.equal(JSON.parse(reminder).ssh_environment_refs[0].cwd, '/app')
  assert.ok(!reminder.includes('private-id'))
  refs.observe('close', 'termous.commands.contexts.close', data.context, { closed: true })
  assert.equal(sshEnvironmentReminder(compact, refs), '')
  assert.doesNotMatch(JSON.stringify(projectSSHEnvironments(safe, refs)), /private-id|environment_ref|recent-preset/u)
})

test('同一连接只投影最新目录，其他连接和压缩前尚未看到的候选保持可选', () => {
  const refs = new SSHEnvironmentRefs()
  const data = { items: [preset] }
  const history = ['old', 'other', 'latest'].map(id => {
    refs.observe(id, list, id === 'other' ? { session_id: 'other-ssh' } : session, data)
    return receipt(list, id, data)
  })
  const projected = projectSSHEnvironments(history, refs)
  assert.doesNotMatch(JSON.stringify(projected[0]), /profile-preset|environment_ref|recent-preset/u)
  assert.match(JSON.stringify(projected[1]), /other-ssh/u)
  assert.ok(JSON.stringify(projected[2]).includes(refs.forCall('latest')[0].ref))
  assert.equal(sshEnvironmentReminder(history, refs), '')
  const compact = history.map(compactEnvironmentHistory)
  const reminder = sshEnvironmentReminder(compact, refs)
  assert.ok(reminder.includes(refs.forCall('latest')[0].ref))
  assert.doesNotMatch(reminder, /other-ssh|recently_succeeded/u)
  refs.observe('empty', list, session, { items: [] })
  assert.doesNotMatch(JSON.stringify(projectSSHEnvironments(history, refs)[2]), /profile-preset|environment_ref/u)
  assert.ok(refs.forCall('other').length)
})

test('参数校验错误不回显引用，列表查询保留纠正会话的提示', () => {
  const failure = { role: 'toolResult' as const, toolCallId: 'failed', isError: true, timestamp: 1,
    toolName: encodeMCPToolName('termous.commands.dispatch'), details: undefined,
    content: [{ type: 'text' as const, text: 'Invalid environment_ref: active-only-id' }] }
  assert.doesNotMatch(JSON.stringify(environmentHistory(failure)), /active-only-id/u)
  const routing = { ...failure, toolName: encodeMCPToolName(list),
    content: [{ type: 'text' as const, text: '请切换到正确的会话' }] }
  assert.equal(environmentHistory(routing), routing)
})

test('压缩补充最多四项且按 UTF-8 字节限制体积', () => {
  const refs = new SSHEnvironmentRefs()
  for (let i = 0; i < 10; i++) refs.observe('create' + i, create, session, {
    context: { ...session, context_id: 'ctx-' + i, name: '项目'.repeat(30) + i },
  })
  const text = sshEnvironmentReminder([], refs)
  const items = JSON.parse(text).ssh_environment_refs
  assert.ok(items.length > 0 && items.length <= 4)
  assert.ok(Buffer.byteLength(text) <= 1024)
  assert.doesNotMatch(text, /ctx-/u)
})
