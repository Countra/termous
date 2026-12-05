import assert from 'node:assert/strict'
import test from 'node:test'
import type { CredentialView } from '#entities/credential'
import type { AppData } from './appData.ts'
import { createCredentialCatalog } from './credentialCatalogState.ts'

function fixture(id: string, type: CredentialView['type']): CredentialView {
  return { id, name: id, type, vault_id: 'local', metadata: {}, bound_host_count: 0 }
}

function startCatalog(credentials: () => Promise<CredentialView[]>) {
  const gateway = { credentials }
  let data = { credentials: [] } as unknown as AppData
  const catalog = createCredentialCatalog(gateway, (update) => {
    data = typeof update === 'function' ? update(data) : update
  })
  return { gateway, catalog, getCredentials: () => data.credentials }
}

test('私钥组合回执先进入目录，读取并发时仍保护已知的口令引用', async () => {
  const passphrase = fixture('phrase', 'private_key_passphrase')
  const key = { ...fixture('private', 'private_key'), metadata: { passphrase_credential_id: passphrase.id } }
  const authoritative = [key, { ...passphrase, bound_host_count: 2 }]
  const { gateway, catalog, getCredentials } = startCatalog(async () => authoritative)

  const before = catalog.beginRead(gateway)
  assert.equal(catalog.acceptCreated(gateway, key, passphrase), true)
  assert.equal(catalog.acceptRead(before), false)
  assert.equal(getCredentials().find((item) => item.id === passphrase.id)?.bound_host_count, 1)
  await catalog.refresh(gateway)
  assert.deepEqual(getCredentials(), authoritative)
})

test('同一目录中的并发回读共享请求，晚到的旧响应不能覆盖创建结果', async () => {
  const reads: Array<(value: CredentialView[]) => void> = []
  const { gateway, catalog, getCredentials } = startCatalog(() => new Promise((resolve) => { reads.push(resolve) }))
  const first = catalog.refresh(gateway)
  const password = fixture('password', 'password')
  assert.equal(catalog.acceptCreated(gateway, password), true)
  assert.equal(catalog.refresh(gateway), first)
  reads[0]([])
  await Promise.resolve()
  assert.deepEqual(getCredentials(), [password])
  assert.equal(reads.length, 2)
  reads[1]([password])
  await first
  assert.deepEqual(getCredentials(), [password])
})

test('手动核对发起新请求，先前的后台回读不能覆盖核对结果', async () => {
  const reads: Array<(value: CredentialView[]) => void> = []
  const { gateway, catalog, getCredentials } = startCatalog(() => new Promise((resolve) => { reads.push(resolve) }))
  const background = catalog.refresh(gateway)
  const manual = catalog.refresh(gateway, { fresh: true })
  assert.equal(reads.length, 2)
  assert.equal(catalog.refresh(gateway), manual)

  const credential = fixture('saved', 'password')
  reads[1]([credential])
  await manual
  reads[0]([])
  await background
  assert.deepEqual(getCredentials(), [credential])
})

test('写入前开始的读取失败后，等待写入后的目录', async () => {
  const credential = fixture('saved', 'password')
  let rejectRead!: (reason: Error) => void
  let readCount = 0
  const { gateway, catalog, getCredentials } = startCatalog(() => {
    readCount++
    if (readCount > 1) return Promise.resolve([credential])
    return new Promise((_, reject) => { rejectRead = reject })
  })
  const reading = catalog.refresh(gateway)
  assert.equal(catalog.markWrite(gateway), true)
  rejectRead(new Error('旧读请求失败'))

  await reading
  assert.equal(readCount, 2)
  assert.deepEqual(getCredentials(), [credential])
})

test('已接受的较新读取和替换后的网关阻止旧快照重新提交', () => {
  const { gateway, catalog } = startCatalog(async () => [])
  const old = catalog.beginRead(gateway)
  const latest = catalog.beginRead(gateway)
  assert.equal(catalog.acceptRead(latest), true)
  assert.equal(catalog.acceptRead(old), false)

  const previousRuntime = catalog.beginRead(gateway)
  const nextGateway = { credentials: async () => [] }
  catalog.setGateway(nextGateway)
  assert.equal(catalog.acceptRead(previousRuntime), false)
  assert.equal(catalog.acceptCreated(gateway, fixture('stale', 'password')), false)
  assert.equal(catalog.acceptRead(catalog.beginRead(nextGateway)), true)
})
