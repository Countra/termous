import path from 'node:path'
import { compareSkillReleaseVersions, type InstalledSkill, type SkillInstallation } from '#common/contracts'
import type { AgentSkillBundleSnapshot } from '../agent/contracts/skillBundle.ts'
import { installationId, type InstallRecord, type InstallScope, type SkillReceipt } from './installHistory.ts'
import type { SkillLocation } from './installPaths.ts'
import { bundleSkillFingerprints, inspectSkillTree, type SkillTree } from './skillInventory.ts'

export interface PlannedSkill {
  item: InstalledSkill
  tree: SkillTree | null
  owned: boolean
  expected?: string
  prior?: SkillReceipt
}

function projectSkill(name: string) {
  return name !== 'termous-local-tools' && name !== 'termous-web-search'
}

export async function inspectInstallation(location: SkillLocation, snapshot: AgentSkillBundleSnapshot, scope: InstallScope, record?: InstallRecord, strict = false) {
  const version = snapshot.release?.version
  const previous = snapshot.release?.previous
  const catalog = snapshot.catalog.map(skill => skill.name).filter(name => scope === 'manual' || projectSkill(name))
  const retired = (record?.skills ?? []).filter(skill => skill.scopes.includes(scope) && !catalog.includes(skill.name)
    && (scope === 'manual' || !skill.scopes.includes('manual'))).map(skill => skill.name)
  const names = [...new Set([...catalog, ...retired])]
  const observed: Array<{ name: string; tree: SkillTree | null; unreadable: boolean }> = []
  for (const name of names) {
    try {
      observed.push({ name, tree: await inspectSkillTree(path.join(location.target_directory, name)), unreadable: false })
    } catch (error) {
      if (strict) throw error
      observed.push({ name, tree: null, unreadable: true })
    }
  }
  const wanted = new Map(catalog.map(name => [name, bundleSkillFingerprints(snapshot, name)]))
  const matchesRelease = catalog.length > 0 && catalog.every(name => {
    const tree = observed.find(item => item.name === name)?.tree
    return tree?.portableFingerprint === wanted.get(name)?.portableFingerprint
  })
  const matchesPrevious = previous && Object.entries(previous.skills)
    .filter(([name]) => scope === 'manual' || projectSkill(name))
    .every(([name, fingerprint]) => observed.find(item => item.name === name)?.tree?.portableFingerprint === fingerprint)
  const skills: PlannedSkill[] = observed.filter(({ name, tree, unreadable }) => wanted.has(name) || tree || unreadable).map(({ name, tree, unreadable }) => {
    const prior = record?.skills.find(item => item.name === name)
    const expected = wanted.get(name)
    const matchesReceipt = Boolean(tree && prior?.fingerprint === tree.fingerprint)
    const matchesCurrent = Boolean(tree && expected?.portableFingerprint === tree.portableFingerprint)
    const matchesLegacy = Boolean(tree && previous?.skills[name] === tree.portableFingerprint)
    const installedVersion = matchesReceipt ? prior?.version
      : matchesCurrent && (matchesRelease || !matchesLegacy) ? version
        : matchesLegacy && (matchesPrevious || !matchesCurrent) ? previous?.version : undefined
    const installed = { name, ...(installedVersion && { version: installedVersion }) }
    const versionDifference = installedVersion && version ? compareSkillReleaseVersions(version, installedVersion) : 0
    let state: InstalledSkill['state']
    if (unreadable) state = 'unavailable'
    else if (!tree) state = 'missing'
    else if (!expected && !matchesReceipt) state = 'retired_modified'
    else if (prior && !matchesReceipt) state = 'modified'
    else if (versionDifference < 0) state = 'newer'
    // 只有已知发行版向前升级时，目录从清单移除才能视为下架。
    else if (!expected) state = versionDifference > 0 ? 'retired' : 'retained'
    else if (matchesCurrent && (!installedVersion || !version || installedVersion === version)) state = 'current'
    else if (matchesReceipt || matchesLegacy) state = version ? 'update' : 'conflict'
    else state = 'conflict'
    return { item: { ...installed, state }, tree, owned: matchesReceipt || (!prior && (matchesCurrent || matchesLegacy)), expected: expected?.fingerprint, prior }
  })

  const installedVersions = new Set(skills.filter(skill => skill.expected).map(skill => skill.item.version))
  const installedVersion = installedVersions.size === 1 ? [...installedVersions][0] : undefined
  const output: SkillInstallation = {
    ...location, id: installationId(location.target_directory), available_version: version, installed_version: installedVersion,
    recorded_at: record?.recorded_at, items: skills.map(skill => skill.item),
  }
  return { output, skills }
}
