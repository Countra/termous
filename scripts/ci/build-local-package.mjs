import {
  lstat,
  readdir,
  readFile,
  realpath,
  stat,
} from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parse as parseYaml } from 'yaml'

import {
  hashRegularFile,
  requireReleaseVersion,
  validateUpdateManifest,
} from './release-manifest-contract.mjs'
import { validateAgentSkillsBundleDirectory } from '../agent/validate-skills-bundle.mjs'
import { validateDesktopBundle } from './desktop-bundle.mjs'
import { inspectMacBundle, verifyMacBundle } from '../build/macos-bundle.mjs'
import identities from '../../common/desktop-identity/identities.json' with { type: 'json' }

const scriptPath = fileURLToPath(import.meta.url)
const scriptDirectory = path.dirname(scriptPath)
const defaultWebDirectory = path.resolve(scriptDirectory, '..', '..')
export const packagedThirdPartyFiles = Object.freeze([
  'THIRD_PARTY_NOTICES.txt',
  'licenses/go-winio-LICENSE.txt',
  'licenses/pi-LICENSE.txt',
  'licenses/cgofuse-LICENSE.txt',
  'licenses/WinFsp-LICENSE.txt',
  'licenses/OpenAI-SDK-LICENSE.txt',
  'licenses/OpenAI-qs-LICENSE.txt',
  'licenses/diff-LICENSE.txt',
  'licenses/partial-json-LICENSE.txt',
  'licenses/MCP-Client-LICENSE.txt',
  'licenses/eventsource-parser-LICENSE.txt',
  'licenses/pkce-challenge-LICENSE.txt',
  'licenses/Zod-LICENSE.txt',
  'licenses/TypeBox-LICENSE.txt',
  'licenses/react-markdown-LICENSE.txt',
  'licenses/remark-gfm-LICENSE.txt',
  'licenses/driver.js-LICENSE.txt',
  'licenses/noVNC-LICENSE.txt',
  'licenses/noVNC-AUTHORS.txt',
  'licenses/noVNC/LICENSE.BSD-2-Clause',
  'licenses/noVNC/LICENSE.BSD-3-Clause',
  'licenses/noVNC/LICENSE.MPL-2.0',
  'licenses/noVNC/LICENSE.OFL-1.1',
  'licenses/noVNC-pako-LICENSE.txt',
])

export const publishCredentialNames = Object.freeze([
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GITHUB_RELEASE_TOKEN',
  'GITLAB_TOKEN',
  'BITBUCKET_TOKEN',
  'KEYGEN_TOKEN',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_PROFILE',
  'DO_KEY',
  'DO_SECRET_KEY',
  'SNAPCRAFT_STORE_CREDENTIALS',
  'APPLE_API_ISSUER',
  'APPLE_API_KEY',
  'APPLE_API_KEY_BASE64',
  'APPLE_API_KEY_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
  'APPLE_ID',
  'APPLE_TEAM_ID',
  'CSC_KEY_PASSWORD',
  'CSC_LINK',
  'CSC_NAME',
  'MAC_CSC_KEY_PASSWORD',
  'MAC_CSC_LINK',
  'WIN_CSC_KEY_PASSWORD',
  'WIN_CSC_LINK',
])

export function parseLocalPackageArguments(argv) {
  const options = {
    verifyOnly: false,
    outputDirectory: null,
    platform: process.platform,
    arch: process.arch,
    version: null,
    webDirectory: defaultWebDirectory,
  }

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--verify-only') {
      options.verifyOnly = true
      continue
    }
    if (argument === '--output') {
      options.outputDirectory = requireArgumentValue(argv, ++index, argument)
      continue
    }
    if (argument === '--platform') {
      options.platform = requireArgumentValue(argv, ++index, argument)
      continue
    }
    if (argument === '--arch') {
      options.arch = requireArgumentValue(argv, ++index, argument)
      continue
    }
    if (argument === '--version') {
      options.version = requireArgumentValue(argv, ++index, argument)
      continue
    }
    if (argument === '--web-dir') {
      options.webDirectory = requireArgumentValue(argv, ++index, argument)
      continue
    }
    if (argument === '--service-payload') {
      options.servicePayloadDirectory = requireArgumentValue(argv, ++index, argument)
      continue
    }
    throw new Error(`未知参数: ${argument}`)
  }

  return options
}

