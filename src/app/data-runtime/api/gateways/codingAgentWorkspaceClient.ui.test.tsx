import { afterEach, expect, test, vi } from 'vitest'
import { CodingAgentWorkspaceClient } from './codingAgentWorkspaceClient'

afterEach(() => vi.unstubAllGlobals())

test('项目位置与摘要走独立端点，摘要不携带原生执行参数', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ revision: 2, projects: [] }))
    .mockResolvedValueOnce(Response.json({ sessions: 42, active_sessions: 1 }))
  vi.stubGlobal('fetch', fetch)
  const api = new CodingAgentWorkspaceClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const placement = { operation_id: 'placement', expected_revision: 1, before_project_id: '' }
  await api.placeProject('a/b', placement)
  const signal = new AbortController().signal
  expect(await api.projectSummary({ engine_id: 'fixture', source_id: 'source+one', generation: 'generation' }, 'a/b', false, signal)).toEqual({ sessions: 42, active_sessions: 1 })
  expect(new URL(String(fetch.mock.calls[0][0])).pathname).toBe('/api/v1/coding-agent/workspace/projects/a%2Fb/placement')
  expect(fetch.mock.calls[0][1]?.method).toBe('PUT')
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual(placement)
  const url = new URL(String(fetch.mock.calls[1][0]))
  expect(url.pathname).toBe('/api/v1/coding-agent/workspace/projects/a%2Fb/summary')
  expect(Object.fromEntries(url.searchParams)).toEqual({ engine_id: 'fixture', source_id: 'source+one', archived: 'false' })
  expect(fetch.mock.calls[1][1]?.signal).toBeInstanceOf(AbortSignal)
})

test('目录请求仅包含范围及视图条件，转义游标并将取消传给传输层', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ revision: 1, items: [] }))
  vi.stubGlobal('fetch', fetch)
  const api = new CodingAgentWorkspaceClient({ apiBaseUrl: 'http://127.0.0.1:8122', apiToken: 'fixture' })
  const controller = new AbortController()
  await api.directory({ source_id: 'source', generation: 'one', state: 'connected' } as Parameters<typeof api.directory>[0], { view: 'project', project_id: 'a/b', archived: false, cursor: 'a+b/c=' }, controller.signal)
  expect(Object.fromEntries(new URL(String(fetch.mock.calls[0][0])).searchParams)).toEqual({ engine_id: 'codex', source_id: 'source', generation: 'one', view: 'project', project_id: 'a/b', archived: 'false', cursor: 'a+b/c=' })
  expect(fetch.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ 'X-Termous-Token': 'fixture' })
})

test('项目更新和会话整理走专用端点，创建回执严格解码且不自动重发', async () => {
  const session = { id: 'session/a', title: '', preview: '', directory: '', status: '', loaded: false, created_at: 0, updated_at: 0 }
  const organization = { engine_id: 'codex', source_id: 'source+one', session_id: 'session/a', revision: 2, summary: session }
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ revision: 2, projects: [] }))
    .mockResolvedValueOnce(Response.json(organization))
    .mockResolvedValueOnce(Response.json({ organization_pending: true }))
  vi.stubGlobal('fetch', fetch)
  const api = new CodingAgentWorkspaceClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const mutation = { name: 'Project', directories: [], operation_id: 'operation', expected_revision: 1 }
  await api.saveProject('a/b', mutation)
  await api.organize({ source_id: 'source+one', generation: 'one' }, 'session/a', { operation_id: 'organize', expected_revision: 2, pinned: true })
  await expect(api.create('fork', 'parent/a', { source_id: 'source', generation: 'one', operation_id: 'fork', project_id: 'a/b' })).rejects.toThrow('CODING_AGENT_CONTRACT_INVALID')
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(fetch.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
    '/api/v1/coding-agent/workspace/projects/a%2Fb', '/api/v1/coding-agent/workspace/sessions/session%2Fa/organization', '/api/v1/coding-agent/workspace/sessions/parent%2Fa/fork',
  ])
  expect(fetch.mock.calls[0][1]?.method).toBe('PUT')
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toEqual(mutation)
  expect(new URL(String(fetch.mock.calls[1][0])).searchParams.get('source_id')).toBe('source+one')
})
