import fs from 'node:fs/promises'
import path from 'node:path'
import type { SkillInstallResult } from '#common/contracts'
import type { AgentSkillBundleSnapshot } from '../agent/contracts/skillBundle.ts'
import { resolveAgentSkillManifestResourcePath } from '../agent/skills/index.ts'
import { checkDirectory, entryStat, prepareTarget, SkillInstallFailure, skillInstallError, skillStagingPrefixes, type SkillLocation } from './installPaths.ts'
import type { SkillInstallHistory, SkillPublication, SkillReceipt, InstallScope } from './installHistory.ts'
import { identity, inspectSkillTree, skillResources, type SkillTree } from './skillInventory.ts'

export async function verifyLocation(location: SkillLocation, baseIdentity: string, targetIdentity?: string) {
  await prepareTarget(location.base_directory, location.target_directory, false)
  const base = await checkDirectory(location.base_directory)
  const target = await checkDirectory(location.target_directory)
  if (!base || identity(base) !== baseIdentity || targetIdentity && (!target || identity(target) !== targetIdentity)) {
    throw new SkillInstallFailure('target_changed')
  }
  return target
}

interface PublishOptions {
  location: SkillLocation
  scope: InstallScope
  intent?: SkillPublication['intent']
  baseIdentity: string
  targetIdentity: string
  name: string
  before: SkillTree | null
  after: { receipt: SkillReceipt; snapshot: AgentSkillBundleSnapshot } | null
  history?: SkillInstallHistory
  recheck?: () => Promise<void>
}

export async function publishSkill(options: PublishOptions): Promise<SkillInstallResult['items'][number]> {
  const { location, name, history, before, after: incomingSkill } = options
  const after = incomingSkill?.receipt ?? null
  const destination = path.join(location.target_directory, name)
  let stage: string | undefined
  let publication: SkillPublication | undefined
  let journaled = false
  let moved = false
  let published = false
  try {
    const target = await verifyLocation(location, options.baseIdentity, options.targetIdentity)
    if (!target) throw new SkillInstallFailure('target_changed')
    stage = await createStage(location, target.dev)
    const info = await checkDirectory(stage)
    if (!info) throw new SkillInstallFailure('target_changed')
    publication = {
      location, scope: options.scope, intent: options.intent, name, baseIdentity: options.baseIdentity, targetIdentity: options.targetIdentity,
      stage, stageIdentity: identity(info), before, after,
    }
    if (history) {
      await history.begin(publication)
      journaled = true
    }

    const incoming = path.join(stage, 'incoming')
    if (incomingSkill) await stageSkill(incoming, name, incomingSkill.snapshot, incomingSkill.receipt.fingerprint)
    await options.recheck?.()
    await verifyLocation(location, options.baseIdentity, options.targetIdentity)
    if (!matches(await inspectSkillTree(destination), before)) throw new SkillInstallFailure('target_changed')
    if (before) {
      const backup = path.join(stage, 'previous')
      await fs.rename(destination, backup)
      moved = true
      if (!matches(await inspectSkillTree(backup), before)) throw new SkillInstallFailure('target_changed')
    }
    if (after) {
      if (await entryStat(destination)) throw new SkillInstallFailure('target_changed')
      await fs.rename(incoming, destination)
    }
    published = true
    const status = after ? 'installed' : 'removed'
    try {
      await cleanStage(publication, true)
    } catch (error) {
      if (!(error instanceof SkillInstallFailure) || error.code !== 'cleanup_failed') throw error
      return { name, status, error: 'cleanup_failed', recovery_path: stage }
    }
    await history?.finish(publication, true)
    return { name, status }
  } catch (error) {
    if (publication && published) return { name, status: 'failed', error: 'recovery_failed', recovery_path: stage }
    try {
      if (publication && moved) await restorePrevious(publication)
    } catch {
      return { name, status: 'failed', error: 'recovery_failed', recovery_path: stage }
    }
    try {
      if (publication) await cleanStage(publication)
      else if (stage) {
        const info = await checkDirectory(stage)
        if (info) await fs.rmdir(stage)
      }
      if (journaled && publication) await history?.finish(publication, false)
    } catch {
      return { name, status: 'failed', error: 'cleanup_failed', recovery_path: stage }
    }
    return { name, status: 'failed', error: skillInstallError(error) }
  }
}

