import type { RemoteCodingScopeSelection, RemoteForwardingSource, RemoteHostConnectionRef, RemoteLauncher, RemotePolicy, RemotePolicyChange, RemotePolicyEditor, RemotePolicyResource } from '#common/contracts'
import { unwrap } from '#entities/remote-control'
import { desktopPolicySaved } from './desktopPermissions'

export interface PolicyEditorState {
  open: boolean; loading: boolean; blocked: boolean; picking: boolean
  view?: RemotePolicyEditor; pending: ReadonlySet<string>; notice?: { reason: unknown; sequence: number }
}
type CodingScopeList = 'device_ids' | 'project_ids'
type CodingScopeToggle = { kind: 'coding_scope_item'; list: CodingScopeList; id: string; checked: boolean }
export type PolicyEditorChange = RemotePolicyChange | CodingScopeToggle

type Pending = { keys: string[] } & (
  { kind: 'policy'; change: RemotePolicyChange } |
  { kind: 'coding_item'; change: CodingScopeToggle; deviceVersion?: string }
)

export function hostConnectionKey(ref: RemoteHostConnectionRef) { return `connection:${ref.kind}:${ref.id}` }
export function codingScopeItemKey(list: CodingScopeList, id: string) { return `coding:${list}:${id}` }

export function toggleCodingScope(scope: RemoteCodingScopeSelection, { list, id, checked }: CodingScopeToggle): RemoteCodingScopeSelection {
  const ids = scope[list]
  return {
    device_ids: scope.device_ids, project_ids: scope.project_ids, device_version: scope.device_version,
    [list]: checked ? Array.from(new Set([...ids, id])) : ids.filter(value => value !== id),
  }
}

export function policyChangeKeys(c: RemotePolicyChange): string[] {
  if (c.kind === 'hosts' || c.kind === 'desktops' || c.kind === 'exchange') return [...(c.add ?? []), ...(c.remove ?? []), ...(c.reauthorize ?? [])].map(id => `${c.kind === 'hosts' ? 'host' : 'desktop'}:${id}`)
  if (c.kind === 'forwarding') return [...(c.add ?? []), ...(c.remove ?? [])].map(id => `forwarding:${id}`)
  if (c.kind === 'host_connections') return [...(c.connections.add ?? []), ...(c.connections.remove ?? [])].map(hostConnectionKey)
  if (c.kind === 'directory_remove') return [`directory:${c.directory_id}`]
  return [c.kind]
}

// 单个弹窗拥有一份确认快照和串行队列，不持久保存未获确认的授权意图。
export class PolicyEditor {
  private state: PolicyEditorState = { open: false, loading: false, blocked: false, picking: false, pending: new Set() }
  private listeners = new Set<() => void>()
  private confirmed?: RemotePolicyEditor
  private queue: Pending[] = []
  private id?: string
  private reading = 0
  private writing = false
  private noticeSequence = 0
  constructor(private api: RemoteLauncher | undefined, private generation: string) {}
  snapshot = () => this.state
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(update: Partial<PolicyEditorState> = {}) {
    const pending = new Set(this.queue.flatMap(item => item.keys))
    let view = this.confirmed
    if (view) {
      for (const item of this.queue) {
        if (item.kind === 'coding_item') {
          if (view.coding_scope) view = { ...view, coding_scope: { ...toggleCodingScope(view.coding_scope, item.change), legacy: false } }
        } else if (item.change.kind === 'coding_scope') {
          view = { ...view, coding_scope: { ...item.change.coding_scope, legacy: false } }
        } else {
          view = { ...view, policy: projectPolicy(view.policy, item.change, view.desktops, view.forwarding_sources) }
        }
      }
    }
    this.state = { ...this.state, ...update, pending, view }
    this.listeners.forEach(listener => listener())
  }
  private notify(reason: unknown) { return { reason, sequence: ++this.noticeSequence } }

