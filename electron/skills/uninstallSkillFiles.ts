import path from 'node:path'
import type { SkillInstallResult } from '#common/contracts'
import type { InstallRecord, InstallScope, SkillInstallHistory, SkillPublication } from './installHistory.ts'
import { canonicalBase, checkDirectory, pathIsWithin, pathsOverlap, SkillInstallFailure, skillInstallError } from './installPaths.ts'
import { publishSkill, verifyLocation } from './publishSkill.ts'
import { identity, inspectSkillTree } from './skillInventory.ts'

export async function uninstallSkillFiles({ storage, record, scope, records, pending, sourceDirectory }: {
  storage: SkillInstallHistory
  record: InstallRecord
  scope: InstallScope
  records: InstallRecord[]
  pending: SkillPublication[]
  sourceDirectory: string
}): Promise<SkillInstallResult['items']> {
  if (!record.skills.length) return []
  const location = { client: record.client, base_directory: record.base_directory, target_directory: record.target_directory }
  const base = await checkDirectory(location.base_directory)
  if (!base) return []
  const baseIdentity = identity(base)
  const target = await verifyLocation(location, baseIdentity)
  if (!target) return []
  const targetIdentity = identity(target)
  const source = await canonicalBase(sourceDirectory).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') return path.resolve(sourceDirectory)
    throw error
  })
  if (pathsOverlap(record.target_directory, source)) throw new SkillInstallFailure('unsafe_path')

  const others = records.filter(item => item.id !== record.id)
  const protectedPaths = [
    ...others.flatMap(item => item.skills.map(receipt => path.join(item.target_directory, receipt.name))),
    ...pending.flatMap(item => [path.join(item.location.target_directory, item.name), item.stage]),
  ]
  const items: SkillInstallResult['items'] = []
  for (const { name, fingerprint } of record.skills) {
    const directory = path.join(record.target_directory, name)
    try {
      await verifyLocation(location, baseIdentity, targetIdentity)
      const tree = await inspectForRemoval(directory)
      if (tree === null) continue
      // 指纹、嵌套记录和未完成暂存共同限定当前记录能删除的目录。
      const protectedDirectory = others.some(item => pathIsWithin(directory, item.target_directory))
        || protectedPaths.some(other => pathsOverlap(directory, other))
      if (!tree || tree.fingerprint !== fingerprint || protectedDirectory) {
        items.push({ name, status: 'skipped' })
        continue
      }
      items.push(await publishSkill({ location, scope, intent: 'uninstall', baseIdentity, targetIdentity, name, before: tree, after: null, history: storage }))
    } catch (error) {
      items.push({ name, status: 'failed', error: skillInstallError(error) })
    }
  }
  return items
}

async function inspectForRemoval(directory: string) {
  try {
    return await inspectSkillTree(directory)
  } catch (error) {
    if (error instanceof SkillInstallFailure && error.code === 'unsafe_path') return undefined
    throw error
  }
}
