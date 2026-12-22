import assert from 'node:assert/strict'
import { link, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import identities from '../../common/desktop-identity/identities.json' with { type: 'json' }
import { helpers, inspectMacBundle, usage, usageKey, verifyMacBundle } from '../build/macos-bundle.mjs'
import { macSigning, signMacBundle } from '../build/macos-signing.mjs'
import production from '../desktop-development/production-builder.mjs'
import { createCanonicalTempDirectory } from '../test-support/temp-directory.ts'

async function fixture(t, channel = 'production') {
  const root = await createCanonicalTempDirectory('mac-sign-')
  t.after(() => rm(root, { recursive: true, force: true }))
  const identity = identities[channel]
  const application = path.join(root, identity.name + '.app')
  const contents = path.join(application, 'Contents')
  const files = ['Info.plist', 'MacOS/' + identity.executableName, 'Frameworks/Test.framework/Libraries/lib.dylib',
    'Frameworks/Helper.app/Contents/Info.plist',
    'Resources/agent/skills/termous-desktop/SKILL.md', 'runtime/python/test.so', 'bin/agent-desktop/asset.dylib',
    ...channel === 'production' ? helpers : []]
  for (const file of files) {
    const target = path.join(contents, file)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, 'fixture', { mode: 0o755 })
  }
  const calls = []
  async function tool(name, args, input) {
    calls.push([name, ...args])
    if (name === 'plutil' && input) return { stdout: input }
    if (name === 'plutil' && args[0] === '-convert') {
      return { stdout: JSON.stringify({ CFBundleIdentifier: identity.appId, CFBundleExecutable: identity.executableName, [usageKey]: usage.en }) }
    }
    if (name === 'plutil') {
      const text = await readFile(args.at(-1), 'utf8')
      return { stdout: JSON.parse(text.slice(text.indexOf('=') + 1, -2)) }
    }
    const file = args.at(-1)
    const app = file.endsWith('.app')
    const id = identity.appId + (file === application ? '' : app ? '.helper' : '.' + path.basename(file))
    return { stderr: `Signature=adhoc\nIdentifier=${id}\n`, stdout: app ?
      JSON.stringify({ 'com.apple.security.cs.allow-jit': true, 'com.apple.security.cs.disable-library-validation': true }) : '' }
  }
  return { application, contents, calls, tool }
}

test('macOS 开发壳和正式包分开签署，辅助程序不继承 Electron 权限，不重签运行时资产', async t => {
  for (const channel of ['production', 'development']) {
    const { application, calls, tool } = await fixture(t, channel)
    const bundle = await inspectMacBundle(application, channel)
    await signMacBundle(bundle, tool)
    const signed = calls.filter(args => args[0] === 'codesign' && args.includes('--sign'))
    assert.deepEqual(signed.map(args => path.basename(args.at(-1))), [
      ...channel === 'production' ? helpers : [], ...bundle.children.map(file => path.basename(file)), path.basename(application),
    ])
    assert.deepEqual(bundle.children.map(file => path.basename(file)).sort(), ['Helper.app', 'Test.framework', 'lib.dylib'])
    assert.ok(bundle.children.findIndex(file => file.endsWith('.dylib')) < bundle.children.findIndex(file => file.endsWith('.framework')))
    for (const args of signed) {
      assert.equal(args[args.indexOf('--sign') + 1], '-')
      assert.ok(args.includes('--timestamp=none'))
      assert.ok(!args.includes('--deep'))
      assert.equal(args.includes('--entitlements'), args.at(-1).endsWith('.app'))
      if (bundle.programs.includes(args.at(-1))) {
        assert.ok(args.includes('com.termous.app.' + path.basename(args.at(-1))))
      }
    }
    assert.ok(calls.some(args => args.includes('--verify') && args.includes('--deep') && args.includes('--strict')))
    const verified = calls.filter(args => args[0] === 'codesign' && args.includes('--verify'))
    assert.deepEqual(verified.map(args => args.at(-1)), signed.map(args => args.at(-1)))
  }
})

test('macOS 正式包在首次签名前归置说明和许可证，保留运行时原路径', async t => {
  const { application, contents, tool } = await fixture(t)
  const documents = ['README.md', 'THIRD_PARTY_NOTICES.txt', 'licenses/rdp/FreeRDP-LICENSE.txt']
  await mkdir(path.join(contents, 'licenses/rdp'), { recursive: true })
  for (const file of documents) await writeFile(path.join(contents, file), file)
  const bundle = await inspectMacBundle(application, 'production')
  let checked = false
  await signMacBundle(bundle, async (name, args, input) => {
    if (!checked && name === 'codesign') {
      for (const file of documents) {
        await assert.rejects(readFile(path.join(contents, file)), { code: 'ENOENT' })
        assert.equal(await readFile(path.join(contents, 'Resources', file), 'utf8'), file)
      }
      assert.equal(await readFile(path.join(contents, 'runtime/python/test.so'), 'utf8'), 'fixture')
      checked = true
    }
    return tool(name, args, input)
  })
  assert.ok(checked)
})

test('macOS 分发文档重名时停止打包，不覆盖已有资源', async t => {
  const { application, contents, calls, tool } = await fixture(t)
  await writeFile(path.join(contents, 'README.md'), 'new')
  await writeFile(path.join(contents, 'THIRD_PARTY_NOTICES.txt'), 'notice')
  const target = path.join(contents, 'Resources/THIRD_PARTY_NOTICES.txt')
  await writeFile(target, 'existing')
  const bundle = await inspectMacBundle(application, 'production')
  await assert.rejects(signMacBundle(bundle, tool), /分发文档目标已存在/)
  assert.equal(await readFile(target, 'utf8'), 'existing')
  assert.equal(await readFile(path.join(contents, 'README.md'), 'utf8'), 'new')
  assert.ok(!calls.some(args => args[0] === 'codesign'))
})

