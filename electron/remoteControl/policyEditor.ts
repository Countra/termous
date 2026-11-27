import { randomUUID } from 'node:crypto'
import type { RemotePolicyChange, RemotePolicyEditor, RemotePolicyReceipt } from '#common/contracts'
import { RemoteCore, RemoteCoreError, validId } from './core.ts'

interface Session { owner: number; generation: string; id: string; selection?: { id: string; path: string } }

// 编辑会话与原生选择结果仅存在于主进程，渲染层不能提交任意目录路径。
export class RemotePolicyEditorSession {
  private current?: Session
  private core: RemoteCore
  constructor(core: RemoteCore) { this.core = core }

  private session(owner: number, generation: string, id: string) {
    const value = this.current
    if (!value || value.owner !== owner || value.generation !== generation || value.id !== id) throw new RemoteCoreError('remote_editor_closed')
    return value
  }

  async open(owner: number, generation: string, id: string) {
    if (!validId(generation) || !validId(id)) throw new RemoteCoreError('remote_invalid_request')
    const existing = this.current
    if (!existing || existing.owner !== owner || existing.generation !== generation || existing.id !== id) this.current = { owner, generation, id }
    const current = this.current
    const value = await this.core.request<RemotePolicyEditor>(`/remote-control/policy/editor?generation=${encodeURIComponent(generation)}`)
    if (this.current !== current) throw new RemoteCoreError('remote_editor_closed')
    // 旧 Core 会返回缺少主机名的已删除配置占位，忽略这些记录。
    if (value.forwarding_sources) value.forwarding_sources = value.forwarding_sources.filter(source => source.host_id && source.host_name)
    return value
  }

  close(owner: number, id?: string) {
    if (this.current?.owner === owner && (id === undefined || this.current.id === id)) this.current = undefined
    return true
  }

  async select(owner: number, generation: string, id: string, pick: () => Promise<string | undefined>) {
    const current = this.session(owner, generation, id)
    current.selection = undefined
    const path = await pick()
    if (this.current !== current) throw new RemoteCoreError('remote_editor_closed')
    if (!path) return null
    current.selection = { id: randomUUID(), path }
    return current.selection.id
  }

  async change(owner: number, generation: string, id: string, revision: number, input: unknown) {
    const current = this.session(owner, generation, id)
    if (!Number.isSafeInteger(revision) || revision < 0 || !validChange(input)) throw new RemoteCoreError('remote_invalid_request')
    let change: unknown = input
    if (input.kind === 'directory_add') {
      if (current.selection?.id !== input.selection) throw new RemoteCoreError('remote_invalid_request')
      change = { kind: input.kind, path: current.selection.path, write: input.write }
      current.selection = undefined
    }
    return this.core.request<RemotePolicyReceipt>('/remote-control/policy', { generation, revision, change }, 'PATCH')
  }
}

function validChange(input: unknown): input is RemotePolicyChange {
  if (!input || typeof input !== 'object' || Array.isArray(input) || !('kind' in input)) return false
  const c = input as Record<string, unknown>
  let keys: string[]
  switch (c.kind) {
    case 'coding_apply':
    case 'coding_remove': {
      keys = ['kind', 'coding_selection']
      const selection = c.coding_selection as Record<string, unknown> | undefined
      if (!selection || typeof selection !== 'object' || Array.isArray(selection)) return false
      const allowed = c.kind === 'coding_apply' ? ['device_ids', 'project_ids', 'role'] : ['device_ids', 'project_ids']
      if (Object.keys(selection).some(key => !allowed.includes(key))) return false
      for (const key of ['device_ids','project_ids']) {
        const ids = selection[key]
        if (!Array.isArray(ids) || !ids.length || ids.length > 4096 ||
          !ids.every(value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value)) || new Set(ids).size !== ids.length) return false
      }
      if (c.kind === 'coding_apply' && !['view','collaborate','manage'].includes(String(selection.role))) return false
      break
    }
    case 'coding_revoke':
    case 'coding_share': {
      keys = ['kind', 'coding_grant']
      const grant = c.coding_grant as Record<string, unknown> | undefined
      if (!grant || typeof grant !== 'object' || Array.isArray(grant)) return false
      if (c.kind === 'coding_revoke') {
        if (!validId(grant.id) || Object.keys(grant).length !== 1) return false
      } else {
        const ids = ['device_id', 'engine_id', 'project_id', 'directory_id']
        const flags = ['remote', 'inbox', 'execute', 'approve']
        const fields = [...ids, ...flags, 'source_id', 'auto_connect']
        if (Object.keys(grant).some(key => !fields.includes(key)) || ids.some(key => !validId(grant[key])) ||
          typeof grant.source_id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(grant.source_id) ||
          (grant.auto_connect !== undefined && typeof grant.auto_connect !== 'boolean') || (grant.auto_connect && !(grant.inbox && grant.execute)) ||
          flags.some(key => typeof grant[key] !== 'boolean') || !(grant.remote || grant.inbox)) return false
      }
      break
    }
    case 'enabled': case 'agent': keys = ['kind', 'enabled']; if (typeof c.enabled !== 'boolean') return false; break
    case 'mode': keys = ['kind', 'mode']; if (c.mode !== 'full' && c.mode !== 'custom') return false; break
    case 'host_connections': {
      keys = ['kind', 'connections']
      const change = c.connections as Record<string, unknown> | undefined
      if (!change || typeof change !== 'object' || Array.isArray(change) || Object.keys(change).some(key => key !== 'add' && key !== 'remove')) return false
      const seen = new Set<string>()
      for (const entries of [change.add, change.remove]) {
        if (entries === undefined) continue
        if (!Array.isArray(entries) || entries.length > 512) return false
        for (const ref of entries) {
          if (!ref || typeof ref !== 'object' || Array.isArray(ref) || Object.keys(ref).length !== 3 ||
            !validId(ref.host_id) || !validId(ref.id) || ref.kind !== 'ssh' && ref.kind !== 'files') return false
          const key = `${ref.kind}:${ref.id}`
          if (seen.has(key)) return false
          seen.add(key)
        }
      }
      if (!seen.size || seen.size > 512) return false
      break
    }
    case 'hosts': case 'desktops': case 'exchange': case 'forwarding': {
      keys = ['kind', 'add', 'remove']
      if (c.kind !== 'forwarding') keys.push('reauthorize')
      const seen = new Set<string>()
      for (const key of keys.slice(1)) {
        const list = c[key]
        if (list === undefined) continue
        if (!Array.isArray(list) || list.length > 256) return false
        for (const id of list) { if (!validId(id) || seen.has(id)) return false; seen.add(id) }
      }
      if (c.kind === 'exchange' && Array.isArray(c.reauthorize) && c.reauthorize.length) return false
      break
    }
    case 'host_desktop': {
      keys = ['kind', 'host_desktop']
      const g = c.host_desktop as Record<string, unknown> | undefined
      const fields = ['observe', 'control', 'secure_capture', 'secure_control']
      if (!g || Object.keys(g).some(key => !fields.includes(key)) || fields.some(key => typeof g[key] !== 'boolean')) return false
      if (g.control && !g.observe || g.secure_capture && !g.observe || g.secure_control && (!g.control || !g.secure_capture)) return false
      break
    }
    case 'directory_add': keys = ['kind', 'selection', 'write']; if (!validId(c.selection) || typeof c.write !== 'boolean') return false; break
    case 'directory_remove': keys = ['kind', 'directory_id']; if (!validId(c.directory_id)) return false; break
    default: return false
  }
  return Object.keys(c).every(key => keys.includes(key))
}
