import { randomBytes } from 'node:crypto'
import { isMCPToolDetails } from '../../contracts/mcpTools.ts'
import { isRecord, validGeneration, validOpaqueIdentifier as validID } from '../../contracts/validation.ts'
import { rows, type Arguments } from './contracts.ts'
import { argumentDigest } from './identity.ts'

export interface SSHEnvironmentReference {
  ref: string
  sessionID: string
  presetID?: string
  revision?: number
  contextID?: string
  name?: string
  cwd?: string
  shell?: string
  recent: boolean
}

const maxReferences = 256
const maxCalls = 64
const commandPrefix = 'termous.commands.'
const staleCodes = new Set([
  'COMMAND_DISPATCH_TARGET_REJECTED', 'COMMAND_DISPATCH_TARGET_NOT_FOUND', 'COMMAND_DISPATCH_NOT_FOUND',
  'MCP_REVISION_CONFLICT', 'MCP_NOT_FOUND', 'MCP_FORBIDDEN', 'MCP_UNAUTHORIZED',
  'SESSION_NOT_FOUND', 'SSH_ACCESS_PROFILE_NOT_FOUND', 'NOT_FOUND',
])

function validPreset(value: Arguments): value is Arguments & { preset_id: string; revision: number } {
  return validID(value.preset_id) && validGeneration(value.revision)
}

// 长对话压缩后仍要能区分多个未命名的环境。只保留完整的短摘要，避免截断目录造成误选。
function referenceSummary(value: Arguments) {
  return {
    name: typeof value.name === 'string' && value.name.length <= 128 ? value.name : undefined,
    cwd: typeof value.cwd === 'string' && value.cwd.length <= 256 ? value.cwd : undefined,
    shell: typeof value.shell === 'string' && value.shell.length <= 32 ? value.shell : undefined,
  }
}

export function matchesSSHContext(value: unknown, expected: { sessionID: string; presetID?: string; revision?: number }): value is Arguments & { context_id: string } {
  return isRecord(value) && validID(value.context_id) && value.session_id === expected.sessionID
    && value.preset_id === expected.presetID && value.revision === expected.revision
}

// 引用仅在本轮有效。重复列举同一版本可沿用原引用，失效或被淘汰的编号绝不重新分配。
export class SSHEnvironmentRefs {
  private readonly prefix = 'e' + randomBytes(4).toString('hex') + '_'
  private sequence = 0
  private readonly entries = new Map<string, SSHEnvironmentReference>()
  private readonly calls = new Map<string, { refs: string[]; listSession?: string }>()
  private readonly sessions = new Map<string, string>()
  private readonly preparing = new Map<string, Promise<string>>()
  private readonly tasks = new Map<string, string>()

  clear() {
    this.entries.clear()
    this.calls.clear()
    this.sessions.clear()
    this.preparing.clear()
    this.tasks.clear()
  }

  active(): readonly SSHEnvironmentReference[] { return [...this.entries.values()] }
  tracked(callID: string) { return this.calls.has(callID) }
  forCall(callID: string): readonly SSHEnvironmentReference[] {
    return (this.calls.get(callID)?.refs ?? []).flatMap(ref => this.entries.get(ref) ?? [])
  }

  get(ref: string) { return this.entries.get(ref) }

  // 只保留请求到任务的短期索引。核对仍须通过当前运行有权调用的只读工具。
  rememberTask(requestID: string, taskID: string) {
    this.tasks.set(requestID, taskID)
    if (this.tasks.size > maxCalls) this.tasks.delete(this.tasks.keys().next().value!)
  }
  taskID(requestID: string) { return this.tasks.get(requestID) }

