import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { shellFingerprint } from './prepare.mjs'

test('开发壳缓存随 Electron 或打包器升级失效', async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const fingerprint = (...versions) => shellFingerprint(root, versions[0], 'win32', 'x64', versions[1])
  const current = await fingerprint('45.3.2', '26.18.1')
  assert.equal(await fingerprint('45.3.2', '26.18.1'), current)
  assert.notEqual(await fingerprint('45.3.3', '26.18.1'), current)
  assert.notEqual(await fingerprint('45.3.2', '26.18.2'), current)
})
