import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isSkillReleaseVersion } from '#common/contracts'
import { isSkillInstallClient, isSkillStagePath, resolveSkillInstallDirectory, SkillInstallFailure, type SkillLocation } from './installPaths.ts'

export type InstallScope = 'manual' | 'project'

export interface SkillReceipt {
  name: string
  fingerprint: string
  version?: string
  scopes: InstallScope[]
}

export interface InstallRecord extends SkillLocation {
  id: string
  recorded_at: string
  scopes: InstallScope[]
  skills: SkillReceipt[]
}

export interface SkillPublication {
  location: SkillLocation
  scope: InstallScope
  intent?: 'uninstall'
  name: string
  stage: string
  stageIdentity: string
  baseIdentity: string
  targetIdentity: string
  before: { fingerprint: string; identity: string } | null
  after: SkillReceipt | null
}

interface State {
  version: 1
  records: InstallRecord[]
  pending: SkillPublication[]
}

export function installationId(directory: string) {
  return createHash('sha256').update(directory).digest('hex')
}

export class SkillInstallHistory {
  private readonly file: string

  constructor(file: string) {
    this.file = file
  }

  async read(): Promise<State> {
    let content: string
    try { content = await readFile(this.file, 'utf8') } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, records: [], pending: [] }
      throw error
    }
    const state = JSON.parse(content) as unknown
    if (!record(state) || state.version !== 1 || !Array.isArray(state.records) || !state.records.every(isInstallRecord)
      || !Array.isArray(state.pending) || !state.pending.every(isPublication)) throw new SkillInstallFailure('io_error')
    return { version: 1, records: state.records, pending: state.pending }
  }

  async begin(publication: SkillPublication) {
    const state = await this.read()
    state.pending.push(publication)
    await this.write(state)
  }

  async finish(publication: SkillPublication, published: boolean) {
    const state = await this.read()
    if (published) {
      const existing = state.records.find(item => item.id === installationId(publication.location.target_directory))
      const receipts = (existing?.skills ?? []).filter(skill => skill.name !== publication.name)
      if (publication.after) receipts.push(publication.after)
      putRecord(state, publication.location, publication.scope, receipts)
    }
    state.pending = state.pending.filter(pending => pending.stage !== publication.stage)
    await this.write(state)
  }

  async remember(location: SkillLocation, scope: InstallScope, receipts: SkillReceipt[]) {
    const state = await this.read()
    const existing = state.records.find(item => item.id === installationId(location.target_directory))
    const next = new Map(existing?.skills.map(item => [item.name, item]))
    for (const receipt of receipts) next.set(receipt.name, receipt)
    putRecord(state, location, scope, [...next.values()])
    await this.write(state)
  }

  async relocate(previous: InstallRecord, location: SkillLocation) {
    const state = await this.read()
    const id = installationId(location.target_directory)
    if (!state.records.some(item => item.id === previous.id) || state.records.some(item => item.id === id)) {
      throw new SkillInstallFailure('target_changed')
    }
    const changed = { ...previous, ...location, id }
    state.records = state.records.map(item => item.id === previous.id ? changed : item)
    await this.write(state)
    return changed
  }

  async remove(id: string) {
    const state = await this.read()
    if (state.pending.some(entry => installationId(entry.location.target_directory) === id)) {
      throw new SkillInstallFailure('recovery_failed')
    }
    state.records = state.records.filter(record => record.id !== id)
    await this.write(state)
  }

  private async write(state: State) {
    await mkdir(path.dirname(this.file), { recursive: true })
    const staging = `${this.file}.${randomUUID()}.tmp`
    try {
      await writeFile(staging, `${JSON.stringify(state)}\n`, { flag: 'wx', mode: 0o600, flush: true })
      await rename(staging, this.file)
    } catch (error) {
      try { await unlink(staging) } catch (cleanupError) {
        if ((cleanupError as NodeJS.ErrnoException).code !== 'ENOENT') throw new SkillInstallFailure('cleanup_failed')
      }
      throw error
    }
  }
}

function putRecord(state: State, location: SkillLocation, scope: InstallScope, skills: SkillReceipt[]) {
  const id = installationId(location.target_directory)
  const index = state.records.findIndex(entry => entry.id === id)
  const previous = state.records[index]
  const updated: InstallRecord = {
    ...(previous ?? location), id, recorded_at: new Date().toISOString(), scopes: [...new Set([...(previous?.scopes ?? []), scope])], skills,
  }
  if (index === -1) state.records.push(updated)
  else state.records[index] = updated
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isScope(value: unknown): value is InstallScope {
  return value === 'manual' || value === 'project'
}

function isFingerprint(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
}

function isLocation(value: unknown): value is SkillLocation {
  return record(value) && isSkillInstallClient(value.client) && typeof value.base_directory === 'string'
    && !value.base_directory.includes('\0') && path.isAbsolute(value.base_directory)
    && path.normalize(value.base_directory) === value.base_directory
    && typeof value.target_directory === 'string' && path.isAbsolute(value.target_directory)
    && path.normalize(value.target_directory) === value.target_directory
    && path.relative(resolveSkillInstallDirectory(value.base_directory, value.client), value.target_directory) === ''
}

function isReceipt(value: unknown): value is SkillReceipt {
  return record(value) && isName(value.name) && isFingerprint(value.fingerprint)
    && (value.version === undefined || isSkillReleaseVersion(value.version)) && Array.isArray(value.scopes) && value.scopes.every(isScope)
}

function isInstallRecord(value: unknown): value is InstallRecord {
  return record(value) && isLocation(value) && value.id === installationId(value.target_directory)
    && typeof value.recorded_at === 'string' && Number.isFinite(Date.parse(value.recorded_at))
    && Array.isArray(value.scopes) && value.scopes.every(isScope) && Array.isArray(value.skills) && value.skills.every(isReceipt)
}

function isIdentity(value: unknown): value is string {
  return typeof value === 'string' && /^\d+:\d+$/.test(value)
}

function isPublication(value: unknown): value is SkillPublication {
  return record(value) && isLocation(value.location) && isScope(value.scope) && isName(value.name)
    && typeof value.stage === 'string' && isSkillStagePath(value.location, value.stage)
    && isIdentity(value.stageIdentity) && isIdentity(value.baseIdentity) && isIdentity(value.targetIdentity)
    && (value.before === null || record(value.before) && isIdentity(value.before.identity) && isFingerprint(value.before.fingerprint))
    && (value.after === null || isReceipt(value.after) && value.after.name === value.name)
    && (value.intent === undefined || value.intent === 'uninstall' && value.before !== null && value.after === null)
}
