import { randomUUID } from 'node:crypto'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import type { SkillInstallation, SkillInstallClient, SkillInstallPlan, SkillInstallPolicy, SkillInstallRemovalRequest, SkillInstallRemovalResult, SkillInstallResult } from '#common/contracts'
import type { AgentSkillBundleSourcePort } from '../agent/skills/index.ts'
import type { AgentSkillBundleSnapshot } from '../agent/contracts/skillBundle.ts'
import { canonicalBase, checkDirectory, pathsOverlap, prepareTarget, resolveSkillInstallDirectory, SkillInstallFailure, skillInstallError, type SkillLocation } from './installPaths.ts'
import { installationId, type InstallRecord, type InstallScope, type SkillInstallHistory, type SkillPublication, type SkillReceipt } from './installHistory.ts'
import { inspectInstallation, type PlannedSkill } from './installationPlan.ts'
import { identity, inspectSkillTree } from './skillInventory.ts'
import { publishSkill, recoverPublication, verifyLocation } from './publishSkill.ts'
import { uninstallSkillFiles } from './uninstallSkillFiles.ts'

interface PlanOptions {
  scope: InstallScope
  managed: boolean
  recheck?: () => Promise<void>
}

interface PendingInstall extends PlanOptions {
  plan: SkillInstallPlan
  snapshot: AgentSkillBundleSnapshot
  skills: PlannedSkill[]
  owner: number
  expires: number
  baseIdentity: string
  targetIdentity: string | null
}

const manual: PlanOptions = { scope: 'manual', managed: false }
const expiresAfter = 10 * 60_000

export class SkillInstaller {
  private pending: PendingInstall | null = null
  private operation: Promise<void> | null = null
  private suspended = false
  private readonly source: Pick<AgentSkillBundleSourcePort, 'snapshot'>
  private readonly sourceDirectory: string
  private readonly storage?: SkillInstallHistory

  constructor(
    source: Pick<AgentSkillBundleSourcePort, 'snapshot'>,
    sourceDirectory: string,
    storage?: SkillInstallHistory,
  ) {
    this.source = source
    this.sourceDirectory = sourceDirectory
    this.storage = storage
  }

  async inspectProject(directory: string, client: SkillInstallClient): Promise<SkillInstallation> {
    const snapshot = await this.snapshot()
    const location = await this.location(directory, client)
    return (await this.inspect(location, snapshot, 'project')).output
  }

  async history(): Promise<SkillInstallation[]> {
    const state = await this.storage?.read()
    if (!state) return []
    let snapshot: AgentSkillBundleSnapshot | undefined
    try { snapshot = await this.snapshot() } catch { /* 保留安装记录，供随包资源恢复后重查。 */ }
    const result: SkillInstallation[] = []
    for (const record of state.records.sort((a, b) => b.recorded_at.localeCompare(a.recorded_at))) {
      try {
        if (!snapshot) throw new SkillInstallFailure('bundle_unavailable')
        const location = await this.location(record.base_directory, record.client, record.target_directory)
        result.push((await inspectInstallation(location, snapshot, recordedScope(record), record)).output)
      } catch (error) {
        result.push({ client: record.client, base_directory: record.base_directory, target_directory: record.target_directory,
          id: record.id, recorded_at: record.recorded_at, available_version: snapshot?.release?.version,
          items: record.skills.map(({ name, version }) => ({ name, version, state: 'unavailable' })), error: skillInstallError(error) })
      }
    }
    const recoveries = new Map<string, SkillPublication[]>()
    for (const entry of state.pending) {
      const id = installationId(entry.location.target_directory)
      const entries = recoveries.get(id)
      if (entries) entries.push(entry)
      else recoveries.set(id, [entry])
    }
    for (const [id, entries] of recoveries) {
      const recovery = pendingRecovery(entries)
      const summary = result.find(item => item.id === id)
      if (summary) Object.assign(summary, recovery)
      else result.push({ ...entries[0].location, id, items: [], ...recovery })
    }
    return result
  }

