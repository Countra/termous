import { afterEach, expect, test, vi } from 'vitest'
import type { CodingAgentConnection } from '#common/coding-agent'
import { CodingAgentClient } from './codingAgentClient'

afterEach(() => vi.unstubAllGlobals())

const connection: CodingAgentConnection = {
  source_id: 'source', generation: 'generation', state: 'connected',
  installation_id: 'installation', version: 'codex-cli fixture', capabilities: {},
}
const scope = { source_id: 'source', generation: 'generation' }

test('断开、回答和上传只发送归属字段，不泄漏连接状态到严格请求合同', async () => {
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ id: 'image', source_id: 'source', name: 'image.png', mime: 'image/png', size: 3, state: 'ready' }))
  vi.stubGlobal('fetch', fetch)
  const api = new CodingAgentClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  await api.disconnect(connection)
  await api.answer(connection, 'question', 'submit', { choice: ['one'] })
  // jsdom 的 File 尚未实现 arrayBuffer；替身仅补齐生产读取的文件接口。
  const file = { name: 'image.png', size: 3, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer } as File
  await api.upload(connection, file)
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))).toEqual([
    { ...scope, confirmed: true },
    { ...scope, operation_id: expect.stringMatching(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i), decision: 'submit', answers: { choice: ['one'] } },
    { ...scope, name: 'image.png', data: 'AQID' },
  ])
  expect(connection.state).toBe('connected')
})

test('读取目录只发送范围和查询条件，不附带连接元数据', async () => {
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => Response.json({ items: [] }))
  vi.stubGlobal('fetch', fetch)
  const api = new CodingAgentClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  await api.sessions(connection, { search: 'hello', archived: false })
  const url = new URL(String(fetch.mock.calls[0]?.[0]))
  expect(Object.fromEntries(url.searchParams)).toEqual({ ...scope, search: 'hello', archived: 'false' })
})