  async resolve(entry: SSHEnvironmentReference, create: () => Promise<string>) {
    if (this.get(entry.ref) !== entry) return
    if (entry.contextID) {
      this.remember(entry)
      return entry.contextID
    }
    const existing = this.preparing.get(entry.ref)
    if (existing) return existing
    const pending = create()
    this.preparing.set(entry.ref, pending)
    try {
      const id = await pending
      if (this.get(entry.ref) !== entry || entry.contextID && entry.contextID !== id) return
      entry.contextID = id
      this.remember(entry)
      return id
    } catch (error) {
      // 创建失败由发起方失效引用。单个等待方取消不能让已确认的共享实例失效。
      if (!entry.contextID) this.entries.delete(entry.ref)
      throw error
    } finally {
      this.preparing.delete(entry.ref)
    }
  }

  private removeWhere(matches: (entry: SSHEnvironmentReference) => boolean) {
    for (const entry of this.entries.values()) if (matches(entry)) this.entries.delete(entry.ref)
  }

  // SSH 摘要不提供源代次。这里仅提前淘汰能确认失效的引用，真实连接和路由仍由 Core 复核。
  private observeSession(id: unknown, session: unknown) {
    if (!validID(id) || !isRecord(session) || session.id !== id) return
    const signature = argumentDigest([session.host_id, session.ssh_profile_id, session.runtime_platform, session.started_at, session.connected_at])
    if ((this.sessions.has(id) && this.sessions.get(id) !== signature) || session.status !== 'connected') {
      this.removeWhere(entry => entry.sessionID === id)
    }
    this.sessions.delete(id)
    this.sessions.set(id, signature)
    if (this.sessions.size > maxReferences) {
      const oldest = this.sessions.keys().next().value!
      this.sessions.delete(oldest)
      this.removeWhere(entry => entry.sessionID === oldest)
    }
  }

  private remember(entry: SSHEnvironmentReference) {
    this.entries.delete(entry.ref)
    this.entries.set(entry.ref, entry)
    // 只遗忘本地别名。主动关闭 Core 上下文会使已经排队或正在审批的命令失效。
    if (this.entries.size > maxReferences) {
      const entries = [...this.entries.values()]
      const oldest = entries.find(v => !v.contextID && !v.recent) ?? entries.find(v => !v.contextID) ?? entries[0]
      this.entries.delete(oldest.ref)
    }
    return entry.ref
  }

  private record(callID: string, refs: string[], listSession?: string) {
    this.calls.delete(callID)
    // 同一连接只展示最新目录，旧回执不再反复占用上下文。已创建实例独立保留。
    if (listSession) {
      for (const record of this.calls.values()) if (record.listSession === listSession) record.refs = []
    }
    if (refs.length) this.calls.set(callID, { refs, listSession })
    if (this.calls.size > maxCalls) this.calls.delete(this.calls.keys().next().value!)
  }

  private list(callID: string, sessionID: string, output: Arguments, recent: unknown) {
    const presets = new Map<string, Arguments & { preset_id: string; revision: number }>()
    for (const row of rows(output.items)) {
      if (!validPreset(row)) continue
      if (presets.has(row.preset_id)) {
        // 同一列表内重复标识无法确定版本，不生成可用于发送命令的引用。
        this.removeWhere(entry => entry.sessionID === sessionID && !!entry.presetID)
        this.record(callID, [], sessionID)
        return
      }
      presets.set(row.preset_id, row)
    }
    this.removeWhere(entry => entry.sessionID === sessionID && !!entry.presetID && presets.get(entry.presetID)?.revision !== entry.revision)
    const existing = new Map<string, SSHEnvironmentReference>()
    for (const entry of this.entries.values()) {
      if (entry.sessionID === sessionID && entry.presetID) {
        entry.recent = false
        existing.set(entry.presetID, entry)
      }
    }
    const recommended = isRecord(recent) && validPreset(recent) && presets.get(recent.preset_id)?.revision === recent.revision
      ? recent.preset_id : undefined
    // 超长清单优先保留已在使用的实例及准确匹配的成功记录，其余按原顺序分配。
    const selected = new Set<string>()
    if (recommended) selected.add(recommended)
    for (const [id, entry] of existing) if (entry.contextID) selected.add(id)
    for (const id of presets.keys()) {
      if (selected.size >= maxReferences) break
      selected.add(id)
    }
    const refs: string[] = []
    for (const id of selected) {
      const row = presets.get(id)!
      const entry = existing.get(id) ?? {
        ref: this.prefix + (++this.sequence).toString(36), sessionID, presetID: row.preset_id, revision: row.revision,
        ...referenceSummary(row), recent: false,
      }
      entry.recent = id === recommended
      refs.push(entry.contextID ? entry.ref : this.remember(entry))
    }
    this.record(callID, refs, sessionID)
  }

