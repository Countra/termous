import assert from 'node:assert/strict'
import test from 'node:test'
import { agentMessageFixture, agentTextPartFixture } from './agentRuntimeTestFixtures.ts'
import { decodeAgentConversationPage } from './agentConversationProtocol.ts'

function fixture() {
  const part = agentTextPartFixture()
  return { items: [{ message: { ...agentMessageFixture({ status: 'completed' }), parts: [{ ...part, content: { text: { text: part.text } } }] },
    content: { version: 1, scope: 'final_answer', run_id: 'run', generation: 1, run_revision: 2, response_id: 'response', stop_reason: 'length', has_process: true } }],
    before_cursor: 'before', after_cursor: 'after', has_older: false, has_newer: false }
}

test('展示合同保留有界业务字段，私有提供商元数据不会进入前端', () => {
  const input = fixture()
  const page = decodeAgentConversationPage({ ...input, items: [{ ...input.items[0], content: { ...input.items[0]!.content, private_signature: 'secret' } }] }, 'ags-session')
  assert.deepEqual(page.items[0]!.content, input.items[0]!.content)
})

test('展示合同拒绝错误归属、范围、运行身份及不合法的最终正文', () => {
  for (const content of [{ scope: 'process' }, { generation: 0 }, { run_revision: -1 }, { run_id: 12 }, { stop_reason: 'tool_use' }, { response_id: '' }]) {
    const input = fixture()
    Object.assign(input.items[0]!.content, content)
    assert.throws(() => decodeAgentConversationPage(input, 'ags-session'), /AGENT_CONVERSATION_INVALID/u)
  }
  assert.throws(() => decodeAgentConversationPage(fixture(), 'other-session'), /AGENT_CONVERSATION_INVALID/u)
  assert.throws(() => decodeAgentConversationPage(fixture(), 'ags-session', 'other-message'), /AGENT_CONVERSATION_INVALID/u)
  const full = fixture()
  Object.assign(full.items[0]!.content, { scope: 'full', run_revision: 'invalid' })
  assert.throws(() => decodeAgentConversationPage(full, 'ags-session'), /AGENT_CONVERSATION_INVALID/u)
})

test('最终页与过程页使用不同范围，分页标记必须有对应游标', () => {
  const process = fixture()
  process.items[0]!.content.scope = 'process'
  assert.equal(decodeAgentConversationPage(process, 'ags-session', 'agm-assistant', true).items[0]!.content.scope, 'process')
  assert.throws(() => decodeAgentConversationPage(process, 'ags-session'), /AGENT_CONVERSATION_INVALID/u)
  assert.throws(() => decodeAgentConversationPage({ ...fixture(), before_cursor: undefined, has_older: true }, 'ags-session'), /AGENT_CONVERSATION_INVALID/u)
})
