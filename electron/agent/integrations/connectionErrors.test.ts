import assert from 'node:assert/strict'
import test from 'node:test'
import { McpAuthRequiredError, McpConnectionClosedError, McpHttpError, McpTimeoutError } from '@earendil-works/pi-mcp'
import { integrationConnectionError } from './connectionErrors.ts'

test('连接错误区分超时、进程失败和主动取消，不转发原始诊断', () => {
  const active = new AbortController().signal
  const code = (error: unknown, signal = active, stdio = true) => {
    const result = integrationConnectionError(error, signal, stdio)
    assert.ok(result instanceof Error)
    return result.message
  }
  assert.equal(code(new McpTimeoutError(15000)), 'INTEGRATION_CONNECT_TIMEOUT')
  assert.equal(code(new Error('closed'), AbortSignal.abort(new DOMException('deadline', 'TimeoutError'))), 'INTEGRATION_CONNECT_TIMEOUT')
  assert.equal(code(new McpConnectionClosedError('private output')), 'INTEGRATION_INITIALIZATION_EXITED')
  for (const errno of ['ENOENT', 'EACCES', 'EPERM']) {
    assert.equal(code(Object.assign(new Error('private path'), {code: errno})), 'INTEGRATION_PROCESS_START_FAILED')
  }
  const cancelled = new DOMException('cancelled', 'AbortError')
  assert.equal(integrationConnectionError(new McpTimeoutError(15000), AbortSignal.abort(cancelled), true), cancelled)
  const remote = new Error('server reported ENOENT or timeout')
  assert.equal(integrationConnectionError(remote, active, true), remote)
  const lost = new McpConnectionClosedError()
  assert.equal(integrationConnectionError(lost, active, false), lost)
})

test('HTTP 认证挑战和普通权限拒绝使用不同的诊断', () => {
  const signal = new AbortController().signal
  const unauthorized = new McpAuthRequiredError(new Response(null, { status: 401 }), 'fixture-only')
  assert.deepEqual(integrationConnectionError(unauthorized, signal, false, true), new Error('INTEGRATION_AUTH_REQUIRED'))
  assert.deepEqual(integrationConnectionError(unauthorized, signal, false), new Error('INTEGRATION_HTTP_CREDENTIALS_REQUIRED'))
  const forbidden = new McpHttpError(403, 'fixture-only')
  assert.deepEqual(integrationConnectionError(forbidden, signal, false, true), new Error('INTEGRATION_HTTP_FORBIDDEN'))
})