  // 只有受信任的 Core 结构化回执可以改变引用状态。审批拒绝与批准后目标发生变化需分别处理。
  observeReceipt(callID: string, name: string, args: Arguments, details: unknown) {
    if (!isMCPToolDetails(details) || details.originalToolName !== name) return
    const result = details.result
    const output = result.structuredContent
    if (!isRecord(output)) return
    if (!result.isError && !output.error) {
      this.observe(callID, name, args, output, result._meta?.['termous/recent-preset'])
    } else if (isRecord(output.error)) {
      const conflict = output.error.code === 'MCP_CONFLICT' && isRecord(output.approval) && output.approval.state === 'dispatch_conflict'
      if (conflict || typeof output.error.code === 'string' && staleCodes.has(output.error.code)) this.invalidate(name, args)
    }
  }

  observe(callID: string, name: string, args: Arguments, output: Arguments, recent?: unknown) {
    if (name === 'termous.sessions.get') {
      this.observeSession(args.session_id, output.session)
    } else if (name === 'termous.sessions.list' && this.entries.size) {
      const connected = new Set(rows(output.sessions).filter(v => v.status === 'connected').map(v => v.id))
      this.removeWhere(entry => !connected.has(entry.sessionID))
    } else if (name === 'termous.sessions.close') {
      this.removeWhere(entry => entry.sessionID === args.session_id)
    } else if (name === 'termous.environments.presets.update' || name === 'termous.environments.presets.delete') {
      if (output.unchanged !== true && validID(output.id)) this.removeWhere(entry => entry.presetID === output.id)
    } else if (name === commandPrefix + 'contexts.close' && output.closed === true) {
      if (validID(args.context_id)) this.removeWhere(entry => entry.contextID === args.context_id)
    } else if (name === commandPrefix + 'presets.list' && validID(args.session_id)) {
      this.list(callID, args.session_id, output, recent)
    } else if (name === commandPrefix + 'contexts.create' && validID(args.session_id)) {
      const value = output.context
      const presetID = typeof args.preset_id === 'string' ? args.preset_id : undefined
      const revision = typeof args.expected_revision === 'number' ? args.expected_revision : undefined
      if (!matchesSSHContext(value, { sessionID: args.session_id, presetID, revision })) return
      const entry = [...this.entries.values()].find(item => item.sessionID === args.session_id && item.presetID === presetID
        && item.revision === revision && (item.contextID === value.context_id || !item.contextID))
      if (entry) entry.contextID = value.context_id
      this.record(callID, [this.remember(entry ?? {
        ref: this.prefix + (++this.sequence).toString(36), sessionID: args.session_id, contextID: value.context_id,
        presetID, revision, ...referenceSummary(value), recent: false,
      })])
    }
  }

  private invalidate(name: string, args: Arguments) {
    if (name === 'termous.sessions.get' || name === 'termous.sessions.close') {
      this.removeWhere(entry => entry.sessionID === args.session_id)
    } else if (name === commandPrefix + 'dispatch' || name === commandPrefix + 'contexts.get') {
      if (validID(args.context_id)) this.removeWhere(entry => entry.contextID === args.context_id)
    } else if (name === commandPrefix + 'presets.list') {
      this.removeWhere(entry => entry.sessionID === args.session_id && !!entry.presetID)
    } else if (name === commandPrefix + 'contexts.create' && validID(args.preset_id)) {
      this.removeWhere(entry => entry.sessionID === args.session_id && entry.presetID === args.preset_id && entry.revision === args.expected_revision)
    }
  }
}