  async prepareHistory(id: string, owner: number) {
    const finish = this.beginOperation()
    try {
      const state = await this.storage?.read()
      const record = state?.records.find(item => item.id === id)
      if (record) {
        return await this.preparePlan(record.base_directory, record.client, owner,
          { scope: recordedScope(record), managed: true }, record.target_directory)
      }
      const pending = state?.pending.find(item => installationId(item.location.target_directory) === id)
      if (!pending) throw new SkillInstallFailure('invalid_directory')
      const { base_directory, client, target_directory } = pending.location
      return await this.preparePlan(base_directory, client, owner, { scope: pending.scope, managed: true }, target_directory)
    } finally { finish() }
  }

  async prepare(directory: string, client: SkillInstallClient, owner: number, options = manual, expectedTarget?: string): Promise<SkillInstallPlan> {
    const finish = this.beginOperation()
    try {
      return await this.preparePlan(directory, client, owner, options, expectedTarget)
    } finally { finish() }
  }

  async install(planId: string, policy: SkillInstallPolicy, owner: number): Promise<SkillInstallResult> {
    const finish = this.beginOperation()
    try {
      const pending = this.takePlan(planId, owner)
      const { plan, snapshot, recheck, scope } = pending
      const location: SkillLocation = { client: plan.client, base_directory: plan.base_directory, target_directory: plan.target_directory }
      await recheck?.()
      const target = await verifyLocation(location, pending.baseIdentity, pending.targetIdentity ?? undefined)
      if (!pending.targetIdentity && target) throw new SkillInstallFailure('target_changed')
      const journal = await this.storage?.read()
      const blocked = new Map(journal?.pending.filter(entry => entry.location.target_directory === location.target_directory)
        .map(entry => [entry.name, entry.stage]))
      const available = pending.skills.filter(skill => !blocked.has(skill.item.name))
      const changes = available.filter(skill => shouldPublish(skill, pending.managed, policy))
      const items: SkillInstallResult['items'] = available.filter(skill => !changes.includes(skill)).map(skill => ({
        name: skill.item.name, status: 'skipped',
      }))
      for (const [name, stage] of blocked) items.push({ name, status: 'failed', error: 'recovery_failed', recovery_path: stage })
      if (changes.length) {
        await prepareTarget(location.base_directory, location.target_directory, true)
        const destination = await verifyLocation(location, pending.baseIdentity, pending.targetIdentity ?? undefined)
        if (!destination) throw new SkillInstallFailure('target_changed')
        for (const skill of changes) {
          items.push(await publishSkill({
            location, scope, baseIdentity: pending.baseIdentity, targetIdentity: identity(destination), name: skill.item.name,
            before: skill.tree,
            after: skill.expected ? { receipt: toReceipt(skill, skill.expected, scope, snapshot.release?.version), snapshot } : null,
            history: this.storage, recheck,
          }))
        }
      }
      return { target_directory: plan.target_directory, items }
    } finally { finish() }
  }

  async remember(planId: string, owner: number): Promise<SkillInstallation> {
    const finish = this.beginOperation()
    try {
      const pending = this.takePlan(planId, owner)
      if (!this.storage || !pending.targetIdentity || !pending.skills.some(skill => skill.tree)) throw new SkillInstallFailure('invalid_directory')
      await pending.recheck?.()
      const location: SkillLocation = { client: pending.plan.client, base_directory: pending.plan.base_directory, target_directory: pending.plan.target_directory }
      await verifyLocation(location, pending.baseIdentity, pending.targetIdentity)
      const receipts: SkillReceipt[] = []
      for (const skill of pending.skills) {
        if (!skill.owned || !skill.tree) continue
        const current = await inspectSkillTree(path.join(location.target_directory, skill.item.name))
        if (!current || current.identity !== skill.tree.identity || current.fingerprint !== skill.tree.fingerprint) throw new SkillInstallFailure('target_changed')
        receipts.push(toReceipt(skill, current.fingerprint, pending.scope, skill.item.version))
      }
      await this.storage.remember(location, pending.scope, receipts)
      return (await this.inspect(location, pending.snapshot, pending.scope)).output
    } finally { finish() }
  }

  async relocationClient(id: string) {
    return (await this.record(id)).client
  }

