import { webcrypto } from 'node:crypto'
import { afterEach, expect, test, vi } from 'vitest'
import type { CloudLoginChallenge, CloudStatus } from '#common/contracts'
import { CloudClient } from './cloudClient'

afterEach(() => vi.unstubAllGlobals())

test('本机改名接口携带账号代次和名称版本，不允许指定其他设备', async () => {
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => Response.json({ id: 'current', user_id: 'owner', name: '我的电脑', name_revision: '1', signing_key: 'key', recipient: 'recipient', status: 'pending', created_at: '2026-10-08T00:00:00Z' }))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const result = await api.updateDeviceName('account', '我的电脑', '0')
  expect(result.name_revision).toBe('1')
  expect(String(fetch.mock.calls[0]?.[0])).toBe('http://127.0.0.1:8122/api/v1/cloud/devices/current/name')
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: 'PATCH', body: JSON.stringify({ generation: 'account', name: '我的电脑', expected_revision: '0' }) })
})

test('登录会话分页原样传递游标，并解码来源和云端期限', async () => {
  const serverTime = '2026-12-04T00:00:00Z'
  const ends = '2026-12-05T00:00:00Z'
  const row = { id: 'fixture', kind: 'browser', device_id: '', platform: 'ios', state: 'active', current: true,
    login_ip: '2001:db8::2', created_at: serverTime, expires_at: ends, valid_until: ends }
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => Response.json({
    items: [row], next: '', has_more: false, server_time: serverTime,
  }))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const controller = new AbortController()
  const result = await api.sessionPage('fixture-generation', 'opaque+/=\u0026', controller.signal)
  const target = new URL(String(fetch.mock.calls[0][0]))
  expect(target.pathname).toBe('/api/v1/cloud/sessions/page')
  expect(target.searchParams.get('generation')).toBe('fixture-generation')
  expect(target.searchParams.get('after')).toBe('opaque+/=\u0026')
  expect(result).toMatchObject({ items: [row], server_time: serverTime })
})

function securityResponse(contract: string) {
  return { account: { contract, managed_recovery: false, mfa_enabled: true, mfa_revision: '1' },
    recovery: { policy: { workspace_id: 'workspace_fixture', status: 'disabled', revision: '0', updated_at: '2026-10-02T00:00:00Z' }, available: false },
    membership_initialized: true, keys_verified: true }
}

test.each(['cloud-authorization-v1', 'cloud-recovery-safeguards-v1', 'cloud-direct-approval-v1'])('安全概要经过真实 Gateway 解码支持合同 %s', async contract => {
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => Response.json(securityResponse(contract)))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const result = await api.security('current')
  expect(result.account.contract).toBe(contract)
  expect(result.account.mfa_enabled).toBe(true)
  expect(result.keys_verified).toBe(true)
  expect(String(fetch.mock.calls[0]?.[0])).toBe('http://127.0.0.1:8122/api/v1/cloud/security?generation=current')
})

test('安全概要拒绝未知合同，不将新策略推断为已关闭', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(securityResponse('unknown-security-contract'))))
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  await expect(api.security('current')).rejects.toThrow('CLOUD_RESPONSE_INVALID')
})

test('云状态请求在账号切换后才返回时，调用方同样获得当前账号状态', async () => {
  let respond!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { respond = resolve })))
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const before: CloudStatus = { generation: 'before', revision: 1, binding_id: 'old-account', configured: true, authenticated: true, phase: 'ready', confirmed: true, auto_sync: true, pending: 0, conflicts: 0 }
  api.acceptStatus(before)
  const pending = api.status()
  const current = { ...before, generation: 'after', binding_id: 'new-account', revision: 2 }
  api.acceptStatus(current)
  respond(Response.json(before))
  expect(await pending).toEqual(current)
  expect(api.getStatus()).toEqual(current)
})