export function sanitizePublishEnvironment(input) {
  const output = { ...input }
  for (const name of publishCredentialNames) {
    delete output[name]
  }
  output.CSC_IDENTITY_AUTO_DISCOVERY = 'false'
  return output
}

export async function validatePackageArtifacts({
  outputDirectory,
  platform,
  arch,
  version,
  servicePayloadDirectory,
}) {
  const normalizedPlatform = normalizePlatform(platform)
  const normalizedArch = normalizeArch(arch)
  const normalizedVersion = normalizeVersion(version)
  const root = path.resolve(outputDirectory)
  await assertDirectory(root, '安装包输出目录')

  const expected = expectedArtifacts(
    normalizedPlatform,
    normalizedArch,
    normalizedVersion,
  )
  for (const fileName of expected.files) {
    await assertFile(path.join(root, fileName), `发布资产 ${fileName}`)
  }

  const manifestPath = path.join(root, expected.manifest)
  const manifest = await readYamlObject(manifestPath, expected.manifest)
  validateUpdateManifest(manifest, {
    arch: normalizedPlatform === 'darwin' ? normalizedArch : undefined,
    platform: releasePlatformFor(normalizedPlatform),
    source: expected.manifest,
    version: normalizedVersion,
  })
  await validateManifest(manifest, {
    outputDirectory: root,
    version: normalizedVersion,
    payloadNames: expected.payloads,
    name: expected.manifest,
  })

  const appUpdatePaths = await findNamedFiles(root, 'app-update.yml', 6)
  if (appUpdatePaths.length === 0) {
    throw new Error(`未找到包内 app-update.yml: ${root}`)
  }
  for (const appUpdatePath of appUpdatePaths) {
    const appUpdate = await readYamlObject(appUpdatePath, 'app-update.yml')
    validateAppUpdateProvider(appUpdate, appUpdatePath)
  }
  const coreName = normalizedPlatform === 'win32'
    ? 'termous-core.exe'
    : 'termous-core'
  const packagedResources = packagedResourcesDirectory(
    root,
    normalizedPlatform,
    normalizedArch,
  )
  // 系统通知直接读取此文件，归档内同名资源不能替代原生可访问的图标。
  await assertFile(path.join(packagedResources, 'icon.png'), '包内原生图标 icon.png')
  // 与 Electron 的实际启动位置一致：macOS 为 Contents，其他平台为应用根目录。
  const packagedApplication = path.dirname(packagedResources)
  if (normalizedPlatform === 'win32') {
    // Electron 45 的 WER 组件由 builder 随应用重命名，缺失会破坏原生崩溃诊断。
    await assertFile(path.join(packagedApplication, `${identities.production.executableName}_wer.dll`), '包内 Windows 崩溃诊断组件')
  }
  const corePaths = [path.join(packagedApplication, coreName)]
  const workerName = normalizedPlatform === 'win32' ? 'termous-rdp.exe' : 'termous-rdp'
  const desktopName = normalizedPlatform === 'win32' ? 'termous-desktop.exe' : 'termous-desktop'
  for (const [binaryPath, label] of [
    [corePaths[0], `包内 Core ${coreName}`],
    [path.join(packagedApplication, workerName), '包内 RDP worker'],
    ...(normalizedPlatform === 'win32' ? [
      [path.join(packagedApplication, 'termous-maintenance.exe'), '包内运行时维护助手'],
    ] : [[path.join(packagedApplication, desktopName), '包内桌面进程']]),
  ]) {
    await assertFile(binaryPath, label)
    if (normalizedPlatform !== 'win32' && process.platform !== 'win32'
      && ((await lstat(binaryPath)).mode & 0o111) === 0) {
      throw new Error(`${label}不可执行: ${binaryPath}`)
    }
  }
  if (normalizedPlatform === 'win32') {
    await assertFile(path.join(packagedResources, 'elevate.exe'), '包内更新提权助手 elevate.exe')
    const payload = servicePayloadDirectory ?? path.join(root, 'service-payload')
    for (const name of ['termous-desktopd.exe', 'termous-desktop.exe', 'desktop-bundle.json']) {
      await assertFile(path.join(payload, name), '安装器服务载荷')
      try {
        await lstat(path.join(packagedApplication, name))
      } catch (error) {
        if (error?.code === 'ENOENT') continue
        throw error
      }
      throw new Error(`服务文件不得混入应用目录：${name}`)
    }
    await validateDesktopBundle(payload, normalizedVersion, packagedApplication)
  }
  const skillsDirectory = path.join(packagedResources, 'agent', 'skills')
  const skillsManifestPath = path.join(skillsDirectory, 'manifest.json')
  await assertFile(skillsManifestPath, '包内 Agent Skills manifest')
  await validateAgentSkillsBundleDirectory(skillsDirectory)
  const skillsManifestPaths = [skillsManifestPath]
  const thirdPartyNoticePaths = []
  const noticeRoot = normalizedPlatform === 'darwin' ? packagedResources : packagedApplication
  for (const relativePath of packagedThirdPartyFiles) {
    const noticePath = path.join(noticeRoot, ...relativePath.split('/'))
    await assertFile(noticePath, `包内第三方声明 ${relativePath}`)
    thirdPartyNoticePaths.push(noticePath)
  }
  for (const library of ['FreeRDP', 'OpenSSL', 'OpenH264', 'Opus', 'zlib', 'libyuv', 'GCC-GPLv3', 'GCC-Runtime-Exception', 'MinGW-winpthreads']) {
    await assertFile(path.join(noticeRoot, 'licenses', 'rdp', `${library}-LICENSE.txt`), `RDP 许可证: ${library}`)
  }

  return {
    appUpdatePaths,
    corePaths,
    skillsManifestPaths,
    thirdPartyNoticePaths,
    manifestPath,
    files: expected.files.map((fileName) => path.join(root, fileName)),
  }
}