  async relocate(id: string, directory: string): Promise<SkillInstallation> {
    const finish = this.beginOperation()
    try {
      const record = await this.record(id)
      if (!this.storage || await checkDirectory(record.target_directory)) throw new SkillInstallFailure('target_changed')
      if ((await this.storage.read()).pending.some(entry => entry.location.target_directory === record.target_directory)) throw new SkillInstallFailure('recovery_failed')
      const location = await this.location(directory, record.client)
      for (const receipt of record.skills) {
        const tree = await inspectSkillTree(path.join(location.target_directory, receipt.name))
        if (tree?.fingerprint !== receipt.fingerprint) throw new SkillInstallFailure('target_changed')
      }
      const snapshot = await this.snapshot()
      if (record.skills.length === 0) {
        // 旧目录可能只登记了位置。确认新位置存在同名 Skill，原有归属记录仍为空。
        const inspected = await inspectInstallation(location, snapshot, recordedScope(record))
        if (!inspected.skills.some(skill => skill.tree)) throw new SkillInstallFailure('invalid_directory')
      }
      const moved = await this.storage.relocate(record, location)
      return (await this.inspect(location, snapshot, recordedScope(record), moved)).output
    } finally { finish() }
  }

  async remove(request: SkillInstallRemovalRequest): Promise<SkillInstallRemovalResult> {
    const finish = this.beginOperation()
    try {
      const storage = this.storage
      if (!storage) throw new SkillInstallFailure('invalid_directory')
      let state = await storage.read()
      const selected = state.records.find(item => item.id === request.installation_id)
      if (!selected || selected.recorded_at !== request.recorded_at) throw new SkillInstallFailure('target_changed')
      const interrupted = state.pending.filter(entry => installationId(entry.location.target_directory) === selected.id)
      const recovery = pendingRecovery(interrupted)
      if (recovery && (request.mode === 'keep_files' || !recovery.removal_pending)) throw new SkillInstallFailure('recovery_failed')
      if (this.pending?.plan.target_directory === selected.target_directory) this.pending = null
      if (recovery) {
        // 重试卸载只收尾本目录的删除暂存，避免走安装流程补回已删除的文件。
        const failures: SkillInstallResult['items'] = []
        for (const entry of interrupted) {
          try {
            await recoverPublication(storage, entry)
          } catch {
            failures.push({ name: entry.name, status: 'failed', error: 'recovery_failed', recovery_path: entry.stage })
          }
        }
        if (failures.length) return { target_directory: selected.target_directory, record_removed: false, items: failures }
        state = await storage.read()
      }
      const record = state.records.find(item => item.id === selected.id)
      if (!record) throw new SkillInstallFailure('target_changed')

      const items = request.mode === 'remove_files'
        ? await uninstallSkillFiles({ storage, record, scope: recordedScope(record),
            records: state.records, pending: state.pending, sourceDirectory: this.sourceDirectory })
        : []
      const recordRemoved = items.every(item => item.status !== 'failed' && !item.error)
      if (recordRemoved) await storage.remove(record.id)
      return { target_directory: record.target_directory, record_removed: recordRemoved, items }
    } finally { finish() }
  }

  async recover() {
    const finish = this.beginOperation()
    try { await this.recoverPending() } finally { finish() }
  }

  // 正常退出和更新前等待发布、恢复及清理收尾。
  async suspend() {
    this.suspended = true
    await this.operation
    this.pending = null
  }

  resume() {
    this.suspended = false
  }

  private async preparePlan(directory: string, client: SkillInstallClient, owner: number, options: PlanOptions, expectedTarget?: string) {
    this.pending = null
    await this.recoverPending()
    const snapshot = await this.snapshot()
    const location = await this.location(directory, client, expectedTarget)
    const base = await checkDirectory(location.base_directory)
    const target = await checkDirectory(location.target_directory)
    if (!base) throw new SkillInstallFailure('target_changed')
    const { output, skills, pending } = await this.inspect(location, snapshot, options.scope, undefined, !options.managed)
    if (pending.some(entry => entry.intent === 'uninstall')) throw new SkillInstallFailure('recovery_failed')
    const plan: SkillInstallPlan = { ...location, id: randomUUID(), installation: output,
      skills: skills.map(skill => ({ name: skill.item.name, exists: skill.tree !== null })) }
    this.pending = { ...options, plan, snapshot, skills, owner, expires: Date.now() + expiresAfter,
      baseIdentity: identity(base), targetIdentity: target ? identity(target) : null }
    return structuredClone(plan)
  }