  async open() {
    if (this.id || this.writing) return
    this.id = crypto.randomUUID()
    this.publish({ open: true, blocked: false, notice: undefined })
    await this.refresh()
  }
  async refresh() {
    const id = this.id
    if (!id || this.writing || this.queue.length) return
    const reading = ++this.reading
    this.publish({ loading: !this.confirmed, blocked: true })
    try {
      if (!this.api?.editPolicy) throw { code: 'client_upgrade_required' }
      const view = unwrap(await this.api.editPolicy(this.generation, id))
      if (id !== this.id || reading !== this.reading) return
      this.confirmed = view
      this.publish({ loading: false, blocked: false })
    } catch (reason) {
      if (id === this.id && reading === this.reading) this.publish({ loading: false, blocked: true, notice: this.notify(reason) })
    }
  }
  close() {
    if (this.queue.length || this.writing || this.state.picking) return false
    this.dispose()
    return true
  }
  dispose() {
    const id = this.id
    this.id = undefined; ++this.reading
    this.queue = []; this.confirmed = undefined; this.writing = false
    this.publish({ open: false, loading: false, blocked: false, picking: false, notice: undefined })
    // 即使视图卸载，主进程也会丢弃这个会话的原生目录选择结果。
    if (id) void this.api?.closePolicyEditor?.(id).catch(() => undefined)
  }
  change(change: PolicyEditorChange) {
    if (!this.id || !this.confirmed || this.state.blocked || !this.api?.changePolicy) return
    let item: Pending
    if (change.kind === 'coding_scope_item') {
      const view = this.state.view
      const scope = view?.coding_scope
      if (!view || !scope || view.policy.access_mode === 'full' || this.state.pending.has('coding_scope') ||
          change.checked === scope[change.list].includes(change.id) || change.checked && !scope.device_version) return
      item = { kind: 'coding_item', change, deviceVersion: scope.device_version, keys: [codingScopeItemKey(change.list, change.id)] }
    } else {
      item = { kind: 'policy', change, keys: policyChangeKeys(change) }
    }
    if (!item.keys.length || item.keys.some(key => this.state.pending.has(key))) return
    this.queue.push(item)
    this.publish()
    void this.drain()
  }
  async directory(write: boolean) {
    const id = this.id
    const reading = this.reading
    if (!id || this.state.blocked || this.state.picking || this.state.pending.has('directory_add') || !this.api?.selectPolicyDirectory) return
    this.publish({ picking: true })
    try {
      const selection = unwrap(await this.api.selectPolicyDirectory(this.generation, id))
      if (id !== this.id) return
      this.publish({ picking: false })
      // 写入失败后的补读会结束此前的编辑意图，迟到的原生选择不能继续提交。
      if (selection && reading === this.reading) this.change({ kind: 'directory_add', selection, write })
    } catch (reason) {
      if (id === this.id) this.publish({ picking: false, notice: this.notify(reason) })
    }
  }
  private async drain() {
    if (this.writing) return
    const id = this.id
    if (!id || !this.api?.changePolicy) return
    this.writing = true
    let reread = false
    try {
      while (this.id === id && this.confirmed && this.queue.length) {
        const item = this.queue[0]
        const beforeScope = this.confirmed.coding_scope
        let change: RemotePolicyChange
        if (item.kind === 'coding_item') {
          if (!beforeScope) throw { code: 'remote_policy_changed' }
          const { device_ids, project_ids } = toggleCodingScope(beforeScope, item.change)
          // 每次以宿主确认的范围为起点，同时保留勾选时核对过的设备版本。
          change = { kind: 'coding_scope', coding_scope: {
            device_ids, project_ids, ...(item.deviceVersion ? { device_version: item.deviceVersion } : {}),
          } }
        } else {
          change = item.change
        }
        const receipt = unwrap(await this.api.changePolicy(this.generation, id, this.confirmed.policy.revision, change))
        if (this.id !== id) return
        if (change.kind === 'coding_scope' && !receipt.coding_scope) throw { code: 'remote_policy_changed' }
        this.queue.shift()
        this.confirmed = { ...this.confirmed, policy: receipt.policy, coding_scope: receipt.coding_scope ?? beforeScope }
        if (change.kind === 'host_desktop' || change.kind === 'enabled' || change.kind === 'mode') {
          desktopPolicySaved(this.generation, receipt.policy)
        }
        if (change.kind === 'hosts' || change.kind === 'desktops') {
          const ids = [...(change.add ?? []), ...(change.reauthorize ?? [])]
          const field = change.kind === 'hosts' ? 'hosts' : 'desktops'
          this.confirmed[field] = this.confirmed[field].map(resource => ids.includes(resource.id) ? { ...resource, status: 'available' } : resource)
        }
        const code = receipt.cleanup_pending ? 'remote_policy_cleanup_pending' : receipt.reconnect_desktop ? 'remote_policy_reconnect' : undefined
        if (receipt.coding_scope && receipt.coding_scope.device_version !== beforeScope?.device_version) {
          const reason = this.queue.length ? 'remote_policy_changed' : code
          this.queue = []
          this.publish({ blocked: true, ...(reason ? { notice: this.notify({ code: reason }) } : {}) })
          reread = true
          break
        }
        this.publish(code ? { notice: this.notify({ code }) } : {})
      }
    } catch (reason) {
      if (this.id !== id) return
      this.queue = []
      this.publish({ blocked: true, notice: this.notify(reason) })
      reread = true
    } finally {
      if (this.id === id) { this.writing = false; this.publish() }
    }
    if (reread && this.id === id) await this.refresh()
  }
}

