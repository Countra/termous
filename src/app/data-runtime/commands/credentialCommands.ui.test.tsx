import { afterEach, expect, test, vi } from 'vitest'
import type { CredentialInput, CredentialView } from '#entities/credential'
import { CredentialClient } from '../api/gateways/credentialsClient.ts'
import { createCredentialCommands } from './credentialCommands.ts'

afterEach(() => vi.unstubAllGlobals())

const replacement: CredentialInput = {
  name: '测试私钥',
  type: 'private_key',
  vault_id: 'local',
  secret: 'fixture-private-key',
  metadata: { passphrase_credential_id: 'saved-passphrase' },
  ssh_key_info: {
    algorithm: 'ed25519',
    fingerprint_sha256: 'fixture-fingerprint',
    public_key: 'fixture-public-key',
  },
}

test('用已保存的口令更新私钥时，PATCH 仅发送 Core 接受的字段', async () => {
  const saved: CredentialView = {
    id: 'existing-key', name: replacement.name, type: replacement.type, vault_id: replacement.vault_id,
    metadata: replacement.metadata, bound_host_count: 0,
  }
  const fetch = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>()
    .mockImplementation(async () => Response.json(saved))
  vi.stubGlobal('fetch', fetch)
  const load = vi.fn().mockResolvedValue(undefined)
  const api = new CredentialClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const commands = createCredentialCommands(api, load, vi.fn(), () => true)

  await expect(commands.updateCredential(saved.id, replacement)).resolves.toEqual(saved)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, request] = fetch.mock.calls[0]
  expect(url.pathname).toBe('/api/v1/credentials/existing-key')
  expect(request.method).toBe('PATCH')
  expect(JSON.parse(String(request.body))).toEqual({
    name: replacement.name, type: replacement.type, vault_id: replacement.vault_id,
    secret: replacement.secret, metadata: { passphrase_credential_id: 'saved-passphrase' },
  })
  expect(load).toHaveBeenCalledExactlyOnceWith('silent')
})

test('更新已有私钥携带待创建的口令时，在发出请求前拒绝', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const load = vi.fn()
  const api = new CredentialClient({ apiBaseUrl: 'http://127.0.0.1:8122' })
  const commands = createCredentialCommands(api, load, vi.fn(), () => true)

  await expect(commands.updateCredential('existing-key', {
    ...replacement,
    metadata: {},
    pending_passphrase: { name: '测试口令', secret: 'fixture-passphrase' },
  })).rejects.toMatchObject({ code: 'credential_update_requires_saved_passphrase' })
  expect(fetch).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
})
