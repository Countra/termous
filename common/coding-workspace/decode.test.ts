import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeCodingAgentDirectory, decodeCodingAgentOrganization, decodeCodingAgentProjectSummary, decodeCodingAgentWorkspace } from './decode.ts'

const summary = { id: 'thread', title: 'Task', preview: '', directory: '/project', created_at: 1, updated_at: 2, loaded: false, status: '' }
test('工作区合同严格验证原生身份和来源，不接受错误组织归属', () => {
  const organization = { engine_id: 'codex', source_id: 'source', session_id: 'thread', revision: 1, origin: 'termous', summary }
  assert.equal(decodeCodingAgentOrganization(organization).origin, 'termous')
  assert.throws(() => decodeCodingAgentOrganization({ ...organization, session_id: 'another' }))
  assert.throws(() => decodeCodingAgentDirectory({ revision: 1, items: [{ session: summary, organization: { ...organization, source_id: '' }, availability: 'available' }] }))
  assert.throws(() => decodeCodingAgentDirectory({ revision: 1, items: [{ session: summary, availability: 'deleted' }] }))
  const project = { id: 'p', name: 'Project', revision: 1, created_at: 1, updated_at: 2, directories: [{ id: 'd', path: '/project' }] }
  assert.equal(decodeCodingAgentWorkspace({ revision: 1, projects: [project] }).projects.length, 1)
  assert.throws(() => decodeCodingAgentWorkspace({ revision: 1, projects: [project, project] }))
})

test('项目布局兼容旧字段并严格验证新顺序、置顶及轻量计数', () => {
  const project = { id: 'p', name: 'Project', revision: 1, created_at: 1, updated_at: 2, directories: [] }
  assert.equal(decodeCodingAgentWorkspace({ revision: 1, projects: [{ ...project, pinned_at: 42, position: 0 }] }).projects[0].pinned_at, 42)
  for (const invalid of [-1, 1.5, '1', null]) {
    assert.throws(() => decodeCodingAgentWorkspace({ revision: 1, projects: [{ ...project, pinned_at: invalid }] }))
    assert.throws(() => decodeCodingAgentWorkspace({ revision: 1, projects: [{ ...project, position: invalid }] }))
    assert.throws(() => decodeCodingAgentProjectSummary({ sessions: invalid }))
  }
  assert.deepEqual(decodeCodingAgentProjectSummary({ sessions: 5 }), { sessions: 5 })
  assert.deepEqual(decodeCodingAgentProjectSummary({ sessions: 5, active_sessions: 0 }), { sessions: 5, active_sessions: 0 })
  assert.throws(() => decodeCodingAgentProjectSummary({ sessions: 2, active_sessions: 3 }))
})

test('组织合同支持其他引擎，拒绝跨引擎、跨来源及损坏身份的回执', () => {
  const organization = { engine_id: 'fixture-agent', source_id: 'source', session_id: 'thread', revision: 1, summary }
  assert.equal(decodeCodingAgentOrganization(organization).engine_id, 'fixture-agent')
  for (const engine_id of ['', 'Invalid', 'invalid.engine', 'a'.repeat(65), 'fixture\n', 'fixture\r', 'fixture\u2028']) assert.throws(() => decodeCodingAgentOrganization({ ...organization, engine_id }))
  assert.throws(() => decodeCodingAgentOrganization({ ...organization, source_id: 'a\0b' }))
  const page = { revision: 1, items: [{ session: summary, organization, availability: 'available' }] }
  assert.equal(decodeCodingAgentDirectory(page, { engine_id: 'fixture-agent', source_id: 'source' }).items.length, 1)
  assert.throws(() => decodeCodingAgentDirectory(page, { engine_id: 'codex', source_id: 'source' }))
  assert.throws(() => decodeCodingAgentDirectory(page, { engine_id: 'fixture-agent', source_id: 'other' }))
})