// 两个实际验收入口都要检查最终应用签名，跨平台结构测试仅使用 validatePackageArtifacts。
export async function verifyPackageArtifacts(options) {
  const artifacts = await validatePackageArtifacts(options)
  if (normalizePlatform(options.platform) === 'darwin') {
    if (process.platform !== 'darwin') throw new Error('macOS 应用签名必须在 macOS 上校验')
    const application = path.dirname(path.dirname(artifacts.corePaths[0]))
    await verifyMacBundle(await inspectMacBundle(application, 'production'))
  }
  return artifacts
}

export async function runLocalPackage(options) {
  if (!options.verifyOnly) {
    throw new Error('此入口仅支持校验已有打包产物；完整构建请使用 termous-buildtools，或 pnpm run build。')
  }
  const webDirectory = path.resolve(options.webDirectory ?? defaultWebDirectory)
  const packageJson = await readPackageJson(webDirectory)
  const version = normalizeVersion(options.version ?? packageJson.version)
  const platform = normalizePlatform(options.platform ?? process.platform)
  const arch = normalizeArch(options.arch ?? process.arch)
  const outputDirectory = path.resolve(
    options.outputDirectory
      ?? path.join(webDirectory, 'release', version),
  )
  await assertSafeOutputDirectory(outputDirectory, webDirectory)

  return verifyPackageArtifacts({
    outputDirectory,
    platform,
    arch,
    version,
    servicePayloadDirectory: options.servicePayloadDirectory ?? path.join(webDirectory, 'build/core'),
  })
}

function requireArgumentValue(argv, index, name) {
  const value = argv[index]
  if (!value || value.startsWith('--')) {
    throw new Error(`${name} 缺少参数值`)
  }
  return value
}

function normalizePlatform(value) {
  const aliases = {
    darwin: 'darwin',
    macos: 'darwin',
    linux: 'linux',
    win32: 'win32',
    windows: 'win32',
  }
  const normalized = aliases[String(value ?? '').toLowerCase()]
  if (!normalized) {
    throw new Error(`不支持的打包平台: ${value}`)
  }
  return normalized
}

function normalizeArch(value) {
  const aliases = {
    amd64: 'x64',
    arm64: 'arm64',
    x64: 'x64',
    x86_64: 'x64',
  }
  const normalized = aliases[String(value ?? '').toLowerCase()]
  if (!normalized) {
    throw new Error(`不支持的打包架构: ${value}`)
  }
  return normalized
}

function releasePlatformFor(platform) {
  if (platform === 'win32') {
    return 'windows'
  }
  if (platform === 'darwin') {
    return 'macos'
  }
  return 'linux'
}