test('macOS 签名前拒绝迁移后可能改变指向的许可证链接', async t => {
  const { application, contents } = await fixture(t)
  await mkdir(path.join(contents, 'licenses'))
  const windows = process.platform === 'win32'
  await symlink(windows ? path.join(contents, 'runtime') : '../runtime',
    path.join(contents, 'licenses/alias'), windows ? 'junction' : 'dir')
  await assert.rejects(inspectMacBundle(application, 'production'), /许可证目录不能包含链接/)
})

test('macOS 校验拒绝跳过签名、辅助程序多余权限或架构错误', async t => {
  const { application, tool } = await fixture(t)
  const bundle = await inspectMacBundle(application, 'production')
  await signMacBundle(bundle, tool)
  for (const change of [{ stderr: '' }, { stderr: 'Signature=adhoc\nIdentifier=other' }, { stdout: '{"jit":true}' }]) {
    await assert.rejects(verifyMacBundle(bundle, async (name, args, input) => {
      const value = await tool(name, args, input)
      return args[0] === '--display' ? { ...value, ...change } : value
    }), /临时签名/)
  }
  await assert.rejects(verifyMacBundle(bundle, (name, args, input) =>
    args[0] === '--display' && args.at(-1) === application ? { stderr: 'Signature=adhoc\nIdentifier=com.termous.app', stdout: '' } : tool(name, args, input)), /临时签名/)
  await assert.rejects(verifyMacBundle(bundle, async (name, args, input) => {
    const value = await tool(name, args, input)
    return args[0] === '--display' && args.at(-1).endsWith('.dylib')
      ? { ...value, stdout: '{"com.apple.security.cs.allow-jit":true}' } : value
  }), /临时签名/)
  await assert.rejects(verifyMacBundle(bundle, async (name, args, input) => {
    const value = await tool(name, args, input)
    return args[0] === '--display' && args.at(-1).endsWith('Helper.app')
      ? { ...value, stderr: 'Signature=adhoc\nIdentifier=com.termous.app.development.helper' } : value
  }), /临时签名/)
  await assert.rejects(verifyMacBundle(bundle, (name, args) => {
    if (name === 'lipo') throw new Error('缺少 arm64')
    return tool(name, args)
  }), /缺少 arm64/)
})

test('macOS 签名前拒绝重复、缺失或硬链接的辅助程序，技能同名目录合法', async t => {
  const { application, contents } = await fixture(t)
  const helper = path.join(contents, 'termous-core')
  const duplicate = path.join(contents, 'Resources', 'termous-core')
  await writeFile(duplicate, 'duplicate')
  await assert.rejects(inspectMacBundle(application, 'production'), /重复/)
  await rm(duplicate)
  await link(helper, path.join(contents, 'alias'))
  await assert.rejects(inspectMacBundle(application, 'production'), /独立/)
  await rm(helper)
  await assert.rejects(inspectMacBundle(application, 'production'), { code: 'ENOENT' })
})

test('macOS 本地化文件存在硬链接时保留原始错误并在写入和签名前停止', async t => {
  const { application, contents, calls, tool } = await fixture(t)
  const directory = path.join(contents, 'Resources', 'en.lproj')
  await mkdir(directory)
  const file = path.join(directory, 'InfoPlist.strings')
  await writeFile(file, 'original')
  await link(file, path.join(directory, 'alias'))
  const bundle = await inspectMacBundle(application, 'production')
  await assert.rejects(signMacBundle(bundle, tool), error => {
    assert.match(error.message, /本地化文件必须是独立的普通文件/)
    assert.equal(error.cause?.code, 'EEXIST')
    return true
  })
  assert.equal(await readFile(file, 'utf8'), 'original')
  assert.ok(!calls.some(args => args[0] === 'codesign' || args.includes(file)))
})

test('构建钩子仅在 macOS 生效，禁止后续二进制改写', async () => {
  for (const config of [production, macSigning('development')]) {
    assert.equal(config.mac.identity, null)
    assert.equal(config.mac.extendInfo[usageKey], usage.en)
    await config.afterPack({ electronPlatformName: 'linux' })
    await config.afterPack({ electronPlatformName: 'win32' })
    await assert.rejects(config.afterPack({ electronPlatformName: 'darwin',
      packager: { platformSpecificBuildOptions: config.mac, config: { electronFuses: {} } } }), /再次自动签名/)
  }
})

test('真实 builder 合并发布配置后保留临时签名钩子和录屏用途说明', async () => {
  const require = createRequire(import.meta.url)
  const builderRequire = createRequire(require.resolve('electron-builder'))
  const { getConfig } = builderRequire('app-builder-lib/out/util/config/config.js')
  const config = await getConfig(process.cwd(), null, {
    extends: path.resolve('scripts/desktop-development/production-builder.mjs'),
  })
  assert.equal(config.appId, identities.production.appId)
  assert.equal(config.mac.identity, null)
  assert.equal(config.mac.extendInfo[usageKey], usage.en)
  assert.equal(config.mac.notarize, false)
  assert.equal(config.dmg.sign, false)
  assert.equal(typeof config.afterPack, 'function')
  assert.ok(config.electronFuses == null)
})
