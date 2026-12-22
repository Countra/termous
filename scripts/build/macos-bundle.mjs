import { execFile } from 'node:child_process'
import { access, constants, lstat, readdir, readlink, realpath } from 'node:fs/promises'
import path from 'node:path'
import identities from '../../common/desktop-identity/identities.json' with { type: 'json' }

export const helpers = ['termous-core', 'termous-desktop', 'termous-rdp']
export const usage = {
  en: 'Share the selected display or window during remote desktop sessions and desktop automation.',
  'zh-Hans': '用于远程桌面和桌面自动化，仅采集所选显示器或窗口的画面。',
}
export const usageKey = 'NSScreenCaptureUsageDescription'

export function macTool(name, args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(`/usr/bin/${name}`, args, { timeout: 120_000, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => error ? reject(error) : resolve({ stdout, stderr }))
    child.stdin?.on('error', reject).end(input)
  })
}

// 只扫描真实目录。Electron 框架的版本链接可以保留，但不能指向包外。
export async function inspectMacBundle(application, channel) {
  const identity = identities[channel]
  const contents = path.join(application, 'Contents')
  const root = await realpath(application)
  const children = []
  if ((await lstat(application)).isSymbolicLink() || path.basename(application) !== identity.name + '.app') {
    throw new Error('macOS 应用包身份或位置不正确')
  }
  const programs = channel === 'production' ? helpers.map(name => path.join(contents, name)) : []
  const executable = path.join(contents, 'MacOS', identity.executableName)
  for (const file of [...programs, executable, path.join(contents, 'Info.plist')]) {
    const stat = await lstat(file)
    if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error(`macOS 包内程序或配置不是独立的有效文件：${file}`)
    }
    if (file !== path.join(contents, 'Info.plist')) await access(file, constants.X_OK)
  }
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name)
      const relative = path.relative(contents, file).split(path.sep).join('/')
      if (!entry.isDirectory() && helpers.includes(entry.name.toLowerCase()) && !programs.includes(file)) {
        throw new Error(`macOS 包内出现重复或错位的辅助程序：${relative}`)
      }
      if (entry.isSymbolicLink()) {
        // 签名前许可证目录会迁入 Resources，目录内的相对链接可能因此改变指向。
        if (channel === 'production' && relative.startsWith('licenses/')) {
          throw new Error(`macOS 分发许可证目录不能包含链接：${relative}`)
        }
        const target = path.relative(root, await realpath(file))
        if (path.isAbsolute(await readlink(file)) || !target || target.startsWith('..') || path.isAbsolute(target)) {
          throw new Error(`macOS 包内链接目标异常：${relative}`)
        }
        continue
      }
      if (entry.isDirectory()) await visit(file)
      else if (!entry.isFile()) throw new Error(`macOS 包内存在特殊文件：${relative}`)
      // Python 与 agent-desktop 由构建工具独立验签及核对来源摘要，不参与 Electron 重签。
      if (relative.startsWith('Frameworks/') || relative.startsWith('Library/LoginItems/') ||
          relative.startsWith('Resources/app.asar.unpacked/')) {
        if (entry.isFile() && (await lstat(file)).nlink !== 1) throw new Error(`macOS 签名目标不能含硬链接：${relative}`)
        if (entry.isDirectory() && /\.(app|framework)$/.test(file)) children.push(file)
        else if (entry.isFile() && /(?:\.(?:dylib|node|so)|\/(?:chrome_crashpad_handler|ShipIt))$/.test(relative)) children.push(file)
      }
    }
  }
  for (const dir of [contents, path.join(contents, 'MacOS'), path.join(contents, 'Resources'), path.join(contents, 'Frameworks')]) {
    if (!(await lstat(dir)).isDirectory()) throw new Error(`macOS 包内目录无效：${dir}`)
  }
  await visit(contents)
  return { application, identity, contents, programs, executable, children }
}

export async function checkMacIdentity(bundle, tool = macTool) {
  const { identity, contents, programs, executable } = bundle
  const plist = path.join(contents, 'Info.plist')
  const { stdout } = await tool('plutil', ['-convert', 'json', '-o', '-', plist])
  const info = JSON.parse(stdout)
  if (info.CFBundleIdentifier !== identity.appId || info.CFBundleExecutable !== identity.executableName ||
      info[usageKey] !== usage.en) throw new Error('macOS 应用标识、启动程序或录屏用途说明不匹配')
  const architecture = identity === identities.development && process.arch === 'x64' ? 'x86_64' : 'arm64'
  for (const file of [...programs, executable]) await tool('lipo', [file, '-verify_arch', architecture])
}

export async function verifyMacBundle(bundle, tool = macTool) {
  await checkMacIdentity(bundle, tool)
  for (const [language, message] of Object.entries(usage)) {
    const file = path.join(bundle.contents, 'Resources', language + '.lproj', 'InfoPlist.strings')
    const { stdout } = await tool('plutil', ['-extract', usageKey, 'raw', '-o', '-', file])
    if (stdout.trim() !== message) throw new Error(`macOS 录屏用途说明缺失：${language}`)
  }
  const expected = ['com.apple.security.cs.allow-jit', 'com.apple.security.cs.disable-library-validation']
  // 深度验签只识别系统约定的嵌套代码位置。显式复核每个重签目标，包含解包后的原生扩展。
  for (const file of [...bundle.programs, ...bundle.children, bundle.application]) {
    const app = file.endsWith('.app')
    const helper = bundle.programs.includes(file)
    const appId = helper ? `${bundle.identity.appId}.${path.basename(file)}` : bundle.identity.appId
    // 外层深度校验不能把主程序的标识要求套到其他嵌套组件上。
    const options = file === bundle.application ? ['--deep'] : helper ? ['-R', `=identifier "${appId}"`] : []
    await tool('codesign', ['--verify', '--strict', ...options, file])
    const { stderr, stdout } = await tool('codesign', ['--display', '--verbose=2', '--entitlements', '-', '--xml', file])
    const id = /^Identifier=(.+)$/m.exec(stderr)?.[1]
    let validId = !!id
    if (helper || file === bundle.application) validId = id === appId
    else if (app) {
      // 开发包标识以正式包标识开头，不能只校验产品前缀。
      validId = id === appId + '.helper' || id?.startsWith(appId + '.helper.') || id === appId + '.loginhelper'
    }
    const rights = stdout.trim() ? JSON.parse((await tool('plutil', ['-convert', 'json', '-o', '-', '-'], stdout)).stdout) : {}
    const keys = Object.keys(rights)
    if (!validId || !/^Signature=adhoc$/m.test(stderr) ||
        (app ? keys.length !== expected.length || !expected.every(key => rights[key] === true) : keys.length !== 0)) {
      throw new Error(`macOS 临时签名或辅助程序权限不正确：${file}`)
    }
  }
}
