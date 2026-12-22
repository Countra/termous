import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmod,
  mkdir,
  lstat,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { stringify as stringifyYaml } from 'yaml'
import { createCanonicalTempDirectory } from '../test-support/temp-directory.ts'
import { hashRegularFile } from './release-manifest-contract.mjs'
import {
  packagedThirdPartyFiles,
  parseLocalPackageArguments,
  runLocalPackage,
  sanitizePublishEnvironment,
  validatePackageArtifacts,
} from './build-local-package.mjs'

test('electron-builder 固定更新源、平台资产名称与 macOS 双格式', async () => {
  const configPath = path.resolve('electron-builder.json5')
  const configText = await readFile(configPath, 'utf8')
  const config = JSON.parse(
    configText.replace(/^\s*\/\/[^\r\n]*(?:\r?\n)?/, ''),
  )

  assert.equal(config.electronUpdaterCompatibility, '>=2.16')
  assert.deepEqual(config.publish, [{
    provider: 'github',
    owner: 'Countra',
    repo: 'termous',
    channel: 'latest',
    publishAutoUpdate: true,
  }])
  assert.deepEqual(config.mac.target, ['dmg', 'zip'])
  assert.equal(config.mac.minimumSystemVersion, '13.0')
  assert.equal(config.mac.identity, null)
  assert.equal(config.mac.notarize, false)
  assert.equal(config.dmg.sign, false)
  assert.equal(config.asar, true)
  assert.deepEqual(config.extraResources.find(({ to }) => to === 'icon.png'), {
    from: 'public/termous-icon.png', to: 'icon.png',
  })
  assert.deepEqual(config.extraFiles.find(({ from }) => from === 'build/core').filter,
    ['termous-core.exe', 'termous-core', 'termous-desktop', 'termous-rdp.exe', 'termous-rdp'])
  assert.equal(config.nsis.perMachine, true)
  assert.deepEqual(config.extraFiles.find(({ to }) => to === 'licenses/rdp'), {
    from: '../termous-rdp/licenses', to: 'licenses/rdp', filter: ['*-LICENSE.txt'],
  })
  const expectedSources = new Map([
    ['THIRD_PARTY_NOTICES.txt', 'THIRD_PARTY_NOTICES.txt'],
    ['licenses/go-winio-LICENSE.txt', 'third_party_licenses/go-winio-LICENSE.txt'],
    ['licenses/pi-LICENSE.txt', 'third_party_licenses/pi-LICENSE.txt'],
    ['licenses/cgofuse-LICENSE.txt', 'third_party_licenses/cgofuse-LICENSE.txt'],
    ['licenses/WinFsp-LICENSE.txt', 'third_party_licenses/WinFsp-LICENSE.txt'],
    ['licenses/OpenAI-SDK-LICENSE.txt', 'third_party_licenses/OpenAI-SDK-LICENSE.txt'],
    ['licenses/OpenAI-qs-LICENSE.txt', 'third_party_licenses/OpenAI-qs-LICENSE.txt'],
    ['licenses/diff-LICENSE.txt', 'third_party_licenses/diff-LICENSE.txt'],
    ['licenses/partial-json-LICENSE.txt', 'third_party_licenses/partial-json-LICENSE.txt'],
    ['licenses/MCP-Client-LICENSE.txt', 'node_modules/@modelcontextprotocol/client/LICENSE'],
    ['licenses/eventsource-parser-LICENSE.txt', 'third_party_licenses/eventsource-parser-LICENSE.txt'],
    ['licenses/pkce-challenge-LICENSE.txt', 'third_party_licenses/pkce-challenge-LICENSE.txt'],
    ['licenses/Zod-LICENSE.txt', 'third_party_licenses/Zod-LICENSE.txt'],
    ['licenses/TypeBox-LICENSE.txt', 'node_modules/typebox/license'],
    ['licenses/react-markdown-LICENSE.txt', 'node_modules/react-markdown/license'],
    ['licenses/remark-gfm-LICENSE.txt', 'node_modules/remark-gfm/license'],
    ['licenses/driver.js-LICENSE.txt', 'node_modules/driver.js/license'],
    ['licenses/noVNC-LICENSE.txt', 'node_modules/@novnc/novnc/LICENSE.txt'],
    ['licenses/noVNC-AUTHORS.txt', 'node_modules/@novnc/novnc/AUTHORS'],
    ['licenses/noVNC-pako-LICENSE.txt', 'node_modules/@novnc/novnc/vendor/pako/LICENSE'],
  ])
  const actualSources = new Map(
    config.extraFiles.map(({ from, to }) => [to, from]),
  )
  assert.equal(config.nsis.perMachine, true)
  assert.equal(config.nsis.packElevateHelper, true)
  const noticeText = await readFile('THIRD_PARTY_NOTICES.txt', 'utf8')
  for (const [destination, source] of expectedSources) {
    assert.equal(actualSources.get(destination), source, destination)
    const sourceInfo = await lstat(source)
    assert.equal(sourceInfo.isFile(), true, source)
    assert.equal(sourceInfo.isSymbolicLink(), false, source)
    assert.equal(sourceInfo.size > 0, true, source)
    if (destination !== 'THIRD_PARTY_NOTICES.txt') {
      assert.equal(noticeText.includes(destination), true, destination)
    }
  }
  assert.deepEqual(
    config.extraFiles.find(({ to }) => to === 'licenses/noVNC'),
    {
      from: 'node_modules/@novnc/novnc/docs',
      to: 'licenses/noVNC',
      filter: ['LICENSE*'],
    },
  )
  assert.equal(
    config.mac.artifactName,
    '${productName}-${version}-macos-${arch}.${ext}',
  )
  assert.equal(
    config.linux.artifactName,
    '${productName}-${version}-linux-x64.${ext}',
  )
})

