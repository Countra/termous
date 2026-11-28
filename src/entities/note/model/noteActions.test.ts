import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isTerminalDraftSafe, matchesNoteTerminal } from './noteActions.ts'

test('笔记填入只允许可编辑的单行文本', () => {
  assert.equal(isTerminalDraftSafe('docker compose ps'), true)
  for (const text of ['', ' ', 'echo ok\r', 'echo ok\nls', 'echo\tfile', '\x1b[2J', '\x9b', 'a\u2028b', 'a\x7fb']) {
    assert.equal(isTerminalDraftSafe(text), false)
  }
})

test('只允许明确关联的在线 SSH 会话，另一个配置不能冒用同主机的配置关联', () => {
  const session = {kind: 'ssh', status: 'connected', host_id: 'host', ssh_profile_id: 'profile'}
  assert.ok(matchesNoteTerminal([{kind: 'ssh_profile', id: 'profile'}], session))
  assert.ok(matchesNoteTerminal([{kind: 'host', id: 'host'}], session))
  assert.ok(!matchesNoteTerminal([{kind: 'ssh_profile', id: 'other'}], session))
  assert.ok(!matchesNoteTerminal([{kind: 'host', id: 'host'}], {...session, status: 'disconnected'}))
})
