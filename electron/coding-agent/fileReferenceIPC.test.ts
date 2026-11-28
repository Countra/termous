import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import type { IpcMain, IpcMainInvokeEvent } from 'electron'
import { codingAgentFileReferenceChannel } from '#common/coding-agent'
import { openCodingAgentFileReference, registerCodingAgentFileReferenceIPC } from './fileReferenceIPC.ts'

test('文件动作验证实际目标，并通过系统打开器打开文件或所在目录', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'termous-file-reference-'))
  t.after(() => rm(directory, { recursive: true }))
  const workspace = path.join(directory, 'project folder')
  await mkdir(workspace)
  const file = path.join(workspace, 'notes.md'), source = path.join(workspace, 'main.js')
  const shortcut = path.join(workspace, 'shortcut.url'), missing = path.join(workspace, 'deleted.md')
  await Promise.all([writeFile(file, ''), writeFile(source, ''), writeFile(shortcut, '')])
  const opened: string[] = [], edited: string[] = []
  const desktop = { async openPath(target: string) { opened.push(target); return '' } }
  const edit = async (target: string) => { edited.push(target) }
  assert.deepEqual(await openCodingAgentFileReference('open', file, desktop, edit), { ok: true })
  assert.deepEqual(await openCodingAgentFileReference('directory', missing, desktop, edit), { ok: true })
  assert.deepEqual(await openCodingAgentFileReference('folder', workspace, desktop, edit), { ok: true })
  assert.deepEqual(await openCodingAgentFileReference('folder', file, desktop, edit), { ok: false, error: 'invalid' })
  assert.deepEqual(await openCodingAgentFileReference('open', source, desktop, edit), { ok: true })
  assert.deepEqual(await openCodingAgentFileReference('open', shortcut, desktop, edit), { ok: false, error: 'unsupported' })
  assert.deepEqual(await openCodingAgentFileReference('open', missing, desktop, edit), { ok: false, error: 'missing' })
  assert.deepEqual(await openCodingAgentFileReference('open', '//host/share/notes.md', desktop, edit), { ok: false, error: 'invalid' })
  assert.deepEqual(await openCodingAgentFileReference('open', file, { openPath: async () => 'no handler' }, edit), { ok: false, error: 'failed' })
  assert.deepEqual(opened.map(target => path.basename(target)), process.platform === 'win32' ? ['notes.md', 'project folder', 'project folder'] : ['notes.md', 'project folder', 'project folder', 'main.js'])
  assert.deepEqual(edited.map(target => path.basename(target)), process.platform === 'win32' ? ['main.js'] : [])
})

test('文件动作不接受其他窗口或子框架的调用', async () => {
  let invoke!: Parameters<IpcMain['handle']>[1]
  registerCodingAgentFileReferenceIPC({
    ipc: { handle(channel, listener) { assert.equal(channel, codingAgentFileReferenceChannel); invoke = listener } },
    trusted: () => false,
    shell: { openPath: async () => assert.fail('非受信任窗口不能调用打开器') },
  })
  assert.deepEqual(await invoke({} as IpcMainInvokeEvent, 'open', 'C:/test.txt'), { ok: false, error: 'invalid' })
})