test('密码阶段只交付二步验证挑战，不切换账号状态或泄露远端令牌', async () => {
  const challenge: CloudLoginChallenge = { id: 'local-fixture', server_time: '2040-01-01T00:00:00Z', expires_at: '2040-01-01T00:05:00Z', methods: ['totp', 'backup_code'] }
  vi.stubGlobal('crypto', webcrypto)
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ challenge: 'A'.repeat(43) }))
    .mockResolvedValueOnce(Response.json({ state: 'mfa_required', challenge }))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const current: CloudStatus = { generation: 'fixture', revision: 1, configured: true, authenticated: true, phase: 'ready', confirmed: true, auto_sync: true, pending: 0, conflicts: 0 }
  api.acceptStatus(current)
  expect(await api.login('fixture', 'fixture@example.test', 'synthetic-password')).toEqual({ state: 'mfa_required', challenge })
  expect(api.getStatus()).toEqual(current)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({ generation: 'fixture', email: 'fixture@example.test', purpose: 'login' })
  expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string)).toEqual({ generation: 'fixture', email: 'fixture@example.test', encrypted_password: expect.stringMatching(/^[A-Za-z0-9_-]{512}$/) })
})

test('登录密码超过加密提交长度时不获取挑战', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  await expect(api.login('fixture', 'fixture@example.test', '中'.repeat(86))).rejects.toThrow('password_submission_invalid')
  expect(fetch).not.toHaveBeenCalled()
})

test('迟到登录挑战不能用于切换后的账号，验证码失败不自动重放', async () => {
  let respond!: (response: Response) => void
  vi.stubGlobal('crypto', webcrypto)
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(() => new Promise<Response>((done) => { respond = done }))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const status: CloudStatus = { generation: 'before', revision: 1, configured: true, authenticated: false, phase: 'signed_out', confirmed: false, auto_sync: false, pending: 0, conflicts: 0 }
  api.acceptStatus(status)
  const pending = api.login('before', 'fixture@example.test', 'synthetic-password')
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
  api.acceptStatus({ ...status, generation: 'after', revision: 2 })
  respond(Response.json({ challenge: 'A'.repeat(43) }))
  await expect(pending).rejects.toThrow('CLOUD_STALE')
  const verification = api.verifyLogin('after', 'fixture', 'totp', '123456')
  respond(Response.json({ error: { code: 'CLOUD_OPERATION_FAILED', message: 'mfa_invalid_code' } }, { status: 400 }))
  await expect(verification).rejects.toThrow('mfa_invalid_code')
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string)).toEqual({ generation: 'after', challenge_id: 'fixture', method: 'totp', code: '123456' })
})

test('注册进度只提交代次和回执，只接受明确的布尔结果', async () => {
  const receipt = 'A'.repeat(43)
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ verified: true }))
    .mockResolvedValueOnce(Response.json({ verified: 'true' }))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const { signal } = new AbortController()
  expect(await api.registrationVerified('fixture', receipt, signal)).toBe(true)
  expect(await api.registrationVerified('fixture', receipt, signal)).toBe(false)
  expect(new URL(String(fetch.mock.calls[0]![0])).pathname).toBe('/api/v1/cloud/auth/registration/verification')
  expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({ generation: 'fixture', receipt })
})

test('注册只将挑战和密文提交给本机 Core', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ challenge: 'A'.repeat(43) }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const email = 'synthetic-registration@example.test'
  expect(await api.auth('register', { generation: 'fixture', email, password: ' Synthetic-password! ' })).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({ generation: 'fixture', email, purpose: 'register' })
  expect(new URL(String(fetch.mock.calls[1]![0])).pathname).toBe('/api/v1/cloud/auth/register')
  expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string)).toEqual({ generation: 'fixture', email, encrypted_password: expect.stringMatching(/^[A-Za-z0-9_-]{512}$/) })
})

test('邮箱验证相关操作只提交各自需要的字段', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetch)
  const api = new CloudClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const form = { generation: 'fixture', email: 'synthetic@example.test', password: ' Synthetic-password! ', token: 'synthetic-proof' }
  await api.auth('resend-verification', form)
  await api.auth('verify-email', form)
  fetch.mockResolvedValueOnce(Response.json({ challenge: 'A'.repeat(43) }))
  await api.auth('password-reset/confirm', form)
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(init!.body as string))).toEqual([
    { generation: form.generation, email: form.email },
    { generation: form.generation, token: form.token },
    { generation: form.generation, token: form.token, purpose: 'reset_password' },
    { generation: form.generation, token: form.token, encrypted_password: expect.stringMatching(/^[A-Za-z0-9_-]{512}$/) },
  ])
})
