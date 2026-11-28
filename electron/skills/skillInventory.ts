import { createHash } from 'node:crypto'
import { open, readdir } from 'node:fs/promises'
import path from 'node:path'
import type { AgentSkillBundleSnapshot } from '../agent/contracts/skillBundle.ts'
import { checkDirectory, entryStat, SkillInstallFailure } from './installPaths.ts'

const maxFileBytes = 8 * 1024 * 1024
const maxTreeBytes = 32 * 1024 * 1024
const maxEntries = 512

export interface SkillTree {
  identity: string
  fingerprint: string
  portableFingerprint: string
}

export function identity(info: NonNullable<Awaited<ReturnType<typeof entryStat>>>) {
  return `${info.dev}:${info.ino}`
}

export function skillResources(snapshot: AgentSkillBundleSnapshot, name: string) {
  const prefix = `skill://${name}/`
  return snapshot.resources.filter(resource => resource.uri.startsWith(prefix))
    .map(resource => ({ ...resource, relative: resource.uri.slice(prefix.length) }))
}

export function bundleSkillFingerprints(snapshot: AgentSkillBundleSnapshot, name: string) {
  const resources = skillResources(snapshot, name)
  return {
    fingerprint: treeDigest(resources.map(resource => [resource.relative, resource.sha256])),
    portableFingerprint: treeDigest(resources.map(resource => [resource.relative, sha(resource.content.replace(/\r\n/g, '\n'))])),
  }
}

// 只检查目标 Skill 子树。文件集和原始字节共同绑定覆盖预览，换行归一化仅供识别旧发行版。
export async function inspectSkillTree(directory: string): Promise<SkillTree | null> {
  const before = await checkDirectory(directory)
  if (!before) return null
  const exact: Array<[string, string]> = []
  const portable: Array<[string, string]> = []
  let count = 0
  let total = 0

  async function visit(current: string, prefix: string) {
    const info = await checkDirectory(current)
    if (!info) throw new SkillInstallFailure('target_changed')
    const entries = await readdir(current, { withFileTypes: true })
    count += entries.length
    if (count > maxEntries) throw new SkillInstallFailure('unsafe_path')
    if (entries.length === 0 && prefix) {
      exact.push([prefix, 'directory'])
      portable.push([prefix, 'directory'])
    }
    for (const entry of entries) {
      const file = path.join(current, entry.name)
      const relative = prefix + entry.name
      if (entry.isDirectory()) {
        await visit(file, `${relative}/`)
        continue
      }
      const listed = await entryStat(file)
      if (!entry.isFile() || !listed?.isFile() || listed.size > BigInt(maxFileBytes)) throw new SkillInstallFailure('unsafe_path')
      total += Number(listed.size)
      if (total > maxTreeBytes) throw new SkillInstallFailure('unsafe_path')
      const handle = await open(file, 'r')
      try {
        const opened = await handle.stat({ bigint: true })
        if (!sameVersion(opened, listed)) throw new SkillInstallFailure('target_changed')
        const buffer = Buffer.alloc(Number(listed.size) + 1)
        const { bytesRead } = await handle.read(buffer)
        const latest = await entryStat(file)
        if (bytesRead !== Number(listed.size) || !latest || !sameVersion(opened, latest)) throw new SkillInstallFailure('target_changed')
        const bytes = buffer.subarray(0, bytesRead)
        exact.push([relative, sha(bytes)])
        const text = bytes.toString('utf8')
        portable.push([relative, sha(Buffer.from(text).equals(bytes) ? text.replace(/\r\n/g, '\n') : bytes)])
      } finally {
        await handle.close()
      }
    }
    const latest = await checkDirectory(current)
    if (!latest || !sameVersion(info, latest)) throw new SkillInstallFailure('target_changed')
  }

  await visit(directory, '')
  const after = await checkDirectory(directory)
  if (!after || !sameVersion(before, after)) throw new SkillInstallFailure('target_changed')
  return { identity: identity(before), fingerprint: treeDigest(exact), portableFingerprint: treeDigest(portable) }
}

function sameVersion(left: NonNullable<Awaited<ReturnType<typeof entryStat>>>, right: typeof left) {
  return identity(left) === identity(right) && left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs && left.size === right.size
}

function treeDigest(items: Array<[string, string]>) {
  return sha(JSON.stringify(items.sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)))
}

function sha(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}
