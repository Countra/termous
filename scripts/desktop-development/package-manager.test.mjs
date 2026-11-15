import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import test from 'node:test'
import { packageManagerCommand } from './package-manager.mjs'

const execute = promisify(execFile)
const parameters = ['', '中文 参数', '"引号"', 'a&b', '$(echo value)', '; exit 9']

test('原生包管理器入口直接启动，空格和特殊字符参数不经过 Shell 解释', async () => {
  const command = packageManagerCommand([
    '-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', '--', ...parameters,
  ], { entry: process.execPath })
  const { stdout } = await execute(command.command, command.args, { windowsHide: true, timeout: 10000 })
  assert.deepEqual(JSON.parse(stdout), parameters)
})

test('JavaScript 包管理器入口由当前 Node 执行，支持含中文与空格的路径', async t => {
  const root = path.resolve(fileURLToPath(new URL('../../../TEMP/package-manager-tests/', import.meta.url)))
  await mkdir(root, { recursive: true })
  const directory = await mkdtemp(path.join(root, 'pnpm 启动-'))
  assert.equal(path.dirname(directory), root)
  t.after(() => rm(directory, { recursive: true, force: true }))
  for (const extension of ['js', 'cjs', 'mjs']) {
    const entry = path.join(directory, `pnpm 入口.${extension}`)
    await writeFile(entry, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))')
    const command = packageManagerCommand(parameters, { entry })
    const { stdout } = await execute(command.command, command.args, { windowsHide: true, timeout: 10000 })
    assert.deepEqual(JSON.parse(stdout), parameters)
  }
})

test('原生入口执行失败保留实际退出码', async () => {
  const command = packageManagerCommand(['-e', 'process.exitCode = 7'], { entry: process.execPath })
  await assert.rejects(execute(command.command, command.args, { windowsHide: true, timeout: 10000 }), { code: 7 })
})

test('缺少有效包管理器入口时明确提示原有启动方式', () => {
  for (const entry of [null, '', ' ', 42]) {
    assert.throws(() => packageManagerCommand([], { entry }), /请通过 pnpm run dev 或 pnpm run dev:env/)
  }
})
