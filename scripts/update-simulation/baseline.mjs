import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { cp, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parse as parseYaml } from 'yaml'

export async function validateUpdateSimulationBaseline(directory) {
  const root = path.resolve(directory)
  const unpacked = path.join(root, 'win-unpacked')
  const resources = path.join(unpacked, 'resources')
  for (const folder of [root, unpacked, resources]) {
    const info = await lstat(folder)
    if (!info.isDirectory() || info.isSymbolicLink() || path.relative(await realpath(folder), folder)) throw new Error('模拟基线不能经过链接或路径别名')
  }
  const baselineExecutable = path.join(unpacked, 'TermousUpdateSimulation.exe')
  const appUpdatePath = path.join(resources, 'app-update.yml')
  const markerPath = path.join(resources, 'update-simulation-profile.marker')
  for (const file of [baselineExecutable, appUpdatePath, markerPath]) {
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || !info.size) throw new Error('基线模拟身份文件无效')
  }
  const config = parseYaml(await readFile(appUpdatePath, 'utf8'))
  if (config?.provider !== 'generic' || config.url !== 'http://127.0.0.1:18991'
    || config.useMultipleRangeRequest !== false || config.updaterCacheDirName !== 'termous-update-simulation-updater') {
    throw new Error('基线包没有使用固定的 loopback generic 更新源')
  }
  if ((await readFile(markerPath, 'utf8')).trim() !== 'termous-update-simulation-v1') throw new Error('基线包模拟身份标记无效')
  return { baselineExecutable, appUpdatePath }
}

async function inventory(root, relative = '') {
  const result = []
  for (const entry of (await readdir(path.join(root, relative), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    const name = relative ? `${relative}/${entry.name}` : entry.name
    if (entry.isSymbolicLink()) throw new Error('冻结基线不能包含链接')
    if (entry.isDirectory()) result.push(...await inventory(root, name))
    else if (entry.isFile()) {
      const file = path.join(root, name)
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(file)) hash.update(chunk)
      result.push({ path: name, size: (await lstat(file)).size, sha256: hash.digest('hex') })
    } else throw new Error('冻结基线包含不支持的文件类型')
  }
  return result
}

function independent(source, destination) {
  for (const [left, right] of [[source, destination], [destination, source]]) {
    const relative = path.relative(path.resolve(left), path.resolve(right))
    if (!relative || relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) throw new Error('冻结基线与目标目录不能重叠')
  }
}

function metadata(value) {
  const keys = ['electron', 'electron-builder', 'electron-updater', 'builder-util-runtime', 'vite-plugin-electron']
  if (!value || !/^[a-f0-9]{40}$/.test(value.source_commit ?? '')) throw new Error('冻结基线缺少源码提交')
  const versions = {}
  for (const key of keys) {
    const version = value.versions?.[key]
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version)) throw new Error('冻结基线运行时版本无效')
    versions[key] = version
  }
  return { source_commit: value.source_commit, versions }
}

export async function freezeUpdateSimulationBaseline({ source, destination, runtime }) {
  independent(source, destination)
  const record = metadata(runtime)
  await validateUpdateSimulationBaseline(source)
  const files = await inventory(source)
  // 目标必须是新目录；不覆盖既有基线，不接触正式安装目录。
  await mkdir(destination)
  const baseline = path.join(destination, 'baseline')
  await cp(source, baseline, { recursive: true, force: false, errorOnExist: true })
  await validateUpdateSimulationBaseline(baseline)
  if (JSON.stringify(await inventory(baseline)) !== JSON.stringify(files)) throw new Error('冻结基线复制校验失败')
  const descriptor = { schema_version: 1, ...record, files }
  await writeFile(path.join(destination, 'baseline-lock.json'), `${JSON.stringify(descriptor, null, 2)}\n`, { flag: 'wx' })
  return descriptor
}

export async function validateFrozenBaseline(directory, outputRoot) {
  if (outputRoot) independent(directory, outputRoot)
  const descriptor = JSON.parse(await readFile(path.join(directory, 'baseline-lock.json'), 'utf8'))
  if (descriptor.schema_version !== 1 || !Array.isArray(descriptor.files) || !descriptor.files.length) throw new Error('冻结基线记录无效')
  metadata(descriptor)
  const baseline = path.join(directory, 'baseline')
  await validateUpdateSimulationBaseline(baseline)
  if (JSON.stringify(await inventory(baseline)) !== JSON.stringify(descriptor.files)) throw new Error('冻结基线文件或哈希已变化')
  return { baseline, descriptor }
}

export async function importFrozenBaseline(directory, destination) {
  const { baseline, descriptor } = await validateFrozenBaseline(directory, destination)
  await cp(baseline, destination, { recursive: true, force: false, errorOnExist: true })
  if (JSON.stringify(await inventory(destination)) !== JSON.stringify(descriptor.files)) throw new Error('冻结基线复制校验失败')
  return descriptor
}
