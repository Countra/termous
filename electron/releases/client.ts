import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { UpdateOperationError } from '../updateManager.ts'

export interface ReleaseEntry {
  release: { version: string; title: string; notes: string; notes_en: string }
  artifact: { id: string; filename: string; sha256: string; platform: string; arch: string; format: string }
  publication: { id: string; channel: string; published_at: string }
  size: number
  sha512: string
  download_path: string
}
export type GetOrigin = () => Promise<string>
const releaseID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

export function cloudOrigin(status: { configured: boolean; origin?: string }) {
  if (status.configured && status.origin) {
    const url = new URL(status.origin)
    if (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
      return url.origin
  }
  throw new UpdateOperationError('UPDATE_CHECK_FAILED', '云服务地址不可用', true)
}
export async function cohort(dir: string, origin: string) {
  const file = path.join(dir, 'release-cohort')
  let seed: string
  try {
    seed = await readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    seed = randomUUID()
    await writeFile(file, seed, { flag: 'wx', mode: 0o600 })
  }
  return createHash('sha256')
    .update(origin + '/' + seed)
    .digest('hex')
}
export function validateEntry(item: ReleaseEntry, platform: string, arch: string, channel: string) {
  const a = item?.artifact,
    p = item?.publication
  const format = platform === 'windows' ? 'nsis' : platform === 'linux' ? 'appimage' : 'dmg'
  const ext = format === 'nsis' ? '.exe' : format === 'appimage' ? '.AppImage' : '.dmg'
  if (
    !a ||
    !p ||
    !item.release ||
    typeof item.release.version !== 'string' ||
    !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(item.release.version) ||
    p.channel !== channel ||
    (channel === 'stable' && item.release.version.includes('-')) ||
    !releaseID.test(p.id) ||
    !releaseID.test(a.id) ||
    a.platform !== platform ||
    a.arch !== arch ||
    a.format !== format ||
    !Number.isSafeInteger(item.size) ||
    item.size <= 0 ||
    item.size > 16 * 1024 ** 3 ||
    typeof a.filename !== 'string' ||
    !a.filename.endsWith(ext) ||
    !/^[a-z0-9][a-z0-9._ -]{0,175}$/i.test(a.filename) ||
    !/^([a-f0-9]{64})$/.test(a.sha256) ||
    !/^([A-Za-z0-9+/]{86}==)$/.test(item.sha512) ||
    item.download_path !== '/api/v1/releases/downloads/' + p.id + '/' + encodeURIComponent(a.filename)
  ) {
    throw new UpdateOperationError('UPDATE_METADATA_INVALID', '安装包信息无效', false)
  }
  return item
}
export async function request<T>(origin: string, operation: 'check' | 'validate', body: unknown): Promise<T> {
  try {
    const response = await fetch(origin + '/api/v1/releases/' + operation, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(15000),
    })
    if (response.status === 410 || response.status === 404)
      throw new UpdateOperationError('UPDATE_ASSET_NOT_FOUND', '暂无可用安装包', false)
    if (!response.ok || !response.body) throw new Error()
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let length = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if ((length += value.length) > 512 * 1024) {
        await reader.cancel()
        throw new Error()
      }
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T
  } catch (e) {
    if (e instanceof UpdateOperationError) throw e
    throw new UpdateOperationError('UPDATE_CHECK_FAILED', '无法连接更新服务', true)
  }
}
export async function verifyFile(filename: string, entry: ReleaseEntry, signal?: AbortSignal) {
  const digest = createHash('sha256')
  let count = 0
  for await (const chunk of createReadStream(filename, { signal })) {
    digest.update(chunk)
    count += chunk.length
  }
  if (count !== entry.size || digest.digest('hex') !== entry.artifact.sha256)
    throw new UpdateOperationError('UPDATE_HASH_MISMATCH', '安装包校验失败', true)
}
