import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { importFile } from './import.ts'
import { exportFile } from './export.ts'
import { RemoteExchange } from './remote.ts'

test('远控流程交换仅传递规范化包内路径，拒绝越界响应且保留已存在的目标', async t => {
  const root = path.resolve('../TEMP/workflow-exchange')
  await mkdir(root, { recursive: true })
  const dir = await mkdtemp(path.join(root, 'remote-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const manifest = JSON.stringify({ format: 'termous.desktop-workflow', format_version: 1, definition: { steps: [] }, assets: [] })
  const selected = path.join(dir, '用户选择的名称.json')
  await writeFile(selected, manifest)
  const source = { path: 'workflow.json', data: Buffer.from(manifest).toString('base64') }
  const parts = [source]
  let connected = true
  const remote = new RemoteExchange(async ({ action, payload }) => {
    if (action === 'exchange.import') {
      assert.deepEqual(JSON.parse(payload), { parts: [source] })
      return '{"id":"workflow_import_remote"}'
    }
    assert.equal(action, 'exchange.export')
    assert.deepEqual(JSON.parse(payload), { id: 'example', version: 3, format: 'json' })
    return JSON.stringify({ parts })
  }, () => { if (!connected) throw new Error('remote_disconnected') })
  const { signal } = new AbortController()
  const imported = await importFile(remote, selected, signal, () => {})
  assert.equal(imported, 'workflow_import_remote')
  const target = path.join(dir, 'result.json')
  await exportFile(remote, 'example', 3, 'json', target, signal, () => {})
  assert.equal(await readFile(target, 'utf8'), manifest)
  await writeFile(target, '已有文件')
  await assert.rejects(exportFile(remote, 'example', 3, 'json', target, signal, (_bytes, _total, publishing) => {
    if (publishing) connected = false
  }), /remote_disconnected/)
  assert.equal(await readFile(target, 'utf8'), '已有文件')
  connected = true
  parts.push({ path: '../other.png', data: source.data })
  await assert.rejects(exportFile(remote, 'example', 3, 'json', target, signal, () => {}), /workflow_exchange_response_invalid/)
  assert.equal(await readFile(target, 'utf8'), '已有文件')
})