function normalizeVersion(value) {
  const version = String(value ?? '')
  return requireReleaseVersion(version, '应用版本')
}

async function assertSafeOutputDirectory(outputDirectory, webDirectory) {
  const workspaceDirectory = path.dirname(webDirectory)
  const roots = [
    path.join(webDirectory, 'release'),
    path.join(workspaceDirectory, 'build'),
  ]
  const outputRoot = roots.find(
    (root) => isStrictChildPath(outputDirectory, root),
  )
  if (!outputRoot) {
    throw new Error(
      `打包输出目录必须位于 web/release 或 workspace/build 内: ${outputDirectory}`,
    )
  }
  await requireCanonicalDirectory(workspaceDirectory, '工作区目录')
  await requireCanonicalDirectory(webDirectory, 'Web 项目目录')
  await requireCanonicalOutputAncestors(outputRoot, outputDirectory)
}

function isStrictChildPath(candidate, root) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate))
  return (
    relative.length > 0
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative)
  )
}

async function requireCanonicalOutputAncestors(root, outputDirectory) {
  const relative = path.relative(path.resolve(root), path.resolve(outputDirectory))
  const segments = relative.split(path.sep).filter(Boolean)
  let current = path.resolve(root)
  if (!await requireCanonicalDirectoryIfPresent(current, '打包输出根目录')) {
    return
  }
  for (const segment of segments) {
    current = path.join(current, segment)
    if (!await requireCanonicalDirectoryIfPresent(current, '打包输出目录祖先')) {
      return
    }
  }
}

async function requireCanonicalDirectoryIfPresent(directory, label) {
  let info
  try {
    info = await lstat(directory)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return false
    }
    throw new Error(`${label}无法检查: ${directory}`, { cause: error })
  }
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`${label}不能是符号链接、联接或普通文件: ${directory}`)
  }
  const actual = await realpath(directory)
  if (!samePath(actual, directory)) {
    throw new Error(`${label}不能是符号链接、联接或路径别名: ${directory}`)
  }
  return true
}

async function requireCanonicalDirectory(directory, label) {
  let info
  try {
    info = await lstat(directory)
  } catch (error) {
    throw new Error(`${label}无法检查: ${directory}`, { cause: error })
  }
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`${label}不是普通目录: ${directory}`)
  }
  const actual = await realpath(directory)
  if (!samePath(actual, directory)) {
    throw new Error(`${label}不能是符号链接、联接或路径别名: ${directory}`)
  }
}

function samePath(left, right) {
  const normalizedLeft = path.normalize(path.resolve(left))
  const normalizedRight = path.normalize(path.resolve(right))
  return process.platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight
}

function expectedArtifacts(platform, arch, version) {
  const prefix = `Termous-${version}`
  if (platform === 'win32') {
    const payload = `${prefix}-windows-${arch}-setup.exe`
    return {
      manifest: 'latest.yml',
      payloads: [payload],
      files: [payload, `${payload}.blockmap`, 'latest.yml'],
    }
  }
  if (platform === 'linux') {
    const payload = `${prefix}-linux-${arch}.AppImage`
    return {
      manifest: 'latest-linux.yml',
      payloads: [payload],
      files: [payload, 'latest-linux.yml'],
    }
  }
  const dmg = `${prefix}-macos-${arch}.dmg`
  const zip = `${prefix}-macos-${arch}.zip`
  return {
    manifest: 'latest-mac.yml',
    payloads: [zip, dmg],
    files: [dmg, zip, `${zip}.blockmap`, 'latest-mac.yml'],
  }
}

function packagedResourcesDirectory(root, platform, arch) {
  if (platform === 'win32') {
    return path.join(root, 'win-unpacked', 'resources')
  }
  if (platform === 'linux') {
    return path.join(root, 'linux-unpacked', 'resources')
  }
  return path.join(
    root,
    arch === 'arm64' ? 'mac-arm64' : 'mac',
    identities.production.name + '.app',
    'Contents',
    'Resources',
  )
}

async function readPackageJson(webDirectory) {
  const packagePath = path.join(webDirectory, 'package.json')
  let content
  try {
    content = await readFile(packagePath, 'utf8')
  } catch (error) {
    throw new Error(`无法读取 package.json: ${packagePath}`, { cause: error })
  }
  try {
    return JSON.parse(content)
  } catch (error) {
    throw new Error(`package.json 不是有效 JSON: ${packagePath}`, {
      cause: error,
    })
  }
}