test('本地打包入口禁止自动发布及自动发现签名凭据', () => {
  const environment = sanitizePublishEnvironment({
    GH_TOKEN: 'secret',
    GITHUB_TOKEN: 'secret',
    AWS_ACCESS_KEY_ID: 'secret',
    CSC_LINK: 'signing-certificate',
    CSC_NAME: 'certificate-name',
    APPLE_API_KEY: 'notary-key',
    APPLE_ID: 'developer@example.com',
    PATH: 'path',
  })
  assert.equal(environment.GH_TOKEN, undefined)
  assert.equal(environment.GITHUB_TOKEN, undefined)
  assert.equal(environment.AWS_ACCESS_KEY_ID, undefined)
  assert.equal(environment.CSC_LINK, undefined)
  assert.equal(environment.CSC_NAME, undefined)
  assert.equal(environment.APPLE_API_KEY, undefined)
  assert.equal(environment.APPLE_ID, undefined)
  assert.equal(environment.CSC_IDENTITY_AUTO_DISCOVERY, 'false')
  assert.equal(environment.PATH, 'path')


})

test('独立校验入口接受显式服务载荷，并检查应用与服务配套', async () => {
  const root = await createCanonicalTempDirectory('termous-package-service-cli-')
  try {
    const webDirectory = path.join(root, 'web')
    const outputDirectory = path.join(webDirectory, 'release', '1.2.3')
    await mkdir(webDirectory)
    await writeFile(path.join(webDirectory, 'package.json'), JSON.stringify({ version: '1.2.3' }))
    await writeCompleteFixture({ outputDirectory, platform: 'win32', arch: 'x64', version: '1.2.3' })
    const payload = path.join(root, '独立 服务载荷')
    await rename(path.join(outputDirectory, 'service-payload'), payload)
    const options = parseLocalPackageArguments([
      '--verify-only', '--platform', 'windows', '--arch', 'x64',
      '--web-dir', webDirectory, '--output', outputDirectory, '--service-payload', payload,
    ])
    assert.equal((await runLocalPackage(options)).corePaths.length, 1)
    await rm(path.join(payload, 'termous-desktop.exe'))
    await assert.rejects(runLocalPackage(options), /安装器服务载荷不存在/)
    assert.throws(() => parseLocalPackageArguments(['--service-payload']), /缺少参数值/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('独立校验入口拒绝将只有布局的 macOS 模拟产物视为已验签', async t => {
  const webDirectory = await createCanonicalTempDirectory('termous-mac-verify-')
  t.after(() => rm(webDirectory, { recursive: true, force: true }))
  await writeFile(path.join(webDirectory, 'package.json'), JSON.stringify({ version: '1.2.3' }))
  const outputDirectory = path.join(webDirectory, 'release', '1.2.3')
  await writeCompleteFixture({ outputDirectory, platform: 'darwin', arch: 'arm64', version: '1.2.3' })
  await assert.rejects(runLocalPackage({ webDirectory, verifyOnly: true, platform: 'macos', arch: 'arm64' }),
    process.platform === 'darwin' ? /ENOENT.*Termous\.app/ : /签名必须在 macOS 上校验/)
})

test('三平台产物门禁接受完整 manifest、载荷与 blockmap', async () => {
  const root = await createCanonicalTempDirectory('termous-package-contract-')
  try {
    for (const target of [
      { platform: 'win32', arch: 'x64' },
      { platform: 'linux', arch: 'x64' },
      { platform: 'darwin', arch: 'arm64' },
    ]) {
      const outputDirectory = path.join(
        root,
        `${target.platform}-${target.arch}`,
      )
      await writeCompleteFixture({
        outputDirectory,
        version: '1.2.3',
        ...target,
      })
      const result = await validatePackageArtifacts({
        outputDirectory,
        version: '1.2.3',
        ...target,
      })
      assert.equal(result.appUpdatePaths.length, 1)
      assert.equal(result.corePaths.length, 1)
      if (target.platform === 'win32') {
        const wer = path.join(outputDirectory, 'win-unpacked', 'Termous_wer.dll')
        await rm(wer)
        await assert.rejects(validatePackageArtifacts({ outputDirectory, version: '1.2.3', ...target }), /包内 Windows 崩溃诊断组件/)
        await writeFile(wer, 'fixture-wer')
        for (const name of ['termous-desktopd.exe', 'termous-desktop.exe', 'desktop-bundle.json']) {
          const misplaced = path.join(path.dirname(result.corePaths[0]), name)
          await writeFile(misplaced, 'misplaced service payload')
          await assert.rejects(validatePackageArtifacts({ outputDirectory, version: '1.2.3', ...target }), /服务文件不得混入应用目录/)
          await rm(misplaced)
        }
      }
      assert.equal(result.skillsManifestPaths.length, 1)
      assert.equal(
        result.thirdPartyNoticePaths.length,
        packagedThirdPartyFiles.length,
      )
      assert.equal(result.files.length >= 2, true)
      const workerPath = path.join(path.dirname(result.corePaths[0]),
        target.platform === 'win32' ? 'termous-rdp.exe' : 'termous-rdp')
      if (target.platform !== 'win32' && process.platform !== 'win32') {
        await chmod(workerPath, 0o600)
        await assert.rejects(validatePackageArtifacts({
          outputDirectory, version: '1.2.3', ...target,
        }), /包内 RDP worker不可执行/u)
        await chmod(workerPath, 0o755)
      }
      const decoy = path.join(outputDirectory, 'decoy')
      await mkdir(decoy)
      const desktopPath = path.join(target.platform === 'win32' ? path.join(outputDirectory, 'service-payload') : path.dirname(result.corePaths[0]),
        target.platform === 'win32' ? 'termous-desktop.exe' : 'termous-desktop')
      const movedDesktop = path.join(decoy, path.basename(desktopPath))
      await rename(desktopPath, movedDesktop)
      await assert.rejects(validatePackageArtifacts({
        outputDirectory, version: '1.2.3', ...target,
      }), /包内桌面进程不存在|安装器服务载荷不存在/u)
      await rename(movedDesktop, desktopPath)
      await rename(workerPath, path.join(decoy, path.basename(workerPath)))
      await assert.rejects(validatePackageArtifacts({
        outputDirectory, version: '1.2.3', ...target,
      }), /包内 RDP worker不存在/u)
      await rename(result.corePaths[0], path.join(decoy, path.basename(result.corePaths[0])))
      await assert.rejects(validatePackageArtifacts({
        outputDirectory, version: '1.2.3', ...target,
      }), /包内 Core .*不存在/u)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('Windows 产物缺少提权助手时拒绝通过门禁', async () => {
  const root = await createCanonicalTempDirectory('termous-package-elevation-')
  const target = { outputDirectory: root, platform: 'win32', arch: 'x64', version: '1.2.3' }
  try {
    await writeCompleteFixture(target)
    await rm(path.join(root, 'win-unpacked', 'resources', 'elevate.exe'))
    await assert.rejects(validatePackageArtifacts(target), /包内更新提权助手 elevate.exe不存在/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('产物门禁拒绝由输出树旁路 Skills Bundle 掩盖应用漏打包', async () => {
  const root = await createCanonicalTempDirectory('termous-package-decoy-')
  try {
    await writeCompleteFixture({
      outputDirectory: root,
      platform: 'win32',
      arch: 'x64',
      version: '1.2.3',
    })
    const packagedSkills = path.join(
      root,
      'win-unpacked',
      'resources',
      'agent',
      'skills',
    )
    const decoySkills = path.join(
      root,
      'decoy',
      'resources',
      'agent',
      'skills',
    )
    await mkdir(path.dirname(decoySkills), { recursive: true })
    await rename(packagedSkills, decoySkills)

    await assert.rejects(
      validatePackageArtifacts({
        outputDirectory: root,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
      }),
      /包内 Agent Skills manifest不存在/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('产物门禁拒绝缺失 Agent 第三方许可证', async () => {
  const root = await createCanonicalTempDirectory('termous-package-license-')
  try {
    await writeCompleteFixture({
      outputDirectory: root,
      platform: 'win32',
      arch: 'x64',
      version: '1.2.3',
    })
    await rm(path.join(root, 'win-unpacked', 'licenses', 'pi-LICENSE.txt'))
    await assert.rejects(
      validatePackageArtifacts({
        outputDirectory: root,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
      }),
      /第三方声明 licenses[/\\]pi-LICENSE\.txt不存在/u,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('产物门禁拒绝缺失产品向导第三方许可证', async () => {
  const root = await createCanonicalTempDirectory('termous-package-tour-license-')
  try {
    await writeCompleteFixture({
      outputDirectory: root,
      platform: 'win32',
      arch: 'x64',
      version: '1.2.3',
    })
    await rm(path.join(
      root,
      'win-unpacked',
      'licenses',
      'driver.js-LICENSE.txt',
    ))
    await assert.rejects(
      validatePackageArtifacts({
        outputDirectory: root,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
      }),
      /第三方声明 licenses[/\\]driver\.js-LICENSE\.txt不存在/u,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('产物门禁拒绝符号链接形式的第三方许可证', async (context) => {
  const root = await createCanonicalTempDirectory('termous-package-license-link-')
  try {
    await writeCompleteFixture({
      outputDirectory: root,
      platform: 'win32',
      arch: 'x64',
      version: '1.2.3',
    })
    const sourcePath = path.join(root, 'license-source.txt')
    const licensePath = path.join(
      root,
      'win-unpacked',
      'licenses',
      'pi-LICENSE.txt',
    )
    await rm(licensePath)
    await writeFile(sourcePath, 'fixture-license')
    try {
      await symlink(sourcePath, licensePath, 'file')
    } catch (error) {
      if (error?.code === 'EPERM' || error?.code === 'EACCES') {
        context.skip('当前系统不允许创建测试用文件符号链接')
        return
      }
      throw error
    }
    await assert.rejects(
      validatePackageArtifacts({
        outputDirectory: root,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
      }),
      /第三方声明 licenses[/\\]pi-LICENSE\.txt不是有效文件/u,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('各平台发布包缺少归档外原生图标时拒绝发布', async (context) => {
  for (const [platform, arch, resources] of [
    ['win32', 'x64', 'win-unpacked/resources'],
    ['linux', 'x64', 'linux-unpacked/resources'],
    ['darwin', 'arm64', 'mac-arm64/Termous.app/Contents/Resources'],
  ]) await context.test(`${platform}/${arch}`, async () => {
    const root = await createCanonicalTempDirectory('termous-package-native-resource-')
    try {
      const options = { outputDirectory: root, platform, arch, version: '1.2.3' }
      await writeCompleteFixture(options)
      await validatePackageArtifacts(options)
      await rm(path.join(root, resources, 'icon.png'))
      await assert.rejects(validatePackageArtifacts(options), /包内原生图标 icon\.png不存在/u)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})

test('产物门禁拒绝缺失 blockmap 和错误 app-update provider', async () => {
  const root = await createCanonicalTempDirectory('termous-package-invalid-')
  try {
    await writeCompleteFixture({
      outputDirectory: root,
      platform: 'win32',
      arch: 'x64',
      version: '1.2.3',
    })
    await rm(
      path.join(root, 'Termous-1.2.3-windows-x64-setup.exe.blockmap'),
    )
    await assert.rejects(
      validatePackageArtifacts({
        outputDirectory: root,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
      }),
      /blockmap.*不存在/,
    )

    await writeFile(
      path.join(root, 'Termous-1.2.3-windows-x64-setup.exe.blockmap'),
      'blockmap',
    )
    const payloadPath = path.join(
      root,
      'Termous-1.2.3-windows-x64-setup.exe',
    )
    const originalPayload = await readFile(payloadPath)
    await writeFile(payloadPath, Buffer.alloc(originalPayload.length, 0x78))
    await assert.rejects(
      validatePackageArtifacts({
        outputDirectory: root,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
      }),
      /SHA512 或 size 错误/,
    )
    await writeFile(payloadPath, originalPayload)
    await writeFile(
      path.join(root, 'win-unpacked', 'resources', 'app-update.yml'),
      stringifyYaml({
        provider: 'generic',
        url: 'https://invalid.example.test',
      }),
    )
    await assert.rejects(
      validatePackageArtifacts({
        outputDirectory: root,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
      }),
      /更新源不正确/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('旧打包入口明确拒绝绕过统一准备流程', async () => {
  await assert.rejects(runLocalPackage({}), /termous-buildtools/)
})

test('已有产物验证拒绝通过输出目录祖先联接访问工作区外文件', async (context) => {
  const root = await createCanonicalTempDirectory(
    'termous-package-output-root-',
  )
  const externalRoot = await createCanonicalTempDirectory(
    'termous-package-output-external-',
  )
  const webDirectory = path.join(root, 'web')
  const buildDirectory = path.join(root, 'build')
  const redirectDirectory = path.join(buildDirectory, 'redirect')
  const outputDirectory = path.join(redirectDirectory, 'output')
  const sentinelPath = path.join(externalRoot, 'output', 'sentinel.txt')
  try {
    await mkdir(webDirectory)
    await mkdir(buildDirectory)
    await mkdir(path.dirname(sentinelPath), { recursive: true })
    await writeFile(
      path.join(webDirectory, 'package.json'),
      JSON.stringify({ version: '1.2.3' }),
    )
    await writeFile(sentinelPath, 'keep')
    try {
      await symlink(
        externalRoot,
        redirectDirectory,
        process.platform === 'win32' ? 'junction' : 'dir',
      )
    } catch (error) {
      if (error?.code === 'EPERM' || error?.code === 'EACCES') {
        context.skip('当前系统不允许创建测试用目录联接')
        return
      }
      throw error
    }

    await assert.rejects(
      runLocalPackage({
        webDirectory,
        outputDirectory,
        platform: 'win32',
        arch: 'x64',
        version: '1.2.3',
        verifyOnly: true,
      }),
      (error) => {
        assert.match(error.message, /打包输出目录祖先/)
        assert.equal(error.message.includes(redirectDirectory), true)
        return true
      },
    )
    assert.equal(await readFile(sentinelPath, 'utf8'), 'keep')
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(externalRoot, { recursive: true, force: true })
  }
})

async function writeCompleteFixture({
  outputDirectory,
  platform,
  arch,
  version,
}) {
  const prefix = `Termous-${version}`
  let manifestName
  let payloads
  let files
  if (platform === 'win32') {
    const payload = `${prefix}-windows-${arch}-setup.exe`
    manifestName = 'latest.yml'
    payloads = [payload]
    files = [payload, `${payload}.blockmap`]
  } else if (platform === 'linux') {
    const payload = `${prefix}-linux-${arch}.AppImage`
    manifestName = 'latest-linux.yml'
    payloads = [payload]
    files = [payload]
  } else {
    const zip = `${prefix}-macos-${arch}.zip`
    const dmg = `${prefix}-macos-${arch}.dmg`
    manifestName = 'latest-mac.yml'
    payloads = [zip, dmg]
    files = [zip, dmg, `${zip}.blockmap`]
  }

  const resourcesDirectory = platform === 'win32'
    ? path.join(outputDirectory, 'win-unpacked', 'resources')
    : platform === 'linux'
      ? path.join(outputDirectory, 'linux-unpacked', 'resources')
      : path.join(
        outputDirectory,
        arch === 'arm64' ? 'mac-arm64' : 'mac',
        'Termous.app',
        'Contents',
        'Resources',
      )
  await mkdir(resourcesDirectory, {
    recursive: true,
  })
  await writeFile(path.join(resourcesDirectory, 'icon.png'), await readFile(new URL('../../public/termous-icon.png', import.meta.url)))
  if (platform === 'win32') await writeFile(path.join(resourcesDirectory, 'elevate.exe'), 'fixture-elevation-helper')
  for (const fileName of files) {
    await writeFile(path.join(outputDirectory, fileName), `fixture:${fileName}`)
  }
  const payloadDigests = new Map()
  for (const payload of payloads) {
    payloadDigests.set(
      payload,
      await hashRegularFile(path.join(outputDirectory, payload)),
    )
  }
  await writeFile(
    path.join(outputDirectory, manifestName),
    stringifyYaml({
      version,
      files: payloads.map((url) => ({
        url,
        sha512: payloadDigests.get(url).sha512,
        size: payloadDigests.get(url).size,
        ...(platform === 'linux' ? { blockMapSize: 1 } : {}),
        ...(platform === 'win32' ? { isAdminRightsRequired: true } : {}),
      })),
      path: payloads[0],
      sha512: payloadDigests.get(payloads[0]).sha512,
    }),
  )
  await writeFile(
    path.join(resourcesDirectory, 'app-update.yml'),
    stringifyYaml({
      provider: 'github',
      owner: 'Countra',
      repo: 'termous',
      channel: 'latest',
      publishAutoUpdate: true,
    }),
  )
  const applicationDirectory = path.dirname(resourcesDirectory)
  await writeFile(
    path.join(
      applicationDirectory,
      platform === 'win32' ? 'termous-core.exe' : 'termous-core',
    ),
    'fixture-core',
    { mode: 0o755 },
  )
  await writeFile(path.join(applicationDirectory, platform === 'win32' ? 'termous-rdp.exe' : 'termous-rdp'), 'fixture-rdp', { mode: 0o755 })
  if (platform === 'win32') {
    const payload = path.join(outputDirectory, 'service-payload')
    await mkdir(payload)
    await writeFile(path.join(applicationDirectory, 'Termous_wer.dll'), 'fixture-wer')
    await writeFile(path.join(applicationDirectory, 'termous-maintenance.exe'), 'fixture-maintenance')
    await writeFile(path.join(payload, 'termous-desktop.exe'), 'fixture-desktop')
    await writeFile(path.join(payload, 'termous-desktopd.exe'), 'fixture-desktopd')
    const sha256 = {}
    for (const name of ['termous-core.exe', 'termous-desktop.exe', 'termous-desktopd.exe']) {
      sha256[name] = (await hashRegularFile(path.join(name === 'termous-core.exe' ? applicationDirectory : payload, name))).sha256
    }
    await writeFile(path.join(payload, 'desktop-bundle.json'), JSON.stringify({ protocol_version: 3, auth_key_id: 'termous-desktop-v1', build_version: version, sha256 }))
  } else {
    await writeFile(path.join(applicationDirectory, 'termous-desktop'), 'fixture-desktop', { mode: 0o755 })
  }
  const noticeRoot = platform === 'darwin' ? resourcesDirectory : applicationDirectory
  const rdpLicenses = path.join(noticeRoot, 'licenses', 'rdp')
  await mkdir(rdpLicenses, { recursive: true })
  for (const library of ['FreeRDP', 'OpenSSL', 'OpenH264', 'Opus', 'zlib', 'libyuv', 'GCC-GPLv3', 'GCC-Runtime-Exception', 'MinGW-winpthreads']) {
    await writeFile(path.join(rdpLicenses, `${library}-LICENSE.txt`), 'fixture-license')
  }
  for (const relativePath of packagedThirdPartyFiles) {
    const targetPath = path.join(noticeRoot, ...relativePath.split('/'))
    await mkdir(path.dirname(targetPath), { recursive: true })
    await writeFile(targetPath, `fixture:${relativePath}`)
  }
  const skillsDirectory = path.join(resourcesDirectory, 'agent', 'skills')
  const skillPath = path.join(skillsDirectory, 'termous-test', 'SKILL.md')
  await mkdir(path.dirname(skillPath), { recursive: true })
  const skillContent = 'fixture-skill'
  await writeFile(skillPath, skillContent, 'utf8')
  const catalog = [{
    name: 'termous-test',
    description: 'Fixture skill',
    entry_uri: 'skill://termous-test/SKILL.md',
  }]
  const resources = [{
    uri: 'skill://termous-test/SKILL.md',
    path: 'termous-test/SKILL.md',
    sha256: createHash('sha256').update(skillContent).digest('hex'),
    size: Buffer.byteLength(skillContent),
    media_type: 'text/markdown; charset=utf-8',
  }]
  const fingerprint = createHash('sha256').update(JSON.stringify({
    format_version: 1,
    catalog,
    resources: resources.map(({ uri, sha256, size, media_type }) => ({ uri, sha256, size, media_type })),
  })).digest('hex')
  await writeFile(
    path.join(skillsDirectory, 'manifest.json'),
    JSON.stringify({
      format_version: 1,
      fingerprint,
      catalog,
      resources,
    }),
    'utf8',
  )
}
