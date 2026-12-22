import { lstat, mkdir, writeFile } from 'node:fs/promises'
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

export async function signMacBundle(bundle, tool = macTool) {
  await checkMacIdentity(bundle, tool)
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