async function assertDirectory(filePath, label) {
  let info
  try {
    info = await stat(filePath)
  } catch (error) {
    throw new Error(`${label}不存在: ${filePath}`, { cause: error })
  }
  if (!info.isDirectory()) {
    throw new Error(`${label}不是目录: ${filePath}`)
  }
}

async function assertFile(filePath, label) {
  let info
  try {
    info = await lstat(filePath)
  } catch (error) {
    throw new Error(`${label}不存在: ${filePath}`, { cause: error })
  }
  if (!info.isFile() || info.isSymbolicLink() || info.size <= 0) {
    throw new Error(`${label}不是有效文件: ${filePath}`)
  }
}

async function readYamlObject(filePath, label) {
  let value
  try {
    value = parseYaml(await readFile(filePath, 'utf8'))
  } catch (error) {
    throw new Error(`${label} 不是有效 YAML: ${filePath}`, { cause: error })
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} 根节点必须是对象: ${filePath}`)
  }
  return value
}

async function validateManifest(manifest, expectation) {
  if (manifest.version !== expectation.version) {
    throw new Error(
      `${expectation.name} 版本不匹配: ${manifest.version ?? '<empty>'}`,
    )
  }
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) {
    throw new Error(`${expectation.name} 缺少 files`)
  }

  const files = new Map()
  for (const entry of manifest.files) {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`${expectation.name} 包含无效文件条目`)
    }
    const url = String(entry.url ?? '')
    const sha512 = String(entry.sha512 ?? '')
    const size = Number(entry.size)
    if (
      !isSafeAssetName(url)
      || !sha512
      || !Number.isFinite(size)
      || size <= 0
    ) {
      throw new Error(`${expectation.name} 文件条目缺少 url/sha512/size`)
    }
    if (files.has(url)) {
      throw new Error(`${expectation.name} 包含重复文件: ${url}`)
    }
    files.set(url, entry)
  }

  for (const payloadName of expectation.payloadNames) {
    const entry = files.get(payloadName)
    if (!entry) {
      throw new Error(`${expectation.name} 未引用更新文件: ${payloadName}`)
    }
    const digest = await hashRegularFile(
      path.join(expectation.outputDirectory, payloadName),
      payloadName,
    )
    if (entry.size !== digest.size || entry.sha512 !== digest.sha512) {
      throw new Error(
        `${expectation.name} 中 ${payloadName} 的 SHA512 或 size 错误`,
      )
    }
  }
}

function isSafeAssetName(value) {
  return (
    value.length > 0
    && value.length <= 255
    && value === path.posix.basename(value)
    && value === path.win32.basename(value)
    && value !== '.'
    && value !== '..'
    && !/[?#%]/.test(value)
  )
}

function validateAppUpdateProvider(value, filePath) {
  if (
    value.provider !== 'github'
    || value.owner !== 'Countra'
    || value.repo !== 'termous'
    || value.channel !== 'latest'
    || value.publishAutoUpdate !== true
  ) {
    throw new Error(`app-update.yml 更新源不正确: ${filePath}`)
  }
}

async function findNamedFiles(root, name, maxDepth) {
  const matches = []
  const pending = [{ directory: root, depth: 0 }]
  while (pending.length > 0) {
    const current = pending.shift()
    const entries = await readdir(current.directory, { withFileTypes: true })
    for (const entry of entries) {
      const entryPath = path.join(current.directory, entry.name)
      if (entry.isFile() && entry.name === name) {
        matches.push(entryPath)
      } else if (
        entry.isDirectory()
        && !entry.isSymbolicLink()
        && current.depth < maxDepth
      ) {
        pending.push({
          directory: entryPath,
          depth: current.depth + 1,
        })
      }
    }
  }
  return matches
}

async function main() {
  const options = parseLocalPackageArguments(process.argv.slice(2))
  const result = await runLocalPackage(options)
  console.log('已验证应用更新打包产物:')
  for (const filePath of [...result.files, ...result.appUpdatePaths]) {
    console.log(`- ${filePath}`)
  }
}

const entryPath = process.argv[1]
  ? pathToFileURL(path.resolve(process.argv[1])).href
  : null
if (entryPath === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