// 只用于控件的待提交展示；权限有效性始终以后端回执为准。
export function projectPolicy(source: RemotePolicy, c: RemotePolicyChange, desktops: RemotePolicyResource[], forwardingSources: RemoteForwardingSource[] = []): RemotePolicy {
  const p = structuredClone(source)
  if (c.kind === 'enabled') p.enabled = c.enabled
  else if (c.kind === 'mode') p.access_mode = c.mode
  else if (c.kind === 'agent') p.agent_enabled = c.enabled
  else if (c.kind === 'snippets') p.snippet_access = c.snippet_access
  else if (c.kind === 'automation') p.automation_access = c.automation_access
  else if (c.kind === 'host_desktop') p.host_desktop = c.host_desktop
  else if (c.kind === 'directory_remove') p.directories = (p.directories ?? []).filter(d => d.id !== c.directory_id)
  else if (c.kind === 'forwarding') {
    const grants = new Map((p.forwarding_grants ?? []).map(grant => [grant.ssh_profile_id, grant.host_id]))
    for (const id of c.remove ?? []) grants.delete(id)
    for (const profile of forwardingSources) {
      if (c.add?.includes(profile.id)) grants.set(profile.id, profile.host_id)
    }
    p.forwarding_grants = Array.from(grants, ([ssh_profile_id, host_id]) => ({ ssh_profile_id, host_id }))
  } else if (c.kind === 'hosts' || c.kind === 'desktops' || c.kind === 'exchange' || c.kind === 'host_connections') {
    p.hosts ??= []
    const group = (id: string) => {
      let host = p.hosts!.find(h => h.id === id)
      if (!host) { host = { id, terminal_file_access: false, connections: [] }; p.hosts!.push(host) }
      return host
    }
    if (c.kind === 'host_connections') {
      for (const ref of c.connections.remove ?? []) {
        const host = p.hosts.find(h => h.id === ref.host_id)
        if (host) {
          host.connections = host.connections?.filter(grant => grant.id !== ref.id || grant.kind !== ref.kind)
          host.terminal_file_access = host.connections?.some(grant => grant.kind === 'ssh' || grant.kind === 'files') ?? false
        }
      }
      for (const ref of c.connections.add ?? []) {
        const host = group(ref.host_id)
        host.terminal_file_access = true
        host.connections ??= []
        if (!host.connections.some(grant => grant.id === ref.id && grant.kind === ref.kind)) host.connections.push({ id: ref.id, kind: ref.kind })
      }
    } else if (c.kind === 'hosts') {
      for (const id of c.add ?? []) group(id).terminal_file_access = true
      for (const id of c.remove ?? []) {
        const host = p.hosts.find(h => h.id === id)
        if (host) { host.terminal_file_access = false; host.connections = host.connections?.filter(g => g.kind !== 'ssh' && g.kind !== 'files') }
      }
    } else {
      for (const host of p.hosts) host.connections = host.connections?.filter(g => !(c.remove ?? []).includes(g.id) || (g.kind !== 'desktop_exchange' && (c.kind !== 'desktops' || g.kind !== 'desktop')))
      for (const id of c.add ?? []) {
        const profile = desktops.find(d => d.id === id)
        if (profile?.host_id) {
          const host = group(profile.host_id)
          const kind = c.kind === 'desktops' ? 'desktop' : 'desktop_exchange'
          host.connections ??= []
          if (!host.connections.some(g => g.id === id && g.kind === kind)) host.connections.push({ id, kind })
        }
      }
    }
    p.hosts = p.hosts.filter(h => h.terminal_file_access !== false || h.connections?.length)
  }
  return p
}
