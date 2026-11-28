import assert from 'node:assert/strict'
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { createCanonicalTempDirectory } from '../test-support/temp-directory.ts'
import { freezeUpdateSimulationBaseline, importFrozenBaseline, validateFrozenBaseline } from './baseline.mjs'
import { buildUpdateSimulationFixtures } from './build-fixtures.mjs'

const runtime = {
  source_commit: 'a'.repeat(40),
  versions: { electron: '43.1.1', 'electron-builder': '26.15.3', 'electron-updater': '6.8.9',
    'builder-util-runtime': '9.7.0', 'vite-plugin-electron': '1.1.0' },
}

async function baseline(root) {
  const resources = path.join(root, 'win-unpacked/resources')
  await mkdir(resources, { recursive: true })
  await writeFile(path.join(root, 'win-unpacked/TermousUpdateSimulation.exe'), 'isolated-old-runtime')
  await writeFile(path.join(resources, 'update-simulation-profile.marker'), 'termous-update-simulation-v1\n')
  await writeFile(path.join(resources, 'app-update.yml'), [
    'provider: generic', 'url: http://127.0.0.1:18991', 'useMultipleRangeRequest: false',
    'updaterCacheDirName: termous-update-simulation-updater',
  ].join('\n'))
}

test('冻结基线保留旧运行时且不可覆盖，导入校验全部字节', async () => {
  const root = await createCanonicalTempDirectory('termous-frozen-baseline-')
  const source = path.join(root, 'source')
  const frozen = path.join(root, 'frozen')
  const destination = path.join(root, 'destination')
  try {
    await baseline(source)
    const record = await freezeUpdateSimulationBaseline({ source, destination: frozen, runtime })
    assert.deepEqual(record.versions, runtime.versions)
    assert.equal(record.files.length, 3)
    await assert.rejects(freezeUpdateSimulationBaseline({ source, destination: frozen, runtime }), /EEXIST/)
    assert.deepEqual(await importFrozenBaseline(frozen, destination), record)
    await assert.rejects(importFrozenBaseline(frozen, destination), /EEXIST/)
    await writeFile(path.join(frozen, 'baseline/win-unpacked/TermousUpdateSimulation.exe'), 'changed')
    await assert.rejects(validateFrozenBaseline(frozen), /哈希已变化/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('无效或重叠基线在清理模拟输出前失败，保留既有文件', async () => {
  const root = await createCanonicalTempDirectory('termous-baseline-boundary-')
  const outputRoot = path.join(root, 'release/update-simulation')
  const source = path.join(root, 'source')
  try {
    await baseline(source)
    await assert.rejects(freezeUpdateSimulationBaseline({ source, destination: path.join(source, '..nested'), runtime }), /不能重叠/)
    await assert.rejects(freezeUpdateSimulationBaseline({ source, destination: path.join(root, 'invalid'), runtime: {} }), /缺少源码提交/)
    const frozen = path.join(outputRoot, 'frozen')
    await mkdir(outputRoot, { recursive: true })
    await freezeUpdateSimulationBaseline({ source, destination: frozen, runtime })
    const sentinel = path.join(outputRoot, 'keep.txt')
    await writeFile(sentinel, 'keep')
    await assert.rejects(buildUpdateSimulationFixtures({ webDirectory: root, outputRoot, frozenBaseline: frozen }), /不能重叠/)
    assert.equal(await readFile(sentinel, 'utf8'), 'keep')
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('冻结基线拒绝目录链接与非隔离更新源', async context => {
  const root = await createCanonicalTempDirectory('termous-baseline-link-')
  const source = path.join(root, 'source')
  try {
    await baseline(source)
    await writeFile(path.join(source, 'win-unpacked/resources/app-update.yml'), 'provider: github\n')
    await assert.rejects(freezeUpdateSimulationBaseline({ source, destination: path.join(root, 'invalid'), runtime }), /loopback/)
    await baseline(source)
    try { await symlink(source, path.join(source, 'linked'), process.platform === 'win32' ? 'junction' : 'dir') }
    catch (error) {
      if (['EPERM', 'EACCES'].includes(error.code)) { context.skip('系统不允许创建测试链接'); return }
      throw error
    }
    await assert.rejects(freezeUpdateSimulationBaseline({ source, destination: path.join(root, 'linked-frozen'), runtime }), /包含链接/)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test('候选构建使用冻结旧包并记录双方实际构建版本', async () => {
  const root = await createCanonicalTempDirectory('termous-cross-version-')
  const source = path.join(root, 'source')
  const frozen = path.join(root, 'frozen')
  const outputRoot = path.join(root, 'release/update-simulation')
  const candidate = path.join(outputRoot, 'candidate')
  const calls = []
  const current = { ...runtime, versions: { ...runtime.versions, electron: '45.3.2' } }
  try {
    await baseline(source)
    const record = await freezeUpdateSimulationBaseline({ source, destination: frozen, runtime })
    const result = await buildUpdateSimulationFixtures({ webDirectory: root, frozenBaseline: frozen }, {
      environment: {}, runtime: current,
      spawnProcess: async (_command, args) => {
        calls.push(args)
        if (args.includes('build')) {
          await mkdir(path.join(root, 'dist'), { recursive: true })
          await mkdir(path.join(root, 'dist-electron'), { recursive: true })
        }
        if (args.includes('nsis')) {
          await mkdir(candidate, { recursive: true })
          const installer = 'Termous-Update-Simulation-0.0.2-windows-x64-setup.exe'
          await writeFile(path.join(candidate, installer), 'new-installer')
          await writeFile(path.join(candidate, `${installer}.blockmap`), 'map')
          await writeFile(path.join(candidate, 'latest.yml'), `version: 0.0.2\nfiles:\n  - url: ${installer}\n`)
        }
      },
    })
    assert.equal(calls.length, 3)
    assert.equal(calls.some(args => args.includes('dir')), false)
    assert.deepEqual(result.descriptor.baseline_runtime, runtime)
    assert.deepEqual(result.descriptor.candidate_runtime, current)
    assert.deepEqual((await validateFrozenBaseline(frozen)).descriptor, record)
    assert.equal(await readFile(result.baselineExecutable, 'utf8'), 'isolated-old-runtime')
  } finally { await rm(root, { recursive: true, force: true }) }
})