  private async recoverPending() {
    if (!this.storage) return
    const state = await this.storage.read()
    for (const entry of state.pending) {
      // 中断的卸载由用户从安装记录继续，避免普通安装恢复补回卸载中的文件。
      if (entry.intent === 'uninstall') continue
      try { await recoverPublication(this.storage, entry) } catch { /* 保留未完成记录和备份，设置页可查看恢复路径。 */ }
    }
  }

  private async snapshot() {
    try { return await this.source.snapshot() } catch { throw new SkillInstallFailure('bundle_unavailable') }
  }

  private async location(directory: string, client: SkillInstallClient, expectedTarget?: string): Promise<SkillLocation> {
    const base = await canonicalBase(directory)
    const destination = resolveSkillInstallDirectory(base, client)
    await prepareTarget(base, destination, false)
    const target = await checkDirectory(destination) ? await realpath(destination) : expectedTarget ?? destination
    if (path.relative(destination, target) !== '') throw new SkillInstallFailure('unsafe_path')
    if (expectedTarget && expectedTarget !== target) throw new SkillInstallFailure('target_changed')
    if (pathsOverlap(target, await canonicalBase(this.sourceDirectory))) throw new SkillInstallFailure('unsafe_path')
    return { client, base_directory: base, target_directory: target }
  }

  private async inspect(location: SkillLocation, snapshot: AgentSkillBundleSnapshot, scope: InstallScope, record?: InstallRecord, strict?: boolean) {
    const id = installationId(location.target_directory)
    const state = await this.storage?.read()
    const result = await inspectInstallation(location, snapshot, scope, record ?? state?.records.find(item => item.id === id), strict)
    const pending = state?.pending.filter(entry => entry.location.target_directory === location.target_directory) ?? []
    const recovery = pendingRecovery(pending)
    if (recovery) Object.assign(result.output, recovery)
    return { ...result, pending }
  }

  private async record(id: string) {
    const record = (await this.storage?.read())?.records.find(item => item.id === id)
    if (!record) throw new SkillInstallFailure('invalid_directory')
    return record
  }

  private takePlan(id: string, owner: number) {
    const pending = this.pending
    if (!pending || pending.owner !== owner || pending.plan.id !== id || pending.expires < Date.now()) throw new SkillInstallFailure('plan_expired')
    this.pending = null
    return pending
  }

  private beginOperation() {
    if (this.suspended || this.operation) throw new SkillInstallFailure('busy')
    let resolve!: () => void
    this.operation = new Promise<void>(done => { resolve = done })
    return () => {
      this.operation = null
      resolve()
    }
  }
}

function pendingRecovery(entries: SkillPublication[]) {
  const first = entries[0]
  if (!first) return undefined
  return { error: 'recovery_failed' as const, recovery_path: first.stage, removal_pending: entries.every(entry => entry.intent === 'uninstall') }
}

function recordedScope(record: InstallRecord): InstallScope {
  return record.scopes.includes('manual') ? 'manual' : 'project'
}

function toReceipt(skill: PlannedSkill, fingerprint: string, scope: InstallScope, version?: string): SkillReceipt {
  return { name: skill.item.name, fingerprint, version, scopes: [...new Set([...(skill.prior?.scopes ?? []), scope])] }
}

function shouldPublish(skill: PlannedSkill, managed: boolean, policy: SkillInstallPolicy) {
  const { state } = skill.item
  if (!managed && policy !== 'safe') return Boolean(skill.expected && (!skill.tree || policy === 'replace'))
  if (state === 'missing') return Boolean(skill.expected)
  if (state === 'update' || state === 'retired') return skill.owned
  return policy === 'replace' && Boolean(skill.expected) && (state === 'modified' || state === 'conflict')
}
