import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isTerminalDraftSafe, matchesNoteTerminal, noteForwardUrl } from './noteActions.ts'
import type { NoteReference, NoteResource } from './types.ts'

test('笔记填入只允许可编辑的单行文本', () => {
  assert.equal(isTerminalDraftSafe('docker compose ps'), true)
  for (const text of ['', ' ', 'echo ok\r', 'echo ok\nls', 'echo\tfile', '\x1b[2J', '\x9b', 'a\u2028b', 'a\x7fb']) {
    assert.equal(isTerminalDraftSafe(text), false)
  }
})

test('链接跟随实际运行的本地转发监听地址', () => {
  const ref: NoteReference = {kind: 'forward_profile', id: 'p1', scheme: 'https', path: '/console?tab=jobs#today'}
  const route: NonNullable<NoteResource['forwardRoute']> = {id: 'p1', mode: 'local', host_id: 'h', ssh_profile_id: 'ssh',
    bind_host: '0.0.0.0', bind_port: 0, target_host: 'localhost', target_port: 443}
  const listener = {...route, profile_id: route.id, status: 'running' as const, bound_address: '0.0.0.0:38000'}
  assert.equal(noteForwardUrl(ref, [listener], route), 'https://127.0.0.1:38000/console?tab=jobs#today')
  assert.equal(noteForwardUrl({...ref, path: 'admin/'}, [listener], route), 'https://127.0.0.1:38000/admin/')
  assert.equal(noteForwardUrl(ref, [{...listener, bound_address: '[::]:8298'}], route), 'https://[::1]:8298/console?tab=jobs#today')
  assert.equal(noteForwardUrl(ref, [{...listener, status: 'stopped'}], route), undefined)
  assert.equal(noteForwardUrl(ref, [{...listener, mode: 'remote'}], route), undefined)
  assert.equal(noteForwardUrl(ref, [{...listener, profile_id: 'other'}], route), undefined)
  assert.equal(noteForwardUrl(ref, [listener]), undefined)
  assert.equal(noteForwardUrl(ref, [listener], {...route, target_port: 8443}), undefined)
  assert.equal(noteForwardUrl(ref, [listener], {...route, ssh_profile_id: 'other-default'}), undefined)
  for (const path of ['//external.example/', '/\\external.example', 'https://external.example']) {
    assert.equal(noteForwardUrl({...ref, path}, [listener], route), undefined)
  }
})

test('只允许明确关联的在线 SSH 会话，另一个配置不能冒用同主机的配置关联', () => {
  const session = {kind: 'ssh', status: 'connected', host_id: 'host', ssh_profile_id: 'profile'}
  assert.ok(matchesNoteTerminal([{kind: 'ssh_profile', id: 'profile'}], session))
  assert.ok(matchesNoteTerminal([{kind: 'host', id: 'host'}], session))
  assert.ok(!matchesNoteTerminal([{kind: 'ssh_profile', id: 'other'}], session))
  assert.ok(!matchesNoteTerminal([{kind: 'host', id: 'host'}], {...session, status: 'disconnected'}))
})
