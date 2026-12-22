import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { captureBuildEnvironment } from './native-build.mjs'
import identities from '../../common/desktop-identity/identities.json' with { type: 'json' }
import { helperSignArguments } from '../build/macos-signing.mjs'

// 稳定的开发产物位置使 macOS 权限归属不随 go run 临时目录变化。
export async function buildDevelopmentCore({ workspace, env, run, platform = process.platform, arch = process.arch, includeDaemon = false }) {
  const directory = path.join(workspace, 'TEMP', 'core-development', `${platform}-${arch}`)
  await mkdir(directory, { recursive: true })
  const suffix = platform === 'win32' ? '.exe' : ''
  const tags = env.TERMOUS_DESKTOP_CAPTURE_NATIVE === '0' ? 'termous_dev' : 'termous_dev,desktopcapture_native'
  const buildEnv = await captureBuildEnvironment({ workspace, env, run, platform, arch })
  for (const name of ['termous-desktop', 'termous-core']) {
    const buildTags = name === 'termous-core' ? `${tags},sqlite_fts5` : tags
    const output = path.join(directory, name + suffix)
    await run('go', ['build', `-tags=${buildTags}`, '-o', output, `./cmd/${name}`], { env: buildEnv })
    if (platform === 'darwin') {
      await run('/usr/bin/codesign', helperSignArguments(identities.development, output))
      await run('/usr/bin/codesign', ['--verify', '--strict', output])
    }
  }
  if (includeDaemon && platform === 'win32') {
    await buildDevelopmentDaemon({ workspace, env, run, platform, arch })
    const sha256 = {}
    for (const name of ['termous-core.exe', 'termous-desktop.exe', 'termous-desktopd.exe']) {
      sha256[name] = createHash('sha256').update(await readFile(path.join(directory, name))).digest('hex')
    }
    await writeFile(path.join(directory, 'desktop-bundle.json'), JSON.stringify({ protocol_version: 3, auth_key_id: 'termous-desktop-v1', build_version: 'development', sha256 }, null, 2) + '\n')
  }
  return path.join(directory, `termous-core${suffix}`)
}

// 管理服务单独构建，不继承采集标签，也不覆盖正在调试的 Core。
export async function buildDevelopmentDaemon({ workspace, run, platform = process.platform, arch = process.arch }) {
  if (platform !== 'win32') throw new Error('desktopd 当前仅支持 Windows；其他平台使用 direct 模式。')
  const directory = path.join(workspace, 'TEMP', 'core-development', `${platform}-${arch}`)
  await mkdir(directory, { recursive: true })
  const output = path.join(directory, 'termous-desktopd.exe')
  await run('go', ['build', '-o', output, './cmd/termous-desktopd'])
  return output
}