// 重启后根据目标和备份的实际指纹收尾。遇到外部占用，保留备份供用户恢复。
export async function recoverPublication(history: SkillInstallHistory, entry: SkillPublication) {
  await verifyLocation(entry.location, entry.baseIdentity, entry.targetIdentity)
  const destination = path.join(entry.location.target_directory, entry.name)
  const current = await inspectSkillTree(destination)
  const published = hasPublished(current, entry.after)
  if (!published && current?.identity !== entry.before?.identity) {
    await restorePrevious(entry)
  }
  await cleanStage(entry, published)
  await history.finish(entry, published)
}

async function createStage(location: SkillLocation, device: bigint) {
  const [adjacent, fallback] = skillStagingPrefixes(location)
  if (adjacent && (await checkDirectory(path.dirname(adjacent)))?.dev === device) {
    try {
      return await fs.mkdtemp(adjacent)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (!fallback || code !== 'EACCES' && code !== 'EPERM' && code !== 'EROFS') throw error
    }
  }
  if (fallback) return fs.mkdtemp(fallback)
  throw new SkillInstallFailure('permission_denied')
}

async function stageSkill(incoming: string, name: string, snapshot: AgentSkillBundleSnapshot, fingerprint: string) {
  await fs.mkdir(incoming)
  for (const resource of skillResources(snapshot, name)) {
    const file = resolveAgentSkillManifestResourcePath(incoming, resource.relative)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, resource.content, { encoding: 'utf8', flag: 'wx' })
  }
  if ((await inspectSkillTree(incoming))?.fingerprint !== fingerprint) throw new SkillInstallFailure('bundle_unavailable')
}

async function restorePrevious(entry: SkillPublication) {
  await verifyLocation(entry.location, entry.baseIdentity, entry.targetIdentity)
  const destination = path.join(entry.location.target_directory, entry.name)
  const backup = path.join(entry.stage, 'previous')
  const stage = await checkDirectory(entry.stage)
  if (!stage || identity(stage) !== entry.stageIdentity || !entry.before || await entryStat(destination)) throw new SkillInstallFailure('recovery_failed')
  const previous = await inspectSkillTree(backup)
  if (!previous || previous.identity !== entry.before.identity) {
    throw new SkillInstallFailure('recovery_failed')
  }
  await fs.rename(backup, destination)
}

async function cleanStage(entry: SkillPublication, requirePublished = false) {
  await verifyLocation(entry.location, entry.baseIdentity, entry.targetIdentity)
  const stage = await checkDirectory(entry.stage)
  if (stage && identity(stage) !== entry.stageIdentity) throw new SkillInstallFailure('recovery_failed')
  const previousPath = path.join(entry.stage, 'previous')
  const discardPath = path.join(entry.stage, 'discard')
  const incomingPath = path.join(entry.stage, 'incoming')
  const backup = stage && await inspectSkillTree(previousPath)
  const discard = stage && await checkDirectory(discardPath)
  const incoming = stage && await checkDirectory(incomingPath)
  if (backup && (!requirePublished || discard || !matches(backup, entry.before))) throw new SkillInstallFailure('recovery_failed')
  if (discard && (!requirePublished || identity(discard) !== entry.before?.identity)) throw new SkillInstallFailure('recovery_failed')
  if (requirePublished && !hasPublished(await inspectSkillTree(path.join(entry.location.target_directory, entry.name)), entry.after)) {
    throw new SkillInstallFailure('recovery_failed')
  }
  if (!stage) return
  try {
    // 发布结果和备份都核验后才标记为可删除。递归清理中断后仍可凭目录身份继续。
    if (backup) await fs.rename(previousPath, discardPath)
    if (backup || discard) await fs.rm(discardPath, { recursive: true, force: true })
    if (incoming) await fs.rm(incomingPath, { recursive: true, force: true })
    await fs.rmdir(entry.stage)
  } catch {
    throw new SkillInstallFailure('cleanup_failed')
  }
}

function hasPublished(current: SkillTree | null, expected: SkillReceipt | null) {
  return expected ? current?.fingerprint === expected.fingerprint : current === null
}

function matches(tree: SkillTree | null, expected: SkillPublication['before']) {
  if (!tree || !expected) return tree === expected
  return tree.identity === expected.identity && tree.fingerprint === expected.fingerprint
}
