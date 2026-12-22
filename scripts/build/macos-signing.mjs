import { lstat, mkdir, readdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import identities from '../../common/desktop-identity/identities.json' with { type: 'json' }
import { checkMacIdentity, inspectMacBundle, macTool, usage, usageKey, verifyMacBundle } from './macos-bundle.mjs'

const entitlements = fileURLToPath(new URL('./macos-electron.plist', import.meta.url))
const adHoc = ['--force', '--sign', '-', '--timestamp=none']

export function helperSignArguments(identity, file) {
  return [...adHoc, '--identifier', `${identity.appId}.${path.basename(file)}`, file]
}

async function writeUsage(contents, tool) {
  for (const [language, message] of Object.entries(usage)) {
    const directory = path.join(contents, 'Resources', language + '.lproj')
    await mkdir(directory, { recursive: true })
    if (!(await lstat(directory)).isDirectory()) throw new Error('macOS 本地化目录不能为链接')
    const file = path.join(directory, 'InfoPlist.strings')
    try {
      await writeFile(file, `"${usageKey}" = ${JSON.stringify(message)};\n`, { flag: 'wx' })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      const stat = await lstat(file)
      if (!stat.isFile() || stat.nlink !== 1) {
        throw new Error('macOS 本地化文件必须是独立的普通文件', { cause: error })
      }
      const { stdout } = await tool('plutil', ['-convert', 'json', '-o', '-', file])
      const action = Object.hasOwn(JSON.parse(stdout), usageKey) ? '-replace' : '-insert'
      await tool('plutil', [action, usageKey, '-string', message, file])
    }
  }
}

// 通用分发清单将说明和许可证放在程序旁。macOS 会把 Contents 顶层文件当作嵌套代码。
async function placeMacDocuments(contents) {
  const resources = path.join(contents, 'Resources')
  const moves = []
  for (const entry of await readdir(contents, { withFileTypes: true })) {
    if (!['README.md', 'THIRD_PARTY_NOTICES.txt', 'licenses'].includes(entry.name)) continue
    if (entry.name === 'licenses' ? !entry.isDirectory() : !entry.isFile()) {
      throw new Error(`macOS 分发文档类型异常：${entry.name}`)
    }
    const target = path.join(resources, entry.name)
    try {
      await lstat(target)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      moves.push({ source: path.join(contents, entry.name), target })
      continue
    }
    throw new Error(`macOS 分发文档目标已存在：${entry.name}`)
  }
  // 先检查全部目标，避免发现重名时已有部分文档被移走。
  for (const { source, target } of moves) await rename(source, target)
}

export async function signMacBundle(bundle, tool = macTool) {
  await checkMacIdentity(bundle, tool)
  if (bundle.identity === identities.production) await placeMacDocuments(bundle.contents)
  await writeUsage(bundle.contents, tool)
  // 只对本次应用副本签名，不查询本机身份，不签原始 SDK、Python 或模型目录。
  for (const file of bundle.programs) await tool('codesign', helperSignArguments(bundle.identity, file))
  for (const file of [...bundle.children, bundle.application]) {
    const args = [...adHoc]
    if (file.endsWith('.app')) args.push('--options', 'runtime', '--entitlements', entitlements)
    await tool('codesign', [...args, file])
  }
  await verifyMacBundle(bundle, tool)
}

// 当前构建器在复制资源后调用 afterPack。禁用自动选证书及后续二进制改写，打包后再独立复验。
export function macSigning(channel) {
  return {
    mac: { identity: null, notarize: false, extendInfo: { [usageKey]: usage.en } },
    async afterPack({ electronPlatformName, appOutDir, packager }) {
      if (electronPlatformName !== 'darwin') return
      if (packager.platformSpecificBuildOptions.identity !== null || packager.config.electronFuses != null) {
        throw new Error('macOS 手动签名后不能再次自动签名或修改 Electron 二进制')
      }
      const application = path.join(appOutDir, identities[channel].name + '.app')
      await signMacBundle(await inspectMacBundle(application, channel))
    },
  }
}
