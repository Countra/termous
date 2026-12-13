import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cloudOrigin, cohort, validateEntry, verifyFile, type ReleaseEntry } from './client.ts'

const id = randomUUID()
const item: ReleaseEntry = {
  release: { version: '2.0.1', title: 'Termous', notes: '', notes_en: '' },
  publication: { id, channel: 'stable', published_at: '2026-12-12T00:00:00Z' },
  artifact: {
    id: randomUUID(),
    platform: 'windows',
    arch: 'x64',
    filename: 'Termous Setup.exe',
    format: 'nsis',
    sha256: createHash('sha256').update('test').digest('hex'),
  },
  download_path: '/api/v1/releases/downloads/' + id + '/Termous%20Setup.exe',
  size: 4,
  sha512: createHash('sha512').update('test').digest('base64'),
}
test('使用当前 Core 地址，拒绝未配置及包含非根路径的地址', () => {
  assert.equal(
    cloudOrigin({ configured: true, origin: 'https://self.example.test:8443/' }),
    'https://self.example.test:8443',
  )
  assert.throws(() => cloudOrigin({ configured: false, origin: 'https://self.example.test' }))
  assert.throws(() => cloudOrigin({ configured: true, origin: 'https://self.example.test/admin' }))
})
test('限制渠道、安装包、文件摘要和下载路径', () => {
  const validate = (e: ReleaseEntry) => validateEntry(e, 'windows', 'x64', 'stable')
  assert.equal(validate(item), item)
  assert.throws(() => validateEntry(item, 'windows', 'x64', 'beta'))
  assert.throws(() => validate({ ...item, release: { ...item.release, version: '2.0.1-beta.2' } }))
  assert.throws(() => validate({ ...item, download_path: 'https://example.test/file.exe' }))
  assert.throws(() => validate({ ...item, publication: { ...item.publication, channel: 'beta' } }))
  assert.throws(() => validate({ ...item, artifact: { ...item.artifact, arch: 'arm64' } }))
  assert.throws(() => validate({ ...item, artifact: { ...item.artifact, id: '-'.repeat(36) } }))
  assert.throws(() => validate({ ...item, artifact: { ...item.artifact, filename: '../Setup.exe' } }))
  assert.throws(() => validate({ ...item, sha512: 'bad' }))
})
test('按云地址隔离灰度标识，拒绝等长替换的安装包', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'termous-updates-'))
  try {
    const a = await cohort(dir, 'https://one.example.test')
    assert.equal(a, await cohort(dir, 'https://one.example.test'))
    assert.notEqual(a, await cohort(dir, 'https://two.example.test'))
    const file = path.join(dir, 'test.bin')
    await writeFile(file, 'test')
    await verifyFile(file, item)
    await writeFile(file, 'test'.toUpperCase())
    await assert.rejects(verifyFile(file, item), { code: 'UPDATE_HASH_MISMATCH' })
  } finally {
    await rm(dir, { force: true, recursive: true })
  }
})
