import assert from 'node:assert/strict'
import test from 'node:test'
import { IntegrationManager } from './manager.ts'
import type { IntegrationCorePort, IntegrationHostConfig } from '../contracts/integrations.ts'

test('过期授权或迟到提交回执不关闭新版连接', async () => {
  const url = 'https://mcp.example.test/mcp'
  const config: IntegrationHostConfig = {
    source: { id: 'fixture', kind: 'mcp', name: 'fixture', revision: 3, enabled: true,
      startup_confirmed: true, mcp: { transport: 'http', url, auth: 'oauth' },
      secret_configured: true, created_at: '', updated_at: '' },
    secret: { oauth: { serverUrl: url, tokens: { access_token: 'fixture-only', token_type: 'Bearer' } } },
  }
  const aborted = new AbortController()
  const core = {
    config: async () => config,
    saveTools: async () => {},
    beginOAuth: async (_source: string, revision: number) => {
      if (revision === 2) throw new Error('INTEGRATION_CONFIG_CHANGED')
      assert.equal(revision, 1)
      aborted.abort()
      return { ...config, source: { ...config.source, revision: 2, enabled: false, auth_state: 'required' } }
    },
  } as unknown as IntegrationCorePort
  let starts = 0
  const manager = new IntegrationManager(core, { ensureSupervised: async () => {}, fetch: async (input, init) => {
    assert.equal(String(input), url)
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer fixture-only')
    const message = JSON.parse(String(init?.body))
    if (message.method === 'initialize') {
      starts++
      return Response.json({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: message.params.protocolVersion,
        capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } } })
    }
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 })
    assert.equal(message.method, 'tools/list')
    return Response.json({ jsonrpc: '2.0', id: message.id, result: { tools: [] } })
  } })
  const open = async () => { assert.fail('过期或已取消的授权打开了浏览器') }
  try {
    const connected = await manager.test(config.source.id, config.source.revision)
    await assert.rejects(manager.login(config.source.id, 2, open), { message: 'INTEGRATION_CONFIG_CHANGED' })
    assert.equal((await manager.test(config.source.id, config.source.revision)).generation, connected.generation)
    await assert.rejects(manager.login(config.source.id, 1, open, aborted.signal), error => error === aborted.signal.reason)
    assert.equal((await manager.test(config.source.id, config.source.revision)).generation, connected.generation)
    assert.equal(starts, 1)
  } finally { await manager.close() }
})
