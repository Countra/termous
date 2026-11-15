import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import { stopDevelopmentProcess } from './restart.mjs'

test('计划关闭委托插件，确认旧实例退出后才允许继续', async () => {
  const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null })
  await stopDevelopmentProcess(child, { current: () => child, exit: async () => { child.exitCode = 0 } })
  assert.equal(child.listenerCount('exit'), 0)
  await assert.rejects(stopDevelopmentProcess(Object.assign(new EventEmitter(), { exitCode: null, signalCode: null }), { current: () => child, exit: async () => { throw new Error('不得关闭') } }), /归属/)
})

test('开发进程拒绝退出时报告错误，不启动另一个实例', async () => {
  const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null })
  await assert.rejects(stopDevelopmentProcess(child, { current: () => child, exit: () => new Promise(() => {}) }, 5), /尚未退出/)
  await assert.rejects(stopDevelopmentProcess(child, { current: () => child, exit: async () => {} }), /尚未退出/)
  assert.equal(child.listenerCount('exit'), 0)
})

test('开发进程终止产生异步错误时向上报告并移除监听', async () => {
  const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null })
  await assert.rejects(stopDevelopmentProcess(child, { current: () => child, exit: async () => { child.emit('error', new Error('fixture denied')) } }), /fixture denied/)
  assert.equal(child.listenerCount('exit'), 0)
  assert.equal(child.listenerCount('error'), 0)
})

test('真实插件包装退出监听时，计划重启不会退出宿主进程', { timeout: 20000 }, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'termous-plugin-restart-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const launcher = path.join(directory, 'node.cjs')
  await writeFile(launcher, `module.exports = ${JSON.stringify(process.execPath)}`)
  const source = `
    import { startup } from 'vite-plugin-electron';
    import { stopDevelopmentProcess } from './scripts/desktop-development/restart.mjs';
    await startup(['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }, process.argv[1]);
    const child = process.electronApp;
    await stopDevelopmentProcess(child, { current: () => process.electronApp, exit: () => startup.exit() });
    console.log('managed-restart-complete');
  `
  const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '--eval', source, launcher], { windowsHide: true, timeout: 15000 })
  assert.match(stdout, /managed-restart-complete/)
})
